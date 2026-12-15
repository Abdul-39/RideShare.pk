using Microsoft.EntityFrameworkCore;
using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Matching;

public class MatchingService : IMatchingService
{
  private readonly RideSharingDbContext _db;

  private const double SameRouteThresholdKm = 1.0;
  private const double MaxSourceKm = 12.0;
  private const double MaxDestinationKm = 12.0;

  private static readonly RideStatus[] ActiveSharedRideStatuses =
  {
    RideStatus.Matched,
    RideStatus.Confirmed,
    RideStatus.DriverArriving,
    RideStatus.DriverArrived,
    RideStatus.InProgress
  };

  public MatchingService(RideSharingDbContext db)
  {
    _db = db;
  }

  public async Task<IReadOnlyList<MatchResultDto>> FindMatchesAsync(
      RideRequest request,
      CancellationToken ct = default)
  {
    var requestRoute = request.Route;

    if (requestRoute == null)
    {
      requestRoute = await _db.Routes
          .Include(r => r.RideSchedules
              .Where(s => !s.IsDeleted && s.IsActive))
          .FirstOrDefaultAsync(r => r.Id == request.RouteId, ct);
    }

    if (requestRoute == null)
      return Array.Empty<MatchResultDto>();

    var requester = request.User;

    if (requester == null)
    {
      requester = await _db.Users
          .FirstOrDefaultAsync(u => u.Id == request.UserId, ct);
    }

    if (requester == null)
      return Array.Empty<MatchResultDto>();

    var travelDate = request.TravelDate;
    var dayOfWeek = travelDate.DayOfWeek;

    var candidateRoutes = await _db.Routes
        .Include(r => r.User)
        .Include(r => r.RideSchedules
            .Where(s => !s.IsDeleted && s.IsActive))
        .Where(r =>
            r.IsActive &&
            r.IsDriverRoute &&
            !r.IsDeleted &&
            r.UserId != request.UserId &&
            r.User.IsActive &&
            !r.User.IsDeleted)
        .ToListAsync(ct);

    candidateRoutes = candidateRoutes
        .Where(route =>
            route.RideSchedules.Any(schedule =>
                schedule.IsActive &&
                !schedule.IsDeleted &&
                MatchesDay(schedule, dayOfWeek) &&
                IsDateWithinSchedule(schedule, travelDate)))
        .ToList();

    var driverUserIds = candidateRoutes
        .Select(r => r.UserId)
        .Distinct()
        .ToList();

    if (driverUserIds.Count == 0)
    {
      await ClearPendingMatchesAsync(request.Id, ct);
      request.Status = RideRequestStatus.Open;
      await _db.SaveChangesAsync(ct);
      return Array.Empty<MatchResultDto>();
    }

    var driverProfiles = await _db.DriverProfiles
        .Where(d =>
            driverUserIds.Contains(d.UserId) &&
            !d.IsDeleted &&
            d.IsAvailable)
        .ToListAsync(ct);

    var vehicles = await _db.Vehicles
        .Include(v => v.VehicleType)
        .Where(v =>
            driverUserIds.Contains(v.DriverId) &&
            v.IsActive &&
            !v.IsDeleted)
        .ToListAsync(ct);

    var driverRoles = await _db.UserRoles
        .Include(ur => ur.Role)
        .Where(ur =>
            driverUserIds.Contains(ur.UserId) &&
            ur.Role.Name == "Driver")
        .Select(ur => ur.UserId)
        .Distinct()
        .ToListAsync(ct);

    // Load active/locked rides for these drivers so we can enforce co-passenger Women-Only rules
    var activeDriverRides = await _db.Rides
        .AsNoTracking()
        .Include(r => r.Participants).ThenInclude(p => p.User)
        .Include(r => r.RideRequest)
        .Where(r =>
            !r.IsDeleted &&
            ActiveSharedRideStatuses.Contains(r.Status) &&
            r.Participants.Any(p =>
                !p.IsDeleted &&
                p.Role == ParticipantRole.Driver &&
                driverUserIds.Contains(p.UserId)))
        .ToListAsync(ct);

    var effectivePreference = request.GenderPreference;
    if (requester.WomenOnlyPreference)
    {
      effectivePreference = GenderPreference.WomenOnly;
    }

    var requesterWantsWomenOnly =
        requester.WomenOnlyPreference ||
        effectivePreference == GenderPreference.FemaleOnly ||
        effectivePreference == GenderPreference.WomenOnly;

    var preference = new GenderPreferenceRequest(
        effectivePreference,
        requester.Gender);

    var results = new List<(MatchScoreResult score, CandidateDriver candidate)>();

    foreach (var candidateRoute in candidateRoutes)
    {
      if (!driverRoles.Contains(candidateRoute.UserId))
        continue;

      var profile = driverProfiles.FirstOrDefault(p => p.UserId == candidateRoute.UserId);
      if (profile == null)
        continue;

      var vehicle = vehicles
          .Where(v => v.DriverId == candidateRoute.UserId)
          .OrderByDescending(v => v.SeatingCapacity)
          .FirstOrDefault();

      // Check existing co-passengers on driver's active/locked ride (if any)
      var driverActiveRide = activeDriverRides.FirstOrDefault(r =>
          r.Participants.Any(p =>
              !p.IsDeleted &&
              p.Role == ParticipantRole.Driver &&
              p.UserId == candidateRoute.UserId));

      if (driverActiveRide != null)
      {
        var activePassengers = driverActiveRide.Participants
            .Where(p =>
                !p.IsDeleted &&
                p.Role == ParticipantRole.Passenger &&
                !string.Equals(p.Status, "Completed", StringComparison.OrdinalIgnoreCase))
            .ToList();

        var existingRideIsWomenOnly =
            (driverActiveRide.RideRequest != null &&
             (driverActiveRide.RideRequest.GenderPreference == GenderPreference.WomenOnly ||
              driverActiveRide.RideRequest.GenderPreference == GenderPreference.FemaleOnly)) ||
            activePassengers.Any(p => p.User != null && p.User.WomenOnlyPreference);

        // Rule 1: Existing shared ride has a Women-Only passenger -> block Male requesters
        if (existingRideIsWomenOnly && requester.Gender != Gender.Female)
        {
          continue;
        }

        // Rule 2: New requester wants Women-Only co-passengers -> block if ride already has a Male passenger
        if (requesterWantsWomenOnly &&
            activePassengers.Any(p => p.User != null && p.User.Gender != Gender.Female))
        {
          continue;
        }
      }

      var candidate = new CandidateDriver
      {
        User = candidateRoute.User,
        Route = candidateRoute,
        Vehicle = vehicle,
        DriverProfile = profile,
        IsDriver = true
      };

      var score = CalculateScore(
          requestRoute,
          request.PreferredDepartureTime,
          request.TimeToleranceMinutes,
          request.SeatsNeeded,
          preference,
          candidate);

      if (score.IsEligible)
      {
        results.Add((score, candidate));
      }
    }

    var ranked = results
        .OrderByDescending(x => x.score.TotalScore)
        .ToList();

    await ClearPendingMatchesAsync(request.Id, ct);

    var dtos = new List<MatchResultDto>();

    foreach (var item in ranked)
    {
      var score = item.score;
      var candidate = item.candidate;
      var breakdown = BuildScoreBreakdown(score, requestRoute, candidate.Route);

      var match = new RideMatch
      {
        Id = Guid.NewGuid(),
        RideRequestId = request.Id,
        MatchedUserId = candidate.User.Id,
        VehicleId = candidate.Vehicle?.Id,
        MatchedRouteId = candidate.Route.Id,
        MatchScore = score.TotalScore,
        ScoreBreakdown = breakdown,
        Status = MatchStatus.Pending,
        CreatedAt = DateTime.UtcNow
      };

      _db.RideMatches.Add(match);

      dtos.Add(ToDto(match, candidate, score, requestRoute));
    }

    request.Status = ranked.Count > 0
        ? RideRequestStatus.Matching
        : RideRequestStatus.Open;

    try
    {
      await _db.SaveChangesAsync(ct);
    }
    catch (DbUpdateException ex)
    {
      var inner = ex.InnerException?.Message ?? ex.Message;
      throw new InvalidOperationException($"Match save failed: {inner}", ex);
    }

    return dtos;
  }

  public MatchScoreResult CalculateScore(
      Route requestRoute,
      TimeOnly requestTime,
      int toleranceMinutes,
      int seatsNeeded,
      GenderPreferenceRequest preference,
      CandidateDriver candidate)
  {
    var result = new MatchScoreResult();

    if (candidate.Vehicle == null)
    {
      result.RejectionReason = "Driver has no vehicle";
      return result;
    }

    if (candidate.Vehicle.SeatingCapacity < seatsNeeded)
    {
      result.RejectionReason = "Insufficient seats";
      return result;
    }

    if (candidate.DriverProfile != null && !candidate.DriverProfile.IsAvailable)
    {
      result.RejectionReason = "Driver not available";
      return result;
    }

    if (!candidate.User.IsActive)
    {
      result.RejectionReason = "User inactive";
      return result;
    }

    // NOTE: Driver can be Male or Female even when Women-Only preference is enabled.
    // Women-Only restricts co-passengers sharing the ride, enforced in FindMatchesAsync & JoinLockedRideAsync.
    if (preference.Preference == GenderPreference.MaleOnly &&
        candidate.User.Gender != Gender.Male)
    {
      result.RejectionReason = "Gender restriction";
      return result;
    }

    var timeDifference = Math.Abs(
        (candidate.Route.PreferredDepartureTime.ToTimeSpan() - requestTime.ToTimeSpan()).TotalMinutes);

    var effectiveTolerance = Math.Max(
        toleranceMinutes,
        candidate.Route.MaximumTimeToleranceMinutes);

    if (timeDifference > effectiveTolerance)
    {
      result.RejectionReason = "Outside time tolerance";
      return result;
    }

    var sourceKm = HaversineKm(
        (double)requestRoute.SourceLatitude,
        (double)requestRoute.SourceLongitude,
        (double)candidate.Route.SourceLatitude,
        (double)candidate.Route.SourceLongitude);

    var destinationKm = HaversineKm(
        (double)requestRoute.DestinationLatitude,
        (double)requestRoute.DestinationLongitude,
        (double)candidate.Route.DestinationLatitude,
        (double)candidate.Route.DestinationLongitude);

    var isMode1 = sourceKm <= SameRouteThresholdKm && destinationKm <= SameRouteThresholdKm;
    var isMode2 = sourceKm <= MaxSourceKm && destinationKm <= MaxDestinationKm;

    if (isMode1)
    {
      var sourceScore = SameRouteThresholdKm <= 0
          ? 25m
          : (decimal)(25.0 * (1.0 - sourceKm / SameRouteThresholdKm));
      var destinationScore = SameRouteThresholdKm <= 0
          ? 25m
          : (decimal)(25.0 * (1.0 - destinationKm / SameRouteThresholdKm));

      result.SourceProximityScore = Math.Clamp(sourceScore, 0m, 25m);
      result.DestinationProximityScore = Math.Clamp(destinationScore, 0m, 25m);
      result.RouteSimilarityScore = 30m;
    }
    else if (isMode2)
    {
      var sourceScore = MaxSourceKm <= 0
          ? 20m
          : (decimal)(20.0 * (1.0 - sourceKm / MaxSourceKm));
      var destinationScore = MaxDestinationKm <= 0
          ? 20m
          : (decimal)(20.0 * (1.0 - destinationKm / MaxDestinationKm));

      result.SourceProximityScore = Math.Clamp(sourceScore, 0m, 20m);
      result.DestinationProximityScore = Math.Clamp(destinationScore, 0m, 20m);
      result.RouteSimilarityScore = 10m;
    }
    else
    {
      result.RejectionReason = "Route too far for Mode 1 or Mode 2";
      return result;
    }

    if (effectiveTolerance <= 0)
    {
      result.TimeCompatibilityScore = timeDifference == 0 ? 20m : 0m;
    }
    else
    {
      result.TimeCompatibilityScore = Math.Clamp(
          (decimal)(20.0 * (1.0 - timeDifference / effectiveTolerance)),
          0m,
          20m);
    }

    result.VerificationScore = candidate.User.IsVerified ? 5m : 0m;
    result.PreferenceScore = candidate.Vehicle.SeatingCapacity >= seatsNeeded + 1 ? 5m : 3m;

    result.TotalScore =
        result.SourceProximityScore +
        result.DestinationProximityScore +
        result.RouteSimilarityScore +
        result.TimeCompatibilityScore +
        result.VerificationScore +
        result.PreferenceScore;

    result.IsEligible = true;
    return result;
  }

  private static bool MatchesDay(RideSchedule schedule, DayOfWeek day)
  {
    return day switch
    {
      DayOfWeek.Monday => schedule.Monday,
      DayOfWeek.Tuesday => schedule.Tuesday,
      DayOfWeek.Wednesday => schedule.Wednesday,
      DayOfWeek.Thursday => schedule.Thursday,
      DayOfWeek.Friday => schedule.Friday,
      DayOfWeek.Saturday => schedule.Saturday,
      DayOfWeek.Sunday => schedule.Sunday,
      _ => false
    };
  }

  private static bool IsDateWithinSchedule(RideSchedule schedule, DateOnly travelDate)
  {
    if (schedule.EffectiveFrom.HasValue && travelDate < schedule.EffectiveFrom.Value)
      return false;
    if (schedule.EffectiveTo.HasValue && travelDate > schedule.EffectiveTo.Value)
      return false;
    return true;
  }

  private async Task ClearPendingMatchesAsync(Guid rideRequestId, CancellationToken ct)
  {
    await _db.RideMatches
        .IgnoreQueryFilters()
        .Where(m => m.RideRequestId == rideRequestId && m.Status == MatchStatus.Pending)
        .ExecuteDeleteAsync(ct);
  }

  private static string BuildScoreBreakdown(MatchScoreResult score, Route requestRoute, Route candidateRoute)
  {
    var sourceKm = HaversineKm(
        (double)requestRoute.SourceLatitude,
        (double)requestRoute.SourceLongitude,
        (double)candidateRoute.SourceLatitude,
        (double)candidateRoute.SourceLongitude);

    var destinationKm = HaversineKm(
        (double)requestRoute.DestinationLatitude,
        (double)requestRoute.DestinationLongitude,
        (double)candidateRoute.DestinationLatitude,
        (double)candidateRoute.DestinationLongitude);

    var mode = sourceKm <= SameRouteThresholdKm && destinationKm <= SameRouteThresholdKm
        ? "Mode 1 - Same Route"
        : "Mode 2 - Close Route";

    return
        $"{mode}; " +
        $"Source:{score.SourceProximityScore:F1}; " +
        $"Dest:{score.DestinationProximityScore:F1}; " +
        $"Route:{score.RouteSimilarityScore:F1}; " +
        $"Time:{score.TimeCompatibilityScore:F1}; " +
        $"Verified:{score.VerificationScore:F1}; " +
        $"Pref:{score.PreferenceScore:F1}; " +
        $"SourceDistance:{sourceKm:F2}km; " +
        $"DestinationDistance:{destinationKm:F2}km";
  }

  public static double HaversineKm(double lat1, double lon1, double lat2, double lon2)
  {
    const double EarthRadiusKm = 6371.0;
    var dLat = DegreesToRadians(lat2 - lat1);
    var dLon = DegreesToRadians(lon2 - lon1);

    var a =
        Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
        Math.Cos(DegreesToRadians(lat1)) *
        Math.Cos(DegreesToRadians(lat2)) *
        Math.Sin(dLon / 2) * Math.Sin(dLon / 2);

    a = Math.Clamp(a, 0.0, 1.0);
    var c = 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
    return EarthRadiusKm * c;
  }

  private static double DegreesToRadians(double degrees) => degrees * Math.PI / 180.0;

  private static MatchResultDto ToDto(
      RideMatch match,
      CandidateDriver candidate,
      MatchScoreResult score,
      Route requestRoute)
  {
    return new MatchResultDto
    {
      MatchId = match.Id,
      RideRequestId = match.RideRequestId,
      MatchedUserId = candidate.User.Id,
      MatchedUserName = $"{candidate.User.FirstName} {candidate.User.LastName}".Trim(),
      IsVerified = candidate.User.IsVerified,
      Gender = candidate.User.Gender.ToString(),
      VehicleId = candidate.Vehicle?.Id,
      VehicleInfo = candidate.Vehicle == null ? null : $"Seats: {candidate.Vehicle.SeatingCapacity}",
      SeatingCapacity = candidate.Vehicle?.SeatingCapacity,
      MatchedRouteSource = candidate.Route.SourceAddress,
      MatchedRouteDestination = candidate.Route.DestinationAddress,
      MatchedDepartureTime = candidate.Route.PreferredDepartureTime.ToString("HH:mm"),
      MatchScore = score.TotalScore,
      ScoreBreakdown = BuildScoreBreakdown(score, requestRoute, candidate.Route),
      Status = match.Status.ToString()
    };
  }
}
