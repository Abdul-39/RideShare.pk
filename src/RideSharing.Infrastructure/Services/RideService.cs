using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.Interfaces;
using RideSharing.Application.DTOs.Realtime;
using RideSharing.Domain.Common;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class RideService : IRideService
{
  private readonly RideSharingDbContext _db;
  private readonly IRideRealtimeNotifier _realtime;
  private readonly INotificationService _notifications;
  private readonly IConfiguration? _config;

  private static readonly RideStatus[] LockActiveStatuses =
  {
    RideStatus.Confirmed,
    RideStatus.DriverArriving,
    RideStatus.DriverArrived,
    RideStatus.InProgress
  };

  public RideService(
      RideSharingDbContext db,
      IRideRealtimeNotifier realtime,
      INotificationService notifications,
      IConfiguration? config = null)
  {
    _db = db;
    _realtime = realtime;
    _notifications = notifications;
    _config = config;
  }

  private decimal MinimumRequiredBalance =>
      _config?.GetValue<decimal?>("WalletSettings:MinimumRequiredBalance") ?? 2000m;

  private const decimal BaseFarePkr = 50m;
  private const decimal PerKmRatePkr = 18m;
  private const decimal MinimumLegFarePkr = 100m;
  private const decimal SharedDiscountMultiplier = 0.65m; // 35% discount when sharing ride
  private const decimal PlatformCommissionRate = 0.05m;   // 5% commission

  private static double HaversineKm(double lat1, double lon1, double lat2, double lon2)
  {
    const double R = 6371.0;
    var dLat = (lat2 - lat1) * Math.PI / 180.0;
    var dLon = (lon2 - lon1) * Math.PI / 180.0;
    var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
            Math.Cos(lat1 * Math.PI / 180.0) * Math.Cos(lat2 * Math.PI / 180.0) *
            Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
    return 2 * R * Math.Asin(Math.Min(1.0, Math.Sqrt(a)));
  }

  private static decimal CalculateRouteFare(Route? route, bool isShared)
  {
    if (route == null)
      return isShared ? Math.Round(150m * SharedDiscountMultiplier, 0) : 150m;

    var km = route.DistanceKm.HasValue && route.DistanceKm.Value > 0
        ? (double)route.DistanceKm.Value
        : HaversineKm(
            (double)route.SourceLatitude, (double)route.SourceLongitude,
            (double)route.DestinationLatitude, (double)route.DestinationLongitude) * 1.25;

    var solo = Math.Max(MinimumLegFarePkr, Math.Round(BaseFarePkr + (decimal)km * PerKmRatePkr, 0));
    return isShared ? Math.Max(80m, Math.Round(solo * SharedDiscountMultiplier, 0)) : solo;
  }

  private async Task<decimal> ComputePassengerShareAsync(Ride ride, Guid passengerUserId)
  {
    var passengerParticipants = ride.Participants
        .Where(p => !p.IsDeleted && p.Role == ParticipantRole.Passenger)
        .ToList();

    var isShared = passengerParticipants.Count > 1;

    var paxRequest = await _db.RideRequests
        .AsNoTracking()
        .Include(r => r.Route)
        .Where(r => r.UserId == passengerUserId && !r.IsDeleted)
        .OrderByDescending(r => r.CreatedAt)
        .FirstOrDefaultAsync();

    var routeToPrice = paxRequest?.Route ?? ride.Route;
    if (routeToPrice == null && ride.RouteId != Guid.Empty)
    {
      routeToPrice = await _db.Routes.AsNoTracking().FirstOrDefaultAsync(r => r.Id == ride.RouteId);
    }

    return CalculateRouteFare(routeToPrice, isShared);
  }

  private static void SetProp(object target, string propName, object? value)
  {
    if (value == null) return;
    var prop = target.GetType().GetProperty(propName);
    if (prop == null || !prop.CanWrite) return;

    var targetType = Nullable.GetUnderlyingType(prop.PropertyType) ?? prop.PropertyType;
    if (targetType.IsEnum)
    {
      if (value is string s && Enum.TryParse(targetType, s, true, out var parsed))
        prop.SetValue(target, parsed);
      else if (value.GetType() == targetType)
        prop.SetValue(target, value);
    }
    else if (targetType.IsAssignableFrom(value.GetType()))
    {
      prop.SetValue(target, value);
    }
  }

  private async Task SettlePassengerPaymentOnDropOffAsync(Ride ride, Guid passengerUserId, Guid driverUserId, decimal fareAmount)
  {
    if (fareAmount <= 0) return;

    var commission = Math.Round(fareAmount * PlatformCommissionRate, 2);
    var driverNet = Math.Round(fareAmount - commission, 2);

    var paxWallet = await _db.Wallets.FirstOrDefaultAsync(w => w.UserId == passengerUserId);
    var drvWallet = await _db.Wallets.FirstOrDefaultAsync(w => w.UserId == driverUserId);

    if (drvWallet == null)
    {
      drvWallet = new Wallet
      {
        Id = Guid.NewGuid(),
        UserId = driverUserId,
        Balance = 0m,
        Currency = "PKR",
        CreatedAt = DateTime.UtcNow
      };
      _db.Wallets.Add(drvWallet);
    }

    var paymentEntityType = _db.Model.GetEntityTypes()
        .FirstOrDefault(e => e.ClrType.Name == "Payment")?.ClrType;

    var paymentId = Guid.NewGuid();
    var txRef = $"WALLET-{Guid.NewGuid():N}"[..20].ToUpperInvariant();
    var hasWalletFunds = paxWallet != null && paxWallet.Balance >= fareAmount;

    if (paymentEntityType != null)
    {
      var paymentObj = Activator.CreateInstance(paymentEntityType);
      if (paymentObj != null)
      {
        SetProp(paymentObj, "Id", paymentId);
        SetProp(paymentObj, "RideId", ride.Id);
        SetProp(paymentObj, "PayerId", passengerUserId);
        SetProp(paymentObj, "PassengerId", passengerUserId);
        SetProp(paymentObj, "PayeeId", driverUserId);
        SetProp(paymentObj, "DriverId", driverUserId);
        SetProp(paymentObj, "Amount", fareAmount);
        SetProp(paymentObj, "Currency", "PKR");
        SetProp(paymentObj, "Method", "Wallet");
        SetProp(paymentObj, "PaymentMethod", "Wallet");
        SetProp(paymentObj, "Status", hasWalletFunds ? "Completed" : "Pending");
        SetProp(paymentObj, "TransactionReference", txRef);
        SetProp(paymentObj, "Reference", txRef);
        if (hasWalletFunds) SetProp(paymentObj, "PaidAt", DateTime.UtcNow);
        SetProp(paymentObj, "CreatedAt", DateTime.UtcNow);
        _db.Add(paymentObj);
      }
    }

    if (hasWalletFunds && paxWallet != null)
    {
      paxWallet.Balance -= fareAmount;
      paxWallet.UpdatedAt = DateTime.UtcNow;

      drvWallet.Balance += driverNet;
      drvWallet.UpdatedAt = DateTime.UtcNow;

      var paxTx = new WalletTransaction
      {
        Id = Guid.NewGuid(),
        WalletId = paxWallet.Id,
        Amount = -fareAmount,
        BalanceAfter = paxWallet.Balance,
        Description = $"Shared ride fare paid (Ref: {txRef}) for Ride #{ride.Id.ToString()[..8]}",
        CreatedAt = DateTime.UtcNow
      };
      SetProp(paxTx, "Type", "RidePayment");
      SetProp(paxTx, "TransactionType", "RidePayment");
      SetProp(paxTx, "PaymentId", paymentId);
      SetProp(paxTx, "Reference", txRef);
      _db.WalletTransactions.Add(paxTx);

      var drvTx = new WalletTransaction
      {
        Id = Guid.NewGuid(),
        WalletId = drvWallet.Id,
        Amount = driverNet,
        BalanceAfter = drvWallet.Balance,
        Description = $"Ride earning (PKR {fareAmount:N0} - 5% fee PKR {commission:N0}, Ref: {txRef})",
        CreatedAt = DateTime.UtcNow
      };
      SetProp(drvTx, "Type", "RideEarning");
      SetProp(drvTx, "TransactionType", "RideEarning");
      SetProp(drvTx, "PaymentId", paymentId);
      SetProp(drvTx, "Reference", txRef);
      _db.WalletTransactions.Add(drvTx);
    }
  }

  private async Task<(bool Eligible, string? ErrorMessage)> CheckWalletEligibilityAsync(Guid userId, string roleLabel)
  {
    var wallet = await _db.Wallets.AsNoTracking().FirstOrDefaultAsync(w => w.UserId == userId);
    var balance = wallet?.Balance ?? 0m;
    if (balance < MinimumRequiredBalance)
    {
      return (false,
          $"{roleLabel} must have at least PKR {MinimumRequiredBalance:N0} in their wallet to proceed with a ride (current balance: PKR {balance:N2}). Please top up your wallet first.");
    }
    return (true, null);
  }

  private async Task PublishStatusAsync(Guid rideId, string status, string? previous, string message, Guid? byUser)
  {
    try
    {
      await _realtime.NotifyRideStatusAsync(rideId, new RideStatusChangedEvent
      {
        RideId = rideId,
        Status = status,
        PreviousStatus = previous,
        Message = message,
        ChangedByUserId = byUser,
        At = DateTime.UtcNow
      });
      await _realtime.NotifyNotificationAsync(rideId, new RideNotificationEvent
      {
        RideId = rideId,
        Type = "status",
        Title = "Ride update",
        Message = message,
        At = DateTime.UtcNow
      });
    }
    catch { /* realtime must not break HTTP */ }

    try
    {
      var type = status switch
      {
        "Confirmed" => NotificationType.RideConfirmed,
        "DriverArriving" => NotificationType.DriverArriving,
        "DriverArrived" => NotificationType.DriverArrived,
        "InProgress" => NotificationType.RideStarted,
        "Completed" => NotificationType.RideCompleted,
        "Cancelled" => NotificationType.Cancellation,
        _ => NotificationType.General
      };
      await _notifications.CreateForRideParticipantsAsync(
          rideId, byUser, type, "Ride update", message, $"/app/rides/lifecycle/{rideId}");
    }
    catch { /* ignore notification failures */ }
  }

  private async Task ApplyRouteLockAsync(Ride ride, CancellationToken ct = default)
  {
    if (ride.IsRouteLocked) return;

    var route = await _db.Routes.AsNoTracking()
        .FirstOrDefaultAsync(r => r.Id == ride.RouteId, ct);
    if (route == null) return;

    ride.IsRouteLocked = true;
    ride.LockedRouteId = ride.RouteId;
    ride.LockedDestLatitude = route.DestinationLatitude;
    ride.LockedDestLongitude = route.DestinationLongitude;
    ride.LockedDestAddress = route.DestinationAddress;
    ride.UpdatedAt = DateTime.UtcNow;
  }

  private static void ClearRouteLock(Ride ride)
  {
    ride.IsRouteLocked = false;
    ride.LockedRouteId = null;
    ride.LockedDestLatitude = null;
    ride.LockedDestLongitude = null;
    ride.LockedDestAddress = null;
    ride.UpdatedAt = DateTime.UtcNow;
  }

  private async Task<Ride?> FindLockedActiveRideForDriverAsync(Guid driverUserId)
  {
    var rides = await _db.Rides
        .AsNoTracking()
        .Include(r => r.Participants)
        .Include(r => r.Vehicle)
        .Include(r => r.Route)
        .Where(r => r.IsRouteLocked && !r.IsDeleted && LockActiveStatuses.Contains(r.Status))
        .ToListAsync();

    return rides.FirstOrDefault(r =>
        r.Participants.Any(p =>
            !p.IsDeleted &&
            p.UserId == driverUserId &&
            p.Role == ParticipantRole.Driver));
  }

  public async Task<ApiResponse<RideDto>> JoinLockedRideAsync(
      Guid userId,
      Guid rideId,
      int seatsNeeded = 1,
      string? pickupAddress = null,
      string? destinationAddress = null)
  {
    seatsNeeded = Math.Max(1, seatsNeeded);
    _db.ChangeTracker.Clear();

    var paxCheck = await CheckWalletEligibilityAsync(userId, "Passenger");
    if (!paxCheck.Eligible)
      return ApiResponse<RideDto>.FailureResponse(paxCheck.ErrorMessage!);

    var ride = await _db.Rides
        .Include(r => r.Participants).ThenInclude(p => p.User)
        .Include(r => r.RideRequest)
        .Include(r => r.Route)
        .Include(r => r.Vehicle)
        .FirstOrDefaultAsync(r => r.Id == rideId && !r.IsDeleted);

    if (ride == null)
      return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    if (!ride.IsRouteLocked)
      return ApiResponse<RideDto>.FailureResponse("This ride is not open for sharing.");

    if (!LockActiveStatuses.Contains(ride.Status))
      return ApiResponse<RideDto>.FailureResponse("Ride is not active for joining.");

    if (ride.Participants.Any(p => !p.IsDeleted && p.UserId == userId))
      return ApiResponse<RideDto>.SuccessResponse(
          await LoadDto(rideId),
          "You are already on this ride.");

    var joiningUser = await _db.Users.AsNoTracking()
        .FirstOrDefaultAsync(u => u.Id == userId);

    if (joiningUser == null)
      return ApiResponse<RideDto>.FailureResponse("User not found.");

    var activePassengers = ride.Participants
        .Where(p =>
            !p.IsDeleted &&
            p.Role == ParticipantRole.Passenger &&
            !string.Equals(p.Status, "Completed", StringComparison.OrdinalIgnoreCase))
        .ToList();

    var existingRideWomenOnly =
        (ride.RideRequest != null &&
         (ride.RideRequest.GenderPreference == GenderPreference.WomenOnly ||
          ride.RideRequest.GenderPreference == GenderPreference.FemaleOnly)) ||
        activePassengers.Any(p => p.User != null && p.User.WomenOnlyPreference);

    if (existingRideWomenOnly && joiningUser.Gender != Gender.Female)
    {
      return ApiResponse<RideDto>.FailureResponse(
          "This shared ride is restricted to women co-passengers only.");
    }

    if (joiningUser.WomenOnlyPreference &&
        activePassengers.Any(p => p.User != null && p.User.Gender != Gender.Female))
    {
      return ApiResponse<RideDto>.FailureResponse(
          "Cannot join this shared ride because a male co-passenger is already onboard.");
    }

    var activePassengerCount = activePassengers.Count;
    var capacity = ride.Vehicle?.SeatingCapacity > 0 ? ride.Vehicle.SeatingCapacity : 3;
    var free = capacity - activePassengerCount;
    if (free < seatsNeeded)
      return ApiResponse<RideDto>.FailureResponse(
          $"Only {Math.Max(0, free)} seat(s) left on this shared ride.");

    var joinerName = $"{joiningUser.FirstName} {joiningUser.LastName}".Trim();
    if (string.IsNullOrWhiteSpace(joinerName))
      joinerName = "A new passenger";

    _db.RideParticipants.Add(new RideParticipant
    {
      Id = Guid.NewGuid(),
      RideId = rideId,
      UserId = userId,
      Role = ParticipantRole.Passenger,
      HasConfirmed = true,
      ConfirmedAt = DateTime.UtcNow,
      Status = "Active",
      PickupAddress = pickupAddress,
      DestinationAddress = destinationAddress,
      CreatedAt = DateTime.UtcNow
    });

    var totalPaxCount = ride.Participants.Count(p => !p.IsDeleted && p.Role == ParticipantRole.Passenger) + 1;
    var baseSolo = CalculateRouteFare(ride.Route, false);
    ride.FareAmount = Math.Round(baseSolo * SharedDiscountMultiplier * totalPaxCount, 0);
    ride.UpdatedAt = DateTime.UtcNow;

    _db.RideHistories.Add(new RideHistory
    {
      Id = Guid.NewGuid(),
      RideId = rideId,
      FromStatus = ride.Status,
      ToStatus = ride.Status,
      ChangedByUserId = userId,
      Note = $"{joinerName} joined shared ride ({pickupAddress ?? "Pickup"} → {destinationAddress ?? "Drop-off"})",
      ChangedAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    });

    try
    {
      await _db.SaveChangesAsync();
    }
    catch (DbUpdateConcurrencyException)
    {
      _db.ChangeTracker.Clear();
      var already = await _db.RideParticipants.AnyAsync(p =>
          p.RideId == rideId && p.UserId == userId && !p.IsDeleted);
      if (already)
        return ApiResponse<RideDto>.SuccessResponse(
            await LoadDto(rideId),
            "You are already on this ride.");

      return ApiResponse<RideDto>.FailureResponse(
          "Could not join (data changed). Refresh and try Accept once more.");
    }

    await PublishStatusAsync(
        rideId,
        ride.Status.ToString(),
        null,
        $"Shared ride update: {joinerName} joined this ride ({pickupAddress ?? "Pickup"} → {destinationAddress ?? "Drop-off"}).",
        userId);

    return ApiResponse<RideDto>.SuccessResponse(
        await LoadDto(rideId),
        "Joined shared ride.");
  }

  public async Task<ApiResponse<RideDto>> CreateFromMatchAsync(Guid userId, Guid matchId)
  {
    _db.ChangeTracker.Clear();

    var paxCheck = await CheckWalletEligibilityAsync(userId, "Passenger");
    if (!paxCheck.Eligible)
      return ApiResponse<RideDto>.FailureResponse(paxCheck.ErrorMessage!);

    var match = await _db.RideMatches
        .Include(m => m.RideRequest).ThenInclude(r => r!.Route)
        .Include(m => m.Vehicle)
        .FirstOrDefaultAsync(m => m.Id == matchId && !m.IsDeleted);
    if (match == null) return ApiResponse<RideDto>.FailureResponse("Match not found.");
    if (match.RideRequest == null || match.RideRequest.UserId != userId)
      return ApiResponse<RideDto>.FailureResponse("Only the passenger can create the ride from this match.");
    if (match.MatchedUserId == match.RideRequest.UserId)
      return ApiResponse<RideDto>.FailureResponse("Invalid match: driver and passenger are the same user.");
    if (match.Status != MatchStatus.Accepted && match.Status != MatchStatus.Pending)
      return ApiResponse<RideDto>.FailureResponse("Match must be pending or accepted.");

    var drvCheck = await CheckWalletEligibilityAsync(match.MatchedUserId, "Driver");
    if (!drvCheck.Eligible)
      return ApiResponse<RideDto>.FailureResponse("Selected driver is currently ineligible (minimum wallet balance requirement not met). Please select another driver.");

    var locked = await FindLockedActiveRideForDriverAsync(match.MatchedUserId);
    if (locked != null)
    {
      var seats = Math.Max(1, match.RideRequest.SeatsNeeded);
      var reqSrc = match.RideRequest?.Route?.SourceAddress;
      var reqDst = match.RideRequest?.Route?.DestinationAddress;
      var join = await JoinLockedRideAsync(userId, locked.Id, seats, reqSrc, reqDst);
      if (join.Success)
      {
        _db.ChangeTracker.Clear();
        var m = await _db.RideMatches
            .Include(x => x.RideRequest)
            .FirstOrDefaultAsync(x => x.Id == matchId && !x.IsDeleted);
        if (m != null && m.Status == MatchStatus.Pending)
        {
          m.Status = MatchStatus.Accepted;
          m.UpdatedAt = DateTime.UtcNow;
          if (m.RideRequest != null)
            m.RideRequest.Status = RideRequestStatus.Matched;
          try { await _db.SaveChangesAsync(); }
          catch (DbUpdateConcurrencyException) { }
        }
      }
      return join;
    }

    if (match.Status == MatchStatus.Pending)
    {
      match.Status = MatchStatus.Accepted;
      match.UpdatedAt = DateTime.UtcNow;
      match.RideRequest.Status = RideRequestStatus.Matched;
    }
    if (await _db.Rides.AsNoTracking().AnyAsync(r => r.RideMatchId == matchId && !r.IsDeleted))
      return ApiResponse<RideDto>.FailureResponse("A ride already exists for this match.");

    var driverRoute = match.MatchedRouteId.HasValue
        ? await _db.Routes.AsNoTracking().FirstOrDefaultAsync(r => r.Id == match.MatchedRouteId.Value)
        : null;
    var route = driverRoute ?? match.RideRequest.Route;
    var passengerRoute = match.RideRequest.Route ?? route;
    var initialFare = CalculateRouteFare(passengerRoute, isShared: false);
    var rideId = Guid.NewGuid();

    _db.Rides.Add(new Ride
    {
      Id = rideId,
      RideRequestId = match.RideRequestId,
      RideMatchId = match.Id,
      RouteId = route!.Id,
      VehicleId = match.VehicleId,
      TravelDate = match.RideRequest.TravelDate,
      ScheduledDepartureTime = match.RideRequest.PreferredDepartureTime,
      FareAmount = initialFare,
      Status = RideStatus.Matched,
      CreatedAt = DateTime.UtcNow
    });
    _db.RideParticipants.Add(new RideParticipant
    {
      Id = Guid.NewGuid(),
      RideId = rideId,
      UserId = match.RideRequest.UserId,
      Role = ParticipantRole.Passenger,
      Status = "Active",
      PickupAddress = match.RideRequest.Route?.SourceAddress,
      DestinationAddress = match.RideRequest.Route?.DestinationAddress,
      CreatedAt = DateTime.UtcNow
    });
    _db.RideParticipants.Add(new RideParticipant
    {
      Id = Guid.NewGuid(),
      RideId = rideId,
      UserId = match.MatchedUserId,
      Role = ParticipantRole.Driver,
      Status = "Active",
      CreatedAt = DateTime.UtcNow
    });
    _db.RideHistories.Add(new RideHistory
    {
      Id = Guid.NewGuid(),
      RideId = rideId,
      FromStatus = RideStatus.Requested,
      ToStatus = RideStatus.Matched,
      ChangedByUserId = userId,
      Note = $"Ride created from accepted match (Fare: PKR {initialFare:N0})",
      ChangedAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    });
    await _db.SaveChangesAsync();
    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(rideId), "Ride created.");
  }

  public async Task<ApiResponse<List<RideDto>>> GetMyRidesAsync(Guid userId, string? filter = null)
  {
    var query = _db.Rides.AsNoTracking()
        .Include(r => r.Route).Include(r => r.Vehicle)
        .Include(r => r.Participants).ThenInclude(p => p.User)
        .Include(r => r.History)
        .Where(r => !r.IsDeleted && r.Participants.Any(p => p.UserId == userId && !p.IsDeleted));

    filter = filter?.ToLowerInvariant();
    query = filter switch
    {
      "upcoming" => query.Where(r => r.Status == RideStatus.Matched || r.Status == RideStatus.Confirmed
          || r.Status == RideStatus.DriverArriving || r.Status == RideStatus.DriverArrived),
      "active" => query.Where(r => r.Status == RideStatus.DriverArriving || r.Status == RideStatus.DriverArrived
          || r.Status == RideStatus.InProgress),
      "history" => query.Where(r => r.Status == RideStatus.Completed || r.Status == RideStatus.Cancelled),
      _ => query
    };

    var list = await query.OrderByDescending(r => r.CreatedAt).ToListAsync();
    return ApiResponse<List<RideDto>>.SuccessResponse(list.Select(Map).ToList());
  }

  public async Task<ApiResponse<RideDto>> GetByIdAsync(Guid id, Guid userId, bool isAdmin)
  {
    var ride = await LoadRide(id);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");
    if (!isAdmin && !ride.Participants.Any(p => p.UserId == userId))
      return ApiResponse<RideDto>.FailureResponse("Not allowed.");
    return ApiResponse<RideDto>.SuccessResponse(Map(ride));
  }

  public async Task<ApiResponse<RideDto>> ConfirmAsync(Guid id, Guid userId)
  {
    _db.ChangeTracker.Clear();
    var ride = await _db.Rides.Include(r => r.Participants)
        .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    var participant = ride.Participants.FirstOrDefault(p => p.UserId == userId && !p.IsDeleted);
    if (participant == null) return ApiResponse<RideDto>.FailureResponse("Not allowed.");

    var walletCheck = await CheckWalletEligibilityAsync(userId, participant.Role.ToString());
    if (!walletCheck.Eligible)
      return ApiResponse<RideDto>.FailureResponse(walletCheck.ErrorMessage!);

    if (ride.Status != RideStatus.Matched)
      return ApiResponse<RideDto>.FailureResponse($"Cannot confirm from status {ride.Status}.");
    if (participant.HasConfirmed)
      return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Already confirmed.");

    participant.HasConfirmed = true;
    participant.ConfirmedAt = DateTime.UtcNow;
    participant.UpdatedAt = DateTime.UtcNow;

    var allConfirmed = ride.Participants.Where(p => !p.IsDeleted).All(p => p.HasConfirmed);
    var roleName = participant.Role.ToString();

    if (allConfirmed)
    {
      try { RideStateMachine.EnsureCanTransition(ride.Status, RideStatus.Confirmed); }
      catch (InvalidOperationException ex) { return ApiResponse<RideDto>.FailureResponse(ex.Message); }

      var from = ride.Status;
      ride.Status = RideStatus.Confirmed;
      ride.ConfirmedAt = DateTime.UtcNow;
      ride.UpdatedAt = DateTime.UtcNow;

      await ApplyRouteLockAsync(ride);

      _db.RideHistories.Add(new RideHistory
      {
        Id = Guid.NewGuid(),
        RideId = ride.Id,
        FromStatus = from,
        ToStatus = RideStatus.Confirmed,
        ChangedByUserId = userId,
        Note = "Both parties confirmed — route locked for sharing",
        ChangedAt = DateTime.UtcNow,
        CreatedAt = DateTime.UtcNow
      });
    }
    else
    {
      _db.RideHistories.Add(new RideHistory
      {
        Id = Guid.NewGuid(),
        RideId = ride.Id,
        FromStatus = ride.Status,
        ToStatus = ride.Status,
        ChangedByUserId = userId,
        Note = $"{roleName} confirmed",
        ChangedAt = DateTime.UtcNow,
        CreatedAt = DateTime.UtcNow
      });
    }

    try { await _db.SaveChangesAsync(); }
    catch (DbUpdateConcurrencyException)
    {
      _db.ChangeTracker.Clear();
      return ApiResponse<RideDto>.FailureResponse("Data changed. Refresh and try Confirm again.");
    }

    var broadcastMsg = allConfirmed
        ? "Both parties confirmed. Ride is confirmed."
        : $"{roleName} confirmed the ride. Waiting for the other party to confirm.";
    var actorMsg = allConfirmed
        ? "Both parties confirmed. Ride is confirmed."
        : "Your confirmation recorded. Waiting for the other party.";

    var dto = await LoadDto(id);
    await PublishStatusAsync(id, dto.Status, null, broadcastMsg, userId);
    return ApiResponse<RideDto>.SuccessResponse(dto, actorMsg);
  }

  public Task<ApiResponse<RideDto>> MarkDriverArrivingAsync(Guid id, Guid userId)
      => SimpleTransition(id, userId, RideStatus.DriverArriving, true, "Driver is arriving");

  public Task<ApiResponse<RideDto>> MarkDriverArrivedAsync(Guid id, Guid userId)
      => SimpleTransition(id, userId, RideStatus.DriverArrived, true, "Driver arrived");

  public async Task<ApiResponse<RideDto>> StartAsync(Guid id, Guid userId)
  {
    var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    foreach (var p in ride.Participants.Where(x => !x.IsDeleted))
    {
      var check = await CheckWalletEligibilityAsync(p.UserId, p.Role.ToString());
      if (!check.Eligible)
        return ApiResponse<RideDto>.FailureResponse(check.ErrorMessage!);
    }

    var result = await SimpleTransition(id, userId, RideStatus.InProgress, false, "Ride started");
    if (!result.Success) return result;

    var updatedRide = await _db.Rides.FirstOrDefaultAsync(r => r.Id == id);
    if (updatedRide != null)
    {
      updatedRide.StartedAt = DateTime.UtcNow;
      await ApplyRouteLockAsync(updatedRide);
      await _db.SaveChangesAsync();
    }
    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Ride started.");
  }

  public async Task<ApiResponse<RideDto>> CompleteAsync(Guid id, Guid userId)
  {
    _db.ChangeTracker.Clear();
    var ride = await _db.Rides
        .Include(r => r.Route)
        .Include(r => r.Participants).ThenInclude(p => p.User)
        .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

    if (ride == null)
      return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    var actor = ride.Participants.FirstOrDefault(p => p.UserId == userId && !p.IsDeleted);
    if (actor == null)
      return ApiResponse<RideDto>.FailureResponse("Not allowed.");

    var activePassengers = ride.Participants
        .Where(p => !p.IsDeleted &&
                    p.Role == ParticipantRole.Passenger &&
                    !string.Equals(p.Status, "Completed", StringComparison.OrdinalIgnoreCase))
        .ToList();

    if (actor.Role == ParticipantRole.Passenger && activePassengers.Count > 1)
    {
      return await CompleteParticipantAsync(id, userId, userId);
    }

    var driver = ride.Participants.FirstOrDefault(p => !p.IsDeleted && p.Role == ParticipantRole.Driver);
    decimal totalCollected = 0m;

    foreach (var p in activePassengers)
    {
      p.Status = "Completed";
      p.CompletedAt = DateTime.UtcNow;
      p.UpdatedAt = DateTime.UtcNow;

      var paxFare = await ComputePassengerShareAsync(ride, p.UserId);
      totalCollected += paxFare;
      if (driver != null)
      {
        await SettlePassengerPaymentOnDropOffAsync(ride, p.UserId, driver.UserId, paxFare);
      }
    }

    if (driver != null)
    {
      driver.Status = "Completed";
      driver.CompletedAt = DateTime.UtcNow;
      driver.UpdatedAt = DateTime.UtcNow;
    }

    try { RideStateMachine.EnsureCanTransition(ride.Status, RideStatus.Completed); }
    catch (InvalidOperationException ex) { return ApiResponse<RideDto>.FailureResponse(ex.Message); }

    var from = ride.Status;
    ride.Status = RideStatus.Completed;
    ride.CompletedAt = DateTime.UtcNow;
    if (totalCollected > 0)
      ride.FareAmount = Math.Max(ride.FareAmount ?? 0m, totalCollected);
    else if (!ride.FareAmount.HasValue || ride.FareAmount <= 0)
      ride.FareAmount = CalculateRouteFare(ride.Route, false);

    ClearRouteLock(ride);

    _db.RideHistories.Add(new RideHistory
    {
      Id = Guid.NewGuid(),
      RideId = ride.Id,
      FromStatus = from,
      ToStatus = RideStatus.Completed,
      ChangedByUserId = userId,
      Note = $"Ride completed & fare settled (PKR {ride.FareAmount:N0})",
      ChangedAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    });

    await _db.SaveChangesAsync();
    await PublishStatusAsync(id, RideStatus.Completed.ToString(), from.ToString(), $"Ride completed. Fare PKR {ride.FareAmount:N0} settled via wallet.", userId);
    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), $"Ride completed & PKR {ride.FareAmount:N0} settled!");
  }

  public async Task<ApiResponse<RideDto>> CompleteParticipantAsync(Guid id, Guid actorUserId, Guid? targetPassengerUserId = null)
  {
    _db.ChangeTracker.Clear();
    var ride = await _db.Rides
        .Include(r => r.Route)
        .Include(r => r.Participants).ThenInclude(p => p.User)
        .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

    if (ride == null)
      return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    var actor = ride.Participants.FirstOrDefault(p => p.UserId == actorUserId && !p.IsDeleted);
    if (actor == null)
      return ApiResponse<RideDto>.FailureResponse("Not allowed.");

    if (ride.Status != RideStatus.InProgress)
      return ApiResponse<RideDto>.FailureResponse("Ride must be In Progress to complete a passenger drop-off.");

    var passengerId = targetPassengerUserId ?? actorUserId;
    if (actor.Role == ParticipantRole.Passenger && passengerId != actorUserId)
      return ApiResponse<RideDto>.FailureResponse("Passengers can only complete their own leg.");

    var target = ride.Participants.FirstOrDefault(p =>
        !p.IsDeleted &&
        p.Role == ParticipantRole.Passenger &&
        p.UserId == passengerId);

    if (target == null)
      return ApiResponse<RideDto>.FailureResponse("Passenger not found on this ride.");

    if (string.Equals(target.Status, "Completed", StringComparison.OrdinalIgnoreCase))
      return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Passenger drop-off already completed.");

    target.Status = "Completed";
    target.CompletedAt = DateTime.UtcNow;
    target.UpdatedAt = DateTime.UtcNow;

    var driver = ride.Participants.FirstOrDefault(p => !p.IsDeleted && p.Role == ParticipantRole.Driver);
    var paxFare = await ComputePassengerShareAsync(ride, target.UserId);
    if (driver != null)
    {
      await SettlePassengerPaymentOnDropOffAsync(ride, target.UserId, driver.UserId, paxFare);
    }

    var remainingActive = ride.Participants.Count(p =>
        !p.IsDeleted &&
        p.Role == ParticipantRole.Passenger &&
        !string.Equals(p.Status, "Completed", StringComparison.OrdinalIgnoreCase));

    var paxName = target.User != null
        ? $"{target.User.FirstName} {target.User.LastName}".Trim()
        : "Passenger";

    if (remainingActive == 0)
    {
      if (driver != null)
      {
        driver.Status = "Completed";
        driver.CompletedAt = DateTime.UtcNow;
        driver.UpdatedAt = DateTime.UtcNow;
      }

      var from = ride.Status;
      ride.Status = RideStatus.Completed;
      ride.CompletedAt = DateTime.UtcNow;
      if (!ride.FareAmount.HasValue || ride.FareAmount <= 0)
        ride.FareAmount = paxFare;
      ClearRouteLock(ride);

      _db.RideHistories.Add(new RideHistory
      {
        Id = Guid.NewGuid(),
        RideId = ride.Id,
        FromStatus = from,
        ToStatus = RideStatus.Completed,
        ChangedByUserId = actorUserId,
        Note = $"{paxName} dropped off (PKR {paxFare:N0} settled) — all passengers completed",
        ChangedAt = DateTime.UtcNow,
        CreatedAt = DateTime.UtcNow
      });

      await _db.SaveChangesAsync();
      await PublishStatusAsync(id, RideStatus.Completed.ToString(), from.ToString(), $"{paxName} dropped off (PKR {paxFare:N0} settled). Trip completed.", actorUserId);
      return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), $"{paxName} dropped off (PKR {paxFare:N0} settled). Trip completed.");
    }

    _db.RideHistories.Add(new RideHistory
    {
      Id = Guid.NewGuid(),
      RideId = ride.Id,
      FromStatus = ride.Status,
      ToStatus = ride.Status,
      ChangedByUserId = actorUserId,
      Note = $"{paxName} dropped off at destination — PKR {paxFare:N0} shared fare settled ({remainingActive} passenger remaining)",
      ChangedAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    });

    await _db.SaveChangesAsync();
    await PublishStatusAsync(
        id,
        ride.Status.ToString(),
        null,
        $"{paxName} reached destination (PKR {paxFare:N0} shared fare settled). Shared ride continues for remaining passenger.",
        actorUserId);

    return ApiResponse<RideDto>.SuccessResponse(
        await LoadDto(id),
        $"{paxName} dropped off & PKR {paxFare:N0} shared fare settled. Ride continues for remaining passenger.");
  }

  public async Task<ApiResponse<RideDto>> CancelAsync(Guid id, Guid userId, string? reason)
  {
    _db.ChangeTracker.Clear();
    var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");
    if (!ride.Participants.Any(p => p.UserId == userId && !p.IsDeleted))
      return ApiResponse<RideDto>.FailureResponse("Not allowed.");

    if (ride.Status == RideStatus.InProgress)
      return ApiResponse<RideDto>.FailureResponse("Ride cannot be cancelled once it has started.");

    try { RideStateMachine.EnsureCanTransition(ride.Status, RideStatus.Cancelled); }
    catch (InvalidOperationException ex) { return ApiResponse<RideDto>.FailureResponse(ex.Message); }

    var from = ride.Status;
    ride.Status = RideStatus.Cancelled;
    ride.CancelledAt = DateTime.UtcNow;
    ride.CancellationReason = reason;
    ClearRouteLock(ride);

    _db.RideHistories.Add(new RideHistory
    {
      Id = Guid.NewGuid(),
      RideId = ride.Id,
      FromStatus = from,
      ToStatus = RideStatus.Cancelled,
      ChangedByUserId = userId,
      Note = reason ?? "Cancelled by user",
      ChangedAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    });

    try { await _db.SaveChangesAsync(); }
    catch (DbUpdateConcurrencyException)
    {
      return ApiResponse<RideDto>.FailureResponse("Concurrent update. Refresh and try again.");
    }

    await PublishStatusAsync(id, RideStatus.Cancelled.ToString(), from.ToString(), "Ride cancelled.", userId);
    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), "Ride cancelled.");
  }

  private async Task<ApiResponse<RideDto>> SimpleTransition(Guid id, Guid userId, RideStatus to, bool driverOnly, string note)
  {
    _db.ChangeTracker.Clear();
    var ride = await _db.Rides.Include(r => r.Participants).FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);
    if (ride == null) return ApiResponse<RideDto>.FailureResponse("Ride not found.");

    var isDriver = ride.Participants.Any(p => p.UserId == userId && p.Role == ParticipantRole.Driver && !p.IsDeleted);
    var isPart = ride.Participants.Any(p => p.UserId == userId && !p.IsDeleted);
    if (driverOnly && !isDriver) return ApiResponse<RideDto>.FailureResponse("Only the driver can perform this action.");
    if (!driverOnly && !isPart) return ApiResponse<RideDto>.FailureResponse("Not allowed.");

    try { RideStateMachine.EnsureCanTransition(ride.Status, to); }
    catch (InvalidOperationException ex) { return ApiResponse<RideDto>.FailureResponse(ex.Message); }

    var from = ride.Status;
    ride.Status = to;
    ride.UpdatedAt = DateTime.UtcNow;

    _db.RideHistories.Add(new RideHistory
    {
      Id = Guid.NewGuid(),
      RideId = ride.Id,
      FromStatus = from,
      ToStatus = to,
      ChangedByUserId = userId,
      Note = note,
      ChangedAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    });

    try { await _db.SaveChangesAsync(); }
    catch (DbUpdateConcurrencyException)
    {
      return ApiResponse<RideDto>.FailureResponse("Concurrent update. Refresh and try again.");
    }

    await PublishStatusAsync(id, to.ToString(), from.ToString(), note, userId);
    return ApiResponse<RideDto>.SuccessResponse(await LoadDto(id), note);
  }

  private async Task<Ride?> LoadRide(Guid id) =>
      await _db.Rides.AsNoTracking()
          .Include(r => r.Route).Include(r => r.Vehicle)
          .Include(r => r.Participants).ThenInclude(p => p.User)
          .Include(r => r.History)
          .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

  private async Task<RideDto> LoadDto(Guid id)
  {
    var ride = await LoadRide(id);
    return ride == null ? new RideDto { Id = id } : Map(ride);
  }

  private static RideDto Map(Ride r)
  {
    var activeParts = r.Participants?.Where(p => !p.IsDeleted).ToList() ?? new List<RideParticipant>();
    var passengerCount = activeParts.Count(p => p.Role == ParticipantRole.Passenger);
    var isShared = passengerCount > 1;
    var computedFare = r.FareAmount.HasValue && r.FareAmount.Value > 0
        ? r.FareAmount.Value
        : CalculateRouteFare(r.Route, isShared) * Math.Max(1, passengerCount);

    return new RideDto
    {
      Id = r.Id,
      RouteId = r.RouteId,
      SourceAddress = r.Route?.SourceAddress ?? "",
      DestinationAddress = r.Route?.DestinationAddress ?? "",
      TravelDate = r.TravelDate,
      ScheduledDepartureTime = r.ScheduledDepartureTime.ToString("HH:mm"),
      Status = r.Status.ToString(),
      VehicleId = r.VehicleId,
      VehicleInfo = r.Vehicle != null ? $"{r.Vehicle.Make} {r.Vehicle.Model}" : null,
      FareAmount = computedFare,
      CancellationReason = r.CancellationReason,
      ConfirmedAt = r.ConfirmedAt,
      StartedAt = r.StartedAt,
      CompletedAt = r.CompletedAt,
      CreatedAt = r.CreatedAt,
      IsRouteLocked = r.IsRouteLocked,
      LockedDestAddress = r.LockedDestAddress,
      IsSharedTrip = isShared,
      Participants = activeParts.Select(p => new RideParticipantDto
      {
        UserId = p.UserId,
        FullName = p.User != null ? $"{p.User.FirstName} {p.User.LastName}".Trim() : "",
        Role = p.Role.ToString(),
        HasConfirmed = p.HasConfirmed,
        Status = string.IsNullOrWhiteSpace(p.Status) ? "Active" : p.Status,
        CompletedAt = p.CompletedAt,
        PickupAddress = p.PickupAddress,
        DestinationAddress = p.DestinationAddress
      }).ToList(),
      History = r.History?.OrderBy(h => h.ChangedAt).Select(h => new RideHistoryItemDto
      {
        FromStatus = h.FromStatus.ToString(),
        ToStatus = h.ToStatus.ToString(),
        Note = h.Note,
        ChangedAt = h.ChangedAt
      }).ToList() ?? new()
    };
  }
}
