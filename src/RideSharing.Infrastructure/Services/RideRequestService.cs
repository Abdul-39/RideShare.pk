using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using RideSharing.Application.Common;
using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.SignalR;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Services;

public class RideRequestService : IRideRequestService
{
  private readonly RideSharingDbContext _db;
  private readonly IMatchingService _matching;
  private readonly INotificationService _notifications;
  private readonly IRideService _rides;
  private readonly IHubContext<RideHub> _hub;
  private readonly ILogger<RideRequestService> _log;

  private static readonly RideStatus[] LockActiveStatuses =
  {
    RideStatus.Confirmed,
    RideStatus.DriverArriving,
    RideStatus.DriverArrived,
    RideStatus.InProgress
  };

  public RideRequestService(
      RideSharingDbContext db,
      IMatchingService matching,
      INotificationService notifications,
      IRideService rides,
      IHubContext<RideHub> hub,
      ILogger<RideRequestService> log)
  {
    _db = db;
    _matching = matching;
    _notifications = notifications;
    _rides = rides;
    _hub = hub;
    _log = log;
  }

  public async Task<ApiResponse<RideRequestDto>> CreateAsync(
      Guid userId,
      CreateRideRequestDto request)
  {
    var route = await _db.Routes
        .FirstOrDefaultAsync(r =>
            r.Id == request.RouteId &&
            r.UserId == userId &&
            !r.IsDeleted);

    if (route == null)
      return ApiResponse<RideRequestDto>.FailureResponse("Route not found or not owned by you.");

    if (!TimeOnly.TryParse(request.PreferredDepartureTime, out var time))
      return ApiResponse<RideRequestDto>.FailureResponse("Invalid departure time.");

    if (request.SeatsNeeded < 1 || request.SeatsNeeded > 20)
      return ApiResponse<RideRequestDto>.FailureResponse("Seats needed must be between 1 and 20.");

    if (request.TimeToleranceMinutes < 0 || request.TimeToleranceMinutes > 120)
      return ApiResponse<RideRequestDto>.FailureResponse("Time tolerance must be 0–120 minutes.");

    var entity = new RideRequest
    {
      Id = Guid.NewGuid(),
      UserId = userId,
      RouteId = request.RouteId,
      TravelDate = request.TravelDate,
      PreferredDepartureTime = time,
      SeatsNeeded = request.SeatsNeeded,
      GenderPreference = request.GenderPreference,
      TimeToleranceMinutes =
            request.TimeToleranceMinutes <= 0 ? 15 : request.TimeToleranceMinutes,
      Status = RideRequestStatus.Open,
      Notes = request.Notes,
      CreatedAt = DateTime.UtcNow
    };

    _db.RideRequests.Add(entity);
    await _db.SaveChangesAsync();
    entity.Route = route;

    try
    {
      _log.LogInformation(
          "Starting automatic matching for RideRequest {RequestId}. Route: {RouteId}, User: {UserId}",
          entity.Id, entity.RouteId, entity.UserId);

      var matches = await _matching.FindMatchesAsync(entity);

      _log.LogInformation(
          "Automatic matching completed for RideRequest {RequestId}. Matches found: {MatchCount}",
          entity.Id, matches?.Count ?? 0);

      if (matches != null && matches.Count > 0)
      {
        var pSrc = route.SourceAddress ?? "pickup";
        var pDst = route.DestinationAddress ?? "dropoff";

        foreach (var m in matches
            .GroupBy(x => x.MatchedUserId)
            .Select(g => g.OrderByDescending(x => x.MatchScore).First()))
        {
          var title = m.IsSharedTripOffer ? "New shared ride match" : "New ride match";
          var msg = m.IsSharedTripOffer
              ? $"A co-passenger requested a shared ride along your active route ({pSrc} → {pDst})."
              : $"A passenger nearby requested a ride ({pSrc} → {pDst}). Open matches to respond.";

          await NotifyUserAsync(
              m.MatchedUserId,
              "NewMatch",
              title,
              msg,
              m.LockedActiveRideId,
              m.MatchId);
        }
      }
    }
    catch (Exception ex)
    {
      _log.LogError(ex,
          "MATCHING FAILED for RideRequest {RequestId}. Route: {RouteId}, User: {UserId}",
          entity.Id, entity.RouteId, entity.UserId);
    }

    return ApiResponse<RideRequestDto>.SuccessResponse(Map(entity), "Ride request created.");
  }

  public async Task<ApiResponse<List<RideRequestDto>>> GetMyAsync(Guid userId)
  {
    var list = await _db.RideRequests
        .Include(r => r.Route)
        .Include(r => r.Matches.Where(m => !m.IsDeleted))
        .Where(r => r.UserId == userId && !r.IsDeleted)
        .OrderByDescending(r => r.CreatedAt)
        .ToListAsync();

    return ApiResponse<List<RideRequestDto>>.SuccessResponse(list.Select(Map).ToList());
  }

  public async Task<ApiResponse<RideRequestDto>> GetByIdAsync(Guid id, Guid userId, bool isAdmin)
  {
    var entity = await _db.RideRequests
        .Include(r => r.Route)
        .Include(r => r.Matches.Where(m => !m.IsDeleted))
        .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

    if (entity == null)
      return ApiResponse<RideRequestDto>.FailureResponse("Request not found.");

    if (!isAdmin && entity.UserId != userId)
      return ApiResponse<RideRequestDto>.FailureResponse("Not allowed.");

    return ApiResponse<RideRequestDto>.SuccessResponse(Map(entity));
  }

  public async Task<ApiResponse> CancelAsync(Guid id, Guid userId)
  {
    var entity = await _db.RideRequests
        .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted);

    if (entity == null)
      return ApiResponse.FailureResponse("Request not found.");

    if (entity.UserId != userId)
      return ApiResponse.FailureResponse("Not allowed.");

    entity.Status = RideRequestStatus.Cancelled;
    entity.UpdatedAt = DateTime.UtcNow;
    await _db.SaveChangesAsync();

    return ApiResponse.SuccessResponse("Request cancelled.");
  }

  public async Task<ApiResponse<List<MatchResultDto>>> RunMatchingAsync(Guid requestId, Guid userId)
  {
    var entity = await _db.RideRequests
        .Include(r => r.Route)
        .Include(r => r.User)
        .FirstOrDefaultAsync(r => r.Id == requestId && !r.IsDeleted);

    if (entity == null)
      return ApiResponse<List<MatchResultDto>>.FailureResponse("Request not found.");

    if (entity.UserId != userId)
      return ApiResponse<List<MatchResultDto>>.FailureResponse("Not allowed.");

    if (entity.Status == RideRequestStatus.Cancelled)
      return ApiResponse<List<MatchResultDto>>.FailureResponse("Request is cancelled.");

    var matches = await _matching.FindMatchesAsync(entity);

    if (matches != null && matches.Count > 0)
    {
      var pSrc = entity.Route?.SourceAddress ?? "pickup";
      var pDst = entity.Route?.DestinationAddress ?? "dropoff";

      foreach (var m in matches
          .GroupBy(x => x.MatchedUserId)
          .Select(g => g.OrderByDescending(x => x.MatchScore).First()))
      {
        var title = m.IsSharedTripOffer ? "New shared ride match" : "New ride match";
        var msg = m.IsSharedTripOffer
            ? $"A co-passenger requested a shared ride along your active route ({pSrc} → {pDst})."
            : $"A passenger nearby requested a ride ({pSrc} → {pDst}). Open matches to respond.";

        await NotifyUserAsync(
            m.MatchedUserId,
            "NewMatch",
            title,
            msg,
            m.LockedActiveRideId,
            m.MatchId);
      }
    }

    return await GetMatchesAsync(requestId, userId);
  }

  public async Task<ApiResponse<List<MatchResultDto>>> GetMatchesAsync(Guid requestId, Guid userId)
  {
    var entity = await _db.RideRequests
        .FirstOrDefaultAsync(r => r.Id == requestId && !r.IsDeleted);

    if (entity == null)
      return ApiResponse<List<MatchResultDto>>.FailureResponse("Request not found.");

    if (entity.UserId != userId)
      return ApiResponse<List<MatchResultDto>>.FailureResponse("Not allowed.");

    var matches = await _db.RideMatches
        .Include(m => m.MatchedUser)
        .Include(m => m.Vehicle)
        .Include(m => m.MatchedRoute)
        .Where(m => m.RideRequestId == requestId && !m.IsDeleted)
        .OrderByDescending(m => m.MatchScore)
        .ToListAsync();

    var driverIds = matches.Select(m => m.MatchedUserId).Distinct().ToList();

    // Check if any matched driver currently has a locked active ride (shared ride awareness)
    var lockedRides = await _db.Rides
        .AsNoTracking()
        .Include(r => r.Participants).ThenInclude(p => p.User)
        .Where(r => r.IsRouteLocked && !r.IsDeleted && LockActiveStatuses.Contains(r.Status))
        .ToListAsync();

    var lockedRideByDriver = new Dictionary<Guid, Ride>();
    foreach (var r in lockedRides)
    {
      var drv = r.Participants.FirstOrDefault(p => !p.IsDeleted && p.Role == ParticipantRole.Driver);
      if (drv != null && driverIds.Contains(drv.UserId))
        lockedRideByDriver[drv.UserId] = r;
    }

    var dtos = matches.Select(m =>
    {
      lockedRideByDriver.TryGetValue(m.MatchedUserId, out var lockedRide);
      var coPassengers = lockedRide?.Participants
          .Where(p => !p.IsDeleted &&
                      p.Role == ParticipantRole.Passenger &&
                      p.UserId != userId &&
                      !string.Equals(p.Status, "Completed", StringComparison.OrdinalIgnoreCase))
          .Select(p => p.User != null ? $"{p.User.FirstName} {p.User.LastName}".Trim() : "Passenger")
          .ToList() ?? new List<string>();

      return new MatchResultDto
      {
        MatchId = m.Id,
        RideRequestId = m.RideRequestId,
        MatchedUserId = m.MatchedUserId,
        MatchedUserName =
              m.MatchedUser != null
                  ? $"{m.MatchedUser.FirstName} {m.MatchedUser.LastName}".Trim()
                  : "",
        IsVerified = m.MatchedUser?.IsVerified ?? false,
        Gender = m.MatchedUser?.Gender.ToString() ?? "",
        VehicleId = m.VehicleId,
        VehicleInfo = m.Vehicle != null ? $"{m.Vehicle.Make} {m.Vehicle.Model}" : null,
        SeatingCapacity = m.Vehicle?.SeatingCapacity,
        MatchedRouteSource = m.MatchedRoute?.SourceAddress,
        MatchedRouteDestination = m.MatchedRoute?.DestinationAddress,
        MatchedDepartureTime = m.MatchedRoute?.PreferredDepartureTime.ToString("HH:mm"),
        MatchScore = m.MatchScore,
        ScoreBreakdown = m.ScoreBreakdown,
        Status = m.Status.ToString(),
        LockedActiveRideId = lockedRide?.Id,
        IsSharedTripOffer = lockedRide != null,
        CoPassengers = coPassengers
      };
    }).ToList();

    return ApiResponse<List<MatchResultDto>>.SuccessResponse(dtos);
  }

  /// <summary>
  /// Accept: mark match Accepted, then CreateFromMatchAsync (S3 join if driver locked).
  /// Return the created/joined RideId to the frontend.
  /// </summary>
  public async Task<ApiResponse<RespondToMatchResultDto>> RespondToMatchAsync(
      Guid matchId,
      Guid userId,
      bool accept)
  {
    var match = await _db.RideMatches
        .Include(m => m.RideRequest)
            .ThenInclude(r => r!.Route)
        .Include(m => m.RideRequest)
            .ThenInclude(r => r!.User)
        .FirstOrDefaultAsync(m => m.Id == matchId && !m.IsDeleted);

    if (match == null)
      return ApiResponse<RespondToMatchResultDto>.FailureResponse("Match not found.");

    if (match.RideRequest.UserId != userId)
      return ApiResponse<RespondToMatchResultDto>.FailureResponse("Not allowed.");

    if (match.Status != MatchStatus.Pending)
      return ApiResponse<RespondToMatchResultDto>.FailureResponse("Match is no longer pending.");

    if (!accept)
    {
      match.Status = MatchStatus.Rejected;
      match.UpdatedAt = DateTime.UtcNow;
      await _db.SaveChangesAsync();

      return ApiResponse<RespondToMatchResultDto>.SuccessResponse(
          new RespondToMatchResultDto
          {
            RideId = Guid.Empty,
            IsSharedTrip = false
          },
          "Match rejected.");
    }

    match.Status = MatchStatus.Accepted;
    match.UpdatedAt = DateTime.UtcNow;
    match.RideRequest.Status = RideRequestStatus.Matched;

    var others = await _db.RideMatches
        .Where(m =>
            m.RideRequestId == match.RideRequestId &&
            m.Id != matchId &&
            m.Status == MatchStatus.Pending &&
            !m.IsDeleted)
        .ToListAsync();

    foreach (var o in others)
    {
      o.Status = MatchStatus.Expired;
      o.UpdatedAt = DateTime.UtcNow;
    }

    await _db.SaveChangesAsync();

    _db.ChangeTracker.Clear();

    var rideResult = await _rides.CreateFromMatchAsync(userId, matchId);

    Guid? rideId = rideResult.Success ? rideResult.Data?.Id : null;

    var joined = rideResult.Success &&
                 (string.Equals(rideResult.Message, "Joined shared ride.", StringComparison.OrdinalIgnoreCase)
                  || (rideResult.Message?.Contains("Joined shared", StringComparison.OrdinalIgnoreCase) ?? false));

    if (!rideResult.Success)
    {
      return ApiResponse<RespondToMatchResultDto>.FailureResponse(
          rideResult.Message ?? "Match accepted but ride could not be created/joined.");
    }

    if (!rideId.HasValue || rideId.Value == Guid.Empty)
    {
      return ApiResponse<RespondToMatchResultDto>.FailureResponse(
          "Ride operation succeeded but no valid Ride ID was returned.");
    }

    var src = match.RideRequest?.Route?.SourceAddress ?? "pickup";
    var dst = match.RideRequest?.Route?.DestinationAddress ?? "dropoff";
    var joinerName = match.RideRequest?.User != null
        ? $"{match.RideRequest.User.FirstName} {match.RideRequest.User.LastName}".Trim()
        : "A passenger";

    await MarkDriverNewMatchesReadAsync(match.MatchedUserId);

    if (joined)
    {
      // 1. Notify Driver
      await NotifyUserAsync(
          match.MatchedUserId,
          "SharedRideJoined",
          "Shared Ride Matched",
          $"{joinerName} joined your active shared ride ({src} → {dst}).",
          rideId,
          match.Id);

      // 2. Notify Existing Co-Passengers (e.g., Passenger A)
      var existingPassengers = await _db.RideParticipants
          .AsNoTracking()
          .Where(p => p.RideId == rideId.Value &&
                      !p.IsDeleted &&
                      p.Role == ParticipantRole.Passenger &&
                      p.UserId != userId)
          .Select(p => p.UserId)
          .ToListAsync();

      foreach (var existingPaxId in existingPassengers)
      {
        await NotifyUserAsync(
            existingPaxId,
            "SharedRideJoined",
            "Shared Ride Update",
            $"{joinerName} joined your shared ride ({src} → {dst}). You are now on a shared trip.",
            rideId,
            match.Id);
      }
    }
    else
    {
      await NotifyUserAsync(
          match.MatchedUserId,
          "MatchAccepted",
          "Match accepted",
          $"Passenger accepted your match ({src} → {dst}). Open My Rides to confirm.",
          rideId,
          match.Id);
    }

    return ApiResponse<RespondToMatchResultDto>.SuccessResponse(
        new RespondToMatchResultDto
        {
          RideId = rideId.Value,
          IsSharedTrip = joined
        },
        joined
            ? "Joined shared ride. Driver and co-passenger notified."
            : "Match accepted. Ride created. Driver notified.");
  }

  private async Task MarkDriverNewMatchesReadAsync(Guid driverId)
  {
    try
    {
      var list = await _db.Set<AppNotification>()
          .Where(n => n.UserId == driverId && !n.IsRead)
          .ToListAsync();

      var changed = false;
      foreach (var n in list)
      {
        var typeStr = n.Type.ToString();
        var title = n.Title ?? "";
        if (typeStr.Contains("NewMatch", StringComparison.OrdinalIgnoreCase) ||
            title.Contains("New ride match", StringComparison.OrdinalIgnoreCase) ||
            title.Contains("NewMatch", StringComparison.OrdinalIgnoreCase))
        {
          n.IsRead = true;
          changed = true;
        }
      }

      if (changed)
        await _db.SaveChangesAsync();
    }
    catch (Exception ex)
    {
      _log.LogWarning(ex, "Could not mark old NewMatch read for driver {DriverId}", driverId);
    }
  }

  private async Task NotifyUserAsync(
      Guid targetUserId,
      string type,
      string title,
      string message,
      Guid? rideId,
      Guid? matchId)
  {
    try
    {
      NotificationType notifType = NotificationType.NewMatch;
      if (string.Equals(type, "MatchAccepted", StringComparison.OrdinalIgnoreCase) ||
          string.Equals(type, "SharedRideJoined", StringComparison.OrdinalIgnoreCase))
        notifType = NotificationType.MatchAccepted;

      await _notifications.CreateForUserAsync(
          targetUserId,
          notifType,
          title,
          message,
          rideId ?? matchId,
          rideId.HasValue ? $"/app/rides/lifecycle/{rideId}" : "/app/rides/lifecycle");
    }
    catch (Exception ex)
    {
      _log.LogWarning(ex, "DB notification failed for user {UserId}", targetUserId);
    }

    try
    {
      await _hub.Clients
          .Group(RideHub.UserGroup(targetUserId))
          .SendAsync("ReceiveUserNotification", new
          {
            type,
            title,
            message,
            body = message,
            rideId,
            matchId,
            at = DateTime.UtcNow
          });
    }
    catch (Exception ex)
    {
      _log.LogWarning(ex, "SignalR notify failed for user {UserId}", targetUserId);
    }
  }

  private static RideRequestDto Map(RideRequest r) => new()
  {
    Id = r.Id,
    UserId = r.UserId,
    RouteId = r.RouteId,
    SourceAddress = r.Route?.SourceAddress ?? "",
    DestinationAddress = r.Route?.DestinationAddress ?? "",
    SourceLatitude = r.Route?.SourceLatitude ?? 0,
    SourceLongitude = r.Route?.SourceLongitude ?? 0,
    DestinationLatitude = r.Route?.DestinationLatitude ?? 0,
    DestinationLongitude = r.Route?.DestinationLongitude ?? 0,
    TravelDate = r.TravelDate,
    PreferredDepartureTime = r.PreferredDepartureTime.ToString("HH:mm"),
    SeatsNeeded = r.SeatsNeeded,
    GenderPreference = r.GenderPreference.ToString(),
    TimeToleranceMinutes = r.TimeToleranceMinutes,
    Status = r.Status.ToString(),
    Notes = r.Notes,
    CreatedAt = r.CreatedAt,
    MatchCount = r.Matches?.Count(m => !m.IsDeleted) ?? 0
  };
}
