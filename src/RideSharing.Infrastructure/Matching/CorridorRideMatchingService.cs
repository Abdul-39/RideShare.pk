using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

using RideSharing.Application.DTOs.Geo;
using RideSharing.Application.DTOs.Rides;
using RideSharing.Application.Interfaces;
using RideSharing.Application.Options;

using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;

using RideSharing.Infrastructure.Geo;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Matching;

public class CorridorRideMatchingService : IRideMatchingService
{
  private readonly RideSharingDbContext _db;
  private readonly IRoutingService _routing;
  private readonly MatchingOptions _opt;
  private readonly ILogger<CorridorRideMatchingService> _log;

  private const double NearbySourceDistanceKm = 12.0;
  private const double LiveGpsMatchRadiusKm = 6.0;
  private const int LiveGpsMaxAgeMinutes = 15;
  private const double NearbyDestinationDistanceKm = 500.0;

  public CorridorRideMatchingService(
      RideSharingDbContext db,
      IRoutingService routing,
      IOptions<MatchingOptions> opt,
      ILogger<CorridorRideMatchingService> log)
  {
    _db = db;
    _routing = routing;
    _opt = opt.Value;
    _log = log;
  }

  public async Task<IReadOnlyList<CorridorMatchDto>> FindMatchesAsync(
      RideRequest request,
      CancellationToken ct = default)
  {
    await _db.Entry(request)
        .Reference(r => r.Route)
        .LoadAsync(ct);

    await _db.Entry(request)
        .Reference(r => r.User)
        .LoadAsync(ct);

    var passengerRoute = request.Route
        ?? throw new InvalidOperationException(
            "Ride request has no route.");

    var passengerUser = request.User
        ?? throw new InvalidOperationException(
            "Ride request has no user.");

    var pickup = new GeoPoint(
        (double)passengerRoute.SourceLatitude,
        (double)passengerRoute.SourceLongitude);

    var dropoff = new GeoPoint(
        (double)passengerRoute.DestinationLatitude,
        (double)passengerRoute.DestinationLongitude);

    var passengerRouteDistanceKm =
        passengerRoute.DistanceKm;

    if (!passengerRouteDistanceKm.HasValue ||
        passengerRouteDistanceKm.Value <= 0)
    {
      try
      {
        var passengerGeometry =
            await _routing.GetRouteAsync(
                (double)passengerRoute.SourceLatitude,
                (double)passengerRoute.SourceLongitude,
                (double)passengerRoute.DestinationLatitude,
                (double)passengerRoute.DestinationLongitude,
                ct);

        if (passengerGeometry.Points.Count >= 2)
        {
          passengerRouteDistanceKm =
              passengerGeometry.Points
                  .Zip(
                      passengerGeometry.Points.Skip(1),
                      (a, b) =>
                          GeoMath.HaversineKm(
                              a.Latitude,
                              a.Longitude,
                              b.Latitude,
                              b.Longitude))
                  .Sum();
        }
      }
      catch (Exception ex)
      {
        _log.LogWarning(
            ex,
            "PASSENGER ROUTE DISTANCE: Unable to calculate road distance " +
            "for Request={RequestId}, Route={RouteId}",
            request.Id,
            passengerRoute.Id);
      }
    }

    var effectiveKm = passengerRouteDistanceKm.HasValue && passengerRouteDistanceKm.Value > 0
        ? (double)passengerRouteDistanceKm.Value
        : GeoMath.HaversineKm(pickup.Latitude, pickup.Longitude, dropoff.Latitude, dropoff.Longitude) * 1.25;

    var soloFarePkr = Math.Max(100m, Math.Round(50m + (decimal)effectiveKm * 18m, 0));
    var sharedFarePkr = Math.Max(80m, Math.Round(soloFarePkr * 0.65m, 0));

    var tolerance =
        request.TimeToleranceMinutes > 0
            ? request.TimeToleranceMinutes
            : _opt.TimeToleranceMinutes;

    var isMode2RealtimeOnly = tolerance >= 120;

    var candidates = await _db.Routes
        .AsNoTracking()
        .Include(r => r.User)
        .Include(r => r.RideSchedules)
        .Where(r =>
            r.IsActive &&
            r.IsDriverRoute &&
            r.AvailableSeats > 0 &&
            r.UserId != request.UserId &&
            r.User.IsActive &&
            !r.User.IsDeleted)
        .ToListAsync(ct);

    var driverIds = candidates
        .Select(c => c.UserId)
        .Distinct()
        .ToList();

    var vehicles = await _db.Vehicles
        .AsNoTracking()
        .Where(v =>
            driverIds.Contains(v.DriverId) &&
            v.IsActive)
        .ToListAsync(ct);

    var profiles = await _db.DriverProfiles
        .AsNoTracking()
        .Where(p =>
            driverIds.Contains(p.UserId))
        .ToListAsync(ct);

    var liveLocations = await _db.UserLocations
        .AsNoTracking()
        .Where(l =>
            driverIds.Contains(l.UserId) &&
            l.IsCurrent)
        .ToListAsync(ct);

    var liveByDriver = liveLocations
        .GroupBy(l => l.UserId)
        .ToDictionary(
            g => g.Key,
            g => g.OrderByDescending(x => x.RecordedAt).First());

    var liveGpsMaxAgeMinutes =
        _opt.LiveGpsMaxAgeMinutes > 0 ? _opt.LiveGpsMaxAgeMinutes : LiveGpsMaxAgeMinutes;
    var gpsCutoff = DateTime.UtcNow.AddMinutes(-liveGpsMaxAgeMinutes);
    var liveDriverIds = liveByDriver
        .Where(kv => kv.Value.RecordedAt >= gpsCutoff)
        .Select(kv => kv.Key)
        .ToHashSet();

    candidates = candidates
        .Where(c => liveDriverIds.Contains(c.UserId))
        .ToList();

    if (candidates.Count == 0)
    {
      return Array.Empty<CorridorMatchDto>();
    }

    driverIds = candidates
        .Select(c => c.UserId)
        .Distinct()
        .ToList();

    var shareDestKm = _opt.ShareDestRadiusKm > 0 ? _opt.ShareDestRadiusKm : 1.0;
    var sharePickupKm = _opt.SharePickupCorridorKm > 0 ? _opt.SharePickupCorridorKm : 3.0;

    var lockStatuses = new[]
    {
      RideStatus.Confirmed,
      RideStatus.DriverArriving,
      RideStatus.DriverArrived,
      RideStatus.InProgress
    };

    var lockedTrips = await _db.Rides
        .AsNoTracking()
        .Include(r => r.Participants)
        .Where(r => r.IsRouteLocked && lockStatuses.Contains(r.Status))
        .ToListAsync(ct);

    var lockedByDriver = new Dictionary<Guid, Ride>();
    foreach (var trip in lockedTrips)
    {
      var driverPart = trip.Participants
          .FirstOrDefault(p => !p.IsDeleted && p.Role == ParticipantRole.Driver);
      if (driverPart == null) continue;
      lockedByDriver[driverPart.UserId] = trip;
    }

    var existingMatches = await _db.RideMatches
        .AsNoTracking()
        .Where(m =>
            m.RideRequestId == request.Id &&
            !m.IsDeleted)
        .ToListAsync(ct);

    var acceptedMatches = await _db.RideMatches
        .AsNoTracking()
        .Where(m =>
            driverIds.Contains(m.MatchedUserId) &&
            !m.IsDeleted)
        .ToListAsync(ct);

    var matchRequestIds = acceptedMatches
        .Select(m => (Guid?)m.RideRequestId)
        .Where(id => id.HasValue && id.Value != Guid.Empty)
        .Select(id => id!.Value)
        .Distinct()
        .ToList();

    var seatsNeededByRequest = (await _db.RideRequests
        .AsNoTracking()
        .Where(r => matchRequestIds.Contains(r.Id) && !r.IsDeleted)
        .Select(r => new { r.Id, r.SeatsNeeded })
        .ToListAsync(ct))
        .ToDictionary(r => r.Id, r => r.SeatsNeeded);

    var terminalRideStatusNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
      "Completed", "Cancelled", "Canceled"
    };

    Dictionary<Guid, string> rideStatusByRequest = new();
    if (matchRequestIds.Count > 0)
    {
      try
      {
        var idSet = matchRequestIds.ToHashSet();
        var allRides = await _db.Rides.AsNoTracking().ToListAsync(ct);
        foreach (var ride in allRides)
        {
          var reqId = ride.RideRequestId.GetValueOrDefault();
          if (reqId == Guid.Empty || !idSet.Contains(reqId))
            continue;

          if (!rideStatusByRequest.ContainsKey(reqId))
            rideStatusByRequest[reqId] = ride.Status.ToString();
        }
      }
      catch { }
    }

    var reservedSeatsByRoute = new Dictionary<Guid, int>();
    foreach (var m in acceptedMatches)
    {
      var statusName = m.Status.ToString();
      if (!statusName.Equals("Accepted", StringComparison.OrdinalIgnoreCase))
        continue;

      if (m.RideRequestId == Guid.Empty) continue;
      if (rideStatusByRequest.TryGetValue(m.RideRequestId, out var rs) && terminalRideStatusNames.Contains(rs))
        continue;

      if (!m.MatchedRouteId.HasValue || m.MatchedRouteId.Value == Guid.Empty) continue;
      var routeId = m.MatchedRouteId.Value;

      var need = seatsNeededByRequest.TryGetValue(m.RideRequestId, out var sn) ? Math.Max(1, sn) : 1;
      reservedSeatsByRoute[routeId] = reservedSeatsByRoute.GetValueOrDefault(routeId) + need;
    }

    var alreadyMatchedDrivers = existingMatches
        .Where(m => m.Status != MatchStatus.Rejected && m.Status != MatchStatus.Expired)
        .Select(m => m.MatchedUserId)
        .ToHashSet();

    var bestCandidateByDriver = new Dictionary<Guid, MatchingCandidate>();
    var travelDay = request.TravelDate.DayOfWeek;

    foreach (var driverRoute in candidates)
    {
      try
      {
        if (alreadyMatchedDrivers.Contains(driverRoute.UserId))
          continue;

        var activeSchedules = driverRoute.RideSchedules
            .Where(s => s.IsActive && !s.IsDeleted)
            .ToList();

        var scheduleOk = true;
        if (activeSchedules.Count > 0)
        {
          scheduleOk = activeSchedules.Any(s => MatchesSchedule(s, request.TravelDate, travelDay));
        }

        var profile = profiles.FirstOrDefault(p => p.UserId == driverRoute.UserId);
        if (profile != null && !profile.IsAvailable)
          continue;

        var driverPref = GenderPreference.Any;
        try
        {
          var property = profile?.GetType().GetProperty("WomenOnlyPreference")
              ?? profile?.GetType().GetProperty("GenderPreference");
          if (property != null)
          {
            var value = property.GetValue(profile);
            if (value is bool boolValue && boolValue)
              driverPref = GenderPreference.FemaleOnly;
            else if (value is GenderPreference genderPreference)
              driverPref = genderPreference;
          }
        }
        catch { }

        if (!GenderMatchingRules.IsEligible(
                driverRoute.User.Gender,
                driverPref,
                passengerUser.Gender,
                request.GenderPreference))
        {
          continue;
        }

        if (_opt.RequireVerifiedForWomenOnly &&
            (GenderMatchingRules.IsWomenOnly(driverPref) || GenderMatchingRules.IsWomenOnly(request.GenderPreference)) &&
            !driverRoute.User.IsVerified)
        {
          continue;
        }

        var vehicle = vehicles
            .Where(v => v.DriverId == driverRoute.UserId)
            .OrderByDescending(v => v.SeatingCapacity)
            .FirstOrDefault();

        var routeCapacity = driverRoute.AvailableSeats;
        if (vehicle != null && vehicle.SeatingCapacity > 0)
          routeCapacity = Math.Min(routeCapacity, vehicle.SeatingCapacity);

        var reservedOnRoute = reservedSeatsByRoute.GetValueOrDefault(driverRoute.Id);
        var available = Math.Max(0, routeCapacity - reservedOnRoute);
        if (available < request.SeatsNeeded)
          continue;

        Guid? lockedActiveRideId = null;
        var isSharedTripOffer = false;

        if (lockedByDriver.TryGetValue(driverRoute.UserId, out var lockedTrip))
        {
          if (_opt.RequireSharingEnabledForJoin && profile != null && !profile.IsSharingEnabled)
            continue;

          if (!lockedTrip.LockedDestLatitude.HasValue || !lockedTrip.LockedDestLongitude.HasValue)
            continue;

          var lockRouteId = lockedTrip.LockedRouteId ?? lockedTrip.RouteId;
          var lockRoute = candidates.FirstOrDefault(c => c.Id == lockRouteId)
              ?? await _db.Routes.AsNoTracking().FirstOrDefaultAsync(r => r.Id == lockRouteId, ct);

          double pickupToLockPath = double.MaxValue;
          double dropoffToLockPath = double.MaxValue;

          if (lockRoute != null)
          {
            var lockPath = RoutePolylineCodec.Deserialize(lockRoute.RoutePolylineJson);
            if (lockPath != null && lockPath.Count >= 2)
            {
              pickupToLockPath = GeoMath.DistancePointToPolylineKm(pickup, lockPath);
              dropoffToLockPath = GeoMath.DistancePointToPolylineKm(dropoff, lockPath);
            }
            else
            {
              pickupToLockPath = Math.Min(
                  GeoMath.HaversineKm(pickup.Latitude, pickup.Longitude, (double)lockRoute.SourceLatitude, (double)lockRoute.SourceLongitude),
                  GeoMath.HaversineKm(pickup.Latitude, pickup.Longitude, (double)lockedTrip.LockedDestLatitude.Value, (double)lockedTrip.LockedDestLongitude.Value));
              dropoffToLockPath = GeoMath.HaversineKm(
                  dropoff.Latitude, dropoff.Longitude,
                  (double)lockedTrip.LockedDestLatitude.Value, (double)lockedTrip.LockedDestLongitude.Value);
            }
          }

          var destToLocked = GeoMath.HaversineKm(
              dropoff.Latitude, dropoff.Longitude,
              (double)lockedTrip.LockedDestLatitude.Value, (double)lockedTrip.LockedDestLongitude.Value);

          var dropoffOnLockedCorridor =
              destToLocked <= shareDestKm ||
              dropoffToLockPath <= _opt.RouteCorridorRadiusKm;

          if (!dropoffOnLockedCorridor || pickupToLockPath > sharePickupKm)
            continue;

          lockedActiveRideId = lockedTrip.Id;
          isSharedTripOffer = true;
        }

        var timeDiff = Math.Abs((driverRoute.PreferredDepartureTime.ToTimeSpan() - request.PreferredDepartureTime.ToTimeSpan()).TotalMinutes);
        if (timeDiff > 12 * 60)
          timeDiff = 24 * 60 - timeDiff;

        var timeOk = true;
        if (!isSharedTripOffer && tolerance < 120 && timeDiff > tolerance)
          timeOk = false;

        var driverStart = new GeoPoint((double)driverRoute.SourceLatitude, (double)driverRoute.SourceLongitude);
        var driverEnd = new GeoPoint((double)driverRoute.DestinationLatitude, (double)driverRoute.DestinationLongitude);

        var sourceToPickupDistance = GeoMath.HaversineKm(driverStart.Latitude, driverStart.Longitude, pickup.Latitude, pickup.Longitude);
        var destinationToDropoffDistance = GeoMath.HaversineKm(driverEnd.Latitude, driverEnd.Longitude, dropoff.Latitude, dropoff.Longitude);

        double? liveGpsDist = null;
        double? driveMinutes = null;
        var liveFresh = false;
        var liveGpsMaxAge = _opt.LiveGpsMaxAgeMinutes > 0 ? _opt.LiveGpsMaxAgeMinutes : LiveGpsMaxAgeMinutes;
        var liveGpsRadiusKm = _opt.LiveGpsMatchRadiusKm > 0 ? _opt.LiveGpsMatchRadiusKm : LiveGpsMatchRadiusKm;
        var idleMaxMin = _opt.IdleMaxDriveMinutes > 0 ? _opt.IdleMaxDriveMinutes : 10;
        var idleMinMin = _opt.IdleMinDriveMinutes;
        var coarseKm = _opt.IdleCoarseMaxKm > 0 ? _opt.IdleCoarseMaxKm : 15.0;

        if (liveByDriver.TryGetValue(driverRoute.UserId, out var liveLoc))
        {
          var ageMin = (DateTime.UtcNow - liveLoc.RecordedAt).TotalMinutes;
          if (ageMin <= liveGpsMaxAge)
          {
            liveFresh = true;
            liveGpsDist = GeoMath.HaversineKm((double)liveLoc.Latitude, (double)liveLoc.Longitude, pickup.Latitude, pickup.Longitude);
          }
        }

        var liveGpsMatch = false;
        if (liveFresh && liveGpsDist.HasValue && liveGpsDist.Value <= coarseKm)
        {
          try
          {
            var live = liveByDriver[driverRoute.UserId];
            var liveGeometry = await _routing.GetRouteAsync((double)live.Latitude, (double)live.Longitude, pickup.Latitude, pickup.Longitude, ct);
            driveMinutes = liveGeometry.DurationMinutes;
            liveGpsMatch = driveMinutes.Value >= idleMinMin && driveMinutes.Value <= idleMaxMin;
          }
          catch
          {
            liveGpsMatch = liveGpsDist.Value <= liveGpsRadiusKm;
          }
        }

        var nearbyRouteMatch = liveGpsMatch;

        IReadOnlyList<GeoPoint> pathPoints = RoutePolylineCodec.Deserialize(driverRoute.RoutePolylineJson);
        if (pathPoints.Count < 2)
        {
          var geometry = await _routing.GetRouteAsync(
              (double)driverRoute.SourceLatitude, (double)driverRoute.SourceLongitude,
              (double)driverRoute.DestinationLatitude, (double)driverRoute.DestinationLongitude, ct);
          pathPoints = geometry.Points;
        }

        double pickupDist = double.MaxValue;
        double dropoffDist = double.MaxValue;
        double pickupProgress = 0;
        double dropoffProgress = 0;
        double progressGap = 0;
        double directionCosine = 0;
        double detourKm = 0;
        double detourPercent = 0;
        bool corridorRouteMatch = false;

        if (pathPoints.Count >= 2)
        {
          pickupDist = GeoMath.DistancePointToPolylineKm(pickup, pathPoints);
          dropoffDist = GeoMath.DistancePointToPolylineKm(dropoff, pathPoints);

          var dropoffNearDriverEnd =
              GeoMath.HaversineKm(dropoff.Latitude, dropoff.Longitude, driverEnd.Latitude, driverEnd.Longitude) <= _opt.MaxDestinationDistanceKm;

          var pickupInsideCorridor = pickupDist <= _opt.RouteCorridorRadiusKm;
          var dropoffInsideCorridor = dropoffDist <= _opt.RouteCorridorRadiusKm;

          if (pickupInsideCorridor && (dropoffInsideCorridor || dropoffNearDriverEnd))
          {
            pickupProgress = GeoMath.ProgressAlongRoute(pickup, pathPoints);
            dropoffProgress = GeoMath.ProgressAlongRoute(dropoff, pathPoints);
            progressGap = dropoffProgress - pickupProgress;

            if (progressGap > 0.01)
            {
              directionCosine = GeoMath.DirectionCosine(driverStart, driverEnd, pickup, dropoff);
              if (directionCosine >= -0.25)
              {
                detourKm = GeoMath.EstimateCorridorDetourKm(
                    driverStart, driverEnd, pickup, dropoff, pathPoints, pickupProgress, dropoffProgress);

                var baseKm = Math.Max(0.1, pathPoints.Zip(pathPoints.Skip(1), (a, b) =>
                    GeoMath.HaversineKm(a.Latitude, a.Longitude, b.Latitude, b.Longitude)).Sum());

                detourPercent = 100.0 * detourKm / baseKm;
                if (detourKm <= _opt.MaxDetourKm && detourPercent <= _opt.MaxDetourPercentage)
                {
                  corridorRouteMatch = true;
                }
              }
            }
          }
        }

        string matchingMode;
        if (corridorRouteMatch && (isMode2RealtimeOnly || isSharedTripOffer || (scheduleOk && timeOk)))
          matchingMode = "CORRIDOR";
        else if (nearbyRouteMatch)
          matchingMode = "NEARBY/LIVE_GPS";
        else
          continue;

        var destinationDistance = GeoMath.HaversineKm(
            dropoff.Latitude, dropoff.Longitude,
            (double)driverRoute.DestinationLatitude, (double)driverRoute.DestinationLongitude);

        var womenOnly = GenderMatchingRules.IsWomenOnly(driverPref) || GenderMatchingRules.IsWomenOnly(request.GenderPreference);

        var reasons = new List<string>();
        var activeFare = isSharedTripOffer ? sharedFarePkr : soloFarePkr;
        reasons.Add(isSharedTripOffer
            ? $"Fare: Rs. {sharedFarePkr:N0} (Shared 35% OFF vs Rs. {soloFarePkr:N0} Solo)"
            : $"Est. Fare: Rs. {soloFarePkr:N0} (Drops to Rs. {sharedFarePkr:N0} if shared)");

        if (corridorRouteMatch)
        {
          reasons.Add($"MODE 1 - CORRIDOR/SAME ROUTE MATCH");
          reasons.Add($"Pickup within {_opt.RouteCorridorRadiusKm} km of driver route ({pickupDist:F1} km)");
          reasons.Add($"Drop-off within corridor ({dropoffDist:F1} km)");
        }
        else
        {
          reasons.Add("MODE 2 - REALTIME / NEARBY (drive-time)");
          if (liveGpsMatch && driveMinutes.HasValue)
            reasons.Add($"Driver live GPS → your pickup ~{driveMinutes.Value:F0} min drive");
        }

        if (isSharedTripOffer)
          reasons.Add("Shared Ride Offer (Driver currently on active locked route)");

        reasons.Add($"Seats available ({available} ≥ {request.SeatsNeeded})");
        if (womenOnly) reasons.Add("Women-only preference satisfied");
        if (driverRoute.User.IsVerified) reasons.Add("Verified driver");

        double score;
        if (corridorRouteMatch)
        {
          var destinationDistanceForScore = Math.Min(
              destinationDistance / Math.Max(0.01, _opt.MaxDestinationDistanceKm),
              dropoffDist / Math.Max(0.01, _opt.RouteCorridorRadiusKm));

          score =
              _opt.WeightCorridorProximity * (1.0 - pickupDist / Math.Max(0.01, _opt.RouteCorridorRadiusKm))
              + _opt.WeightDestination * (1.0 - Math.Clamp(destinationDistanceForScore, 0, 1))
              + _opt.WeightTime * (1.0 - Math.Clamp(timeDiff / Math.Max(1, tolerance), 0, 1))
              + (driverRoute.User.IsVerified ? _opt.WeightVerification : 0)
              + _opt.WeightCapacity * Math.Min(1.0, available / (double)Math.Max(1, request.SeatsNeeded))
              + _opt.WeightPreference;
        }
        else
        {
          var sourceScore = 1.0 - Math.Clamp(sourceToPickupDistance / NearbySourceDistanceKm, 0, 1);
          var destinationScore = 1.0 - Math.Clamp(destinationToDropoffDistance / 30.0, 0, 1);
          var timeScore = 1.0 - Math.Clamp(timeDiff / Math.Max(1, tolerance), 0, 1);
          var capacityScore = Math.Min(1.0, available / (double)Math.Max(1, request.SeatsNeeded));
          var verificationScore = driverRoute.User.IsVerified ? 1.0 : 0.0;

          score = 0.45 * sourceScore + 0.15 * destinationScore + 0.20 * timeScore + 0.10 * capacityScore + 0.05 * verificationScore + 0.05;
        }

        score = Math.Max(0, Math.Min(1.0, score));

        var candidate = new MatchingCandidate
        {
          DriverRoute = driverRoute,
          Vehicle = vehicle,
          MatchingMode = matchingMode,
          IsCorridorMatch = corridorRouteMatch,
          LockedActiveRideId = lockedActiveRideId,
          IsSharedTripOffer = isSharedTripOffer,
          EstimatedFare = activeFare,
          Score = score,
          SourceToPickupDistance = sourceToPickupDistance,
          DestinationToDropoffDistance = destinationToDropoffDistance,
          DestinationDistance = destinationDistance,
          PickupDistanceFromRoute = pickupDist,
          DropoffDistanceFromRoute = dropoffDist,
          PickupProgress = pickupProgress,
          DropoffProgress = dropoffProgress,
          DetourKm = detourKm,
          DetourPercent = detourPercent,
          DirectionCosine = directionCosine,
          TimeDifferenceMinutes = timeDiff,
          AvailableSeats = available,
          WomenOnly = womenOnly,
          IsVerified = driverRoute.User.IsVerified,
          Reasons = reasons
        };

        if (!bestCandidateByDriver.TryGetValue(driverRoute.UserId, out var existingBest)
            || IsBetterCandidate(candidate, existingBest))
        {
          bestCandidateByDriver[driverRoute.UserId] = candidate;
        }
      }
      catch (Exception ex)
      {
        _log.LogError(ex, "MATCH DRIVER ERROR: Driver={DriverId}, Route={RouteId}", driverRoute.UserId, driverRoute.Id);
      }
    }

    var results = new List<CorridorMatchDto>();

    foreach (var candidate in bestCandidateByDriver.Values)
    {
      var driverRoute = candidate.DriverRoute;

      var match = new RideMatch
      {
        Id = Guid.NewGuid(),
        RideRequestId = request.Id,
        MatchedUserId = driverRoute.UserId,
        MatchScore = (decimal)Math.Round(candidate.Score, 2),
        CreatedAt = DateTime.UtcNow,
        ScoreBreakdown = string.Join(" | ", candidate.Reasons)
      };

      match.MatchedRouteId = driverRoute.Id;
      if (candidate.Vehicle != null)
        match.VehicleId = candidate.Vehicle.Id;

      SetMatchPending(match);
      _db.RideMatches.Add(match);

      results.Add(new CorridorMatchDto
      {
        MatchId = match.Id,
        RideRequestId = request.Id,
        MatchedUserId = driverRoute.UserId,
        DriverName = $"{driverRoute.User.FirstName} {driverRoute.User.LastName}".Trim(),
        SourcePlaceName = driverRoute.SourceAddress,
        DestinationPlaceName = driverRoute.DestinationAddress,
        DistanceFromRouteKm = Math.Round(
            candidate.IsCorridorMatch ? candidate.PickupDistanceFromRoute : candidate.SourceToPickupDistance, 2),
        DestinationDistanceKm = Math.Round(
            candidate.IsCorridorMatch ? candidate.DestinationDistance : candidate.DestinationToDropoffDistance, 2),
        DepartureDifferenceMinutes = (int)Math.Round(candidate.TimeDifferenceMinutes),
        AvailableSeats = candidate.AvailableSeats,
        RequestedSeats = request.SeatsNeeded,
        MatchScore = match.MatchScore,
        WomenOnly = candidate.WomenOnly,
        IsVerified = candidate.IsVerified,
        MatchReasons = candidate.Reasons,
        VehicleInfo = candidate.Vehicle != null
            ? $"{candidate.Vehicle.Make} {candidate.Vehicle.Model} ({candidate.Vehicle.Color})"
            : null,
        Status = "Pending",
        LockedActiveRideId = candidate.LockedActiveRideId,
        IsSharedTripOffer = candidate.IsSharedTripOffer
      });
    }

    await _db.SaveChangesAsync(ct);

    return results.OrderByDescending(r => r.MatchScore).ToList();
  }

  public Task<IReadOnlyList<CorridorMatchDto>> FindMatchingPassengersAsync(
      Guid driverUserId,
      Guid driverRouteId,
      DateOnly travelDate,
      TimeOnly departureTime,
      int availableSeats,
      CancellationToken ct = default)
  {
    return Task.FromResult<IReadOnlyList<CorridorMatchDto>>(Array.Empty<CorridorMatchDto>());
  }

  private static bool IsBetterCandidate(MatchingCandidate newCandidate, MatchingCandidate existingCandidate)
  {
    if (newCandidate.IsCorridorMatch && !existingCandidate.IsCorridorMatch) return true;
    if (!newCandidate.IsCorridorMatch && existingCandidate.IsCorridorMatch) return false;
    if (newCandidate.Score > existingCandidate.Score) return true;
    if (newCandidate.Score < existingCandidate.Score) return false;
    return newCandidate.SourceToPickupDistance < existingCandidate.SourceToPickupDistance;
  }

  private static void SetMatchPending(RideMatch match)
  {
    var property = typeof(RideMatch).GetProperty("Status");
    if (property == null) return;
    var type = property.PropertyType;
    if (!type.IsEnum) return;
    foreach (var name in new[] { "Pending", "Open", "Active" })
    {
      if (Enum.TryParse(type, name, true, out var value))
      {
        property.SetValue(match, value);
        return;
      }
    }
    property.SetValue(match, Enum.GetValues(type).GetValue(0));
  }

  private static bool MatchesSchedule(RideSchedule schedule, DateOnly travelDate, DayOfWeek day)
  {
    if (!schedule.IsActive || schedule.IsDeleted) return false;
    if (!MatchesDay(schedule, day)) return false;
    if (schedule.EffectiveFrom.HasValue && travelDate < schedule.EffectiveFrom.Value) return false;
    if (schedule.EffectiveTo.HasValue && travelDate > schedule.EffectiveTo.Value) return false;
    return true;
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

  private sealed class MatchingCandidate
  {
    public Route DriverRoute { get; set; } = null!;
    public Vehicle? Vehicle { get; set; }
    public string MatchingMode { get; set; } = string.Empty;
    public bool IsCorridorMatch { get; set; }
    public Guid? LockedActiveRideId { get; set; }
    public bool IsSharedTripOffer { get; set; }
    public decimal EstimatedFare { get; set; }
    public double Score { get; set; }
    public double SourceToPickupDistance { get; set; }
    public double DestinationToDropoffDistance { get; set; }
    public double DestinationDistance { get; set; }
    public double PickupDistanceFromRoute { get; set; }
    public double DropoffDistanceFromRoute { get; set; }
    public double PickupProgress { get; set; }
    public double DropoffProgress { get; set; }
    public double DetourKm { get; set; }
    public double DetourPercent { get; set; }
    public double DirectionCosine { get; set; }
    public double TimeDifferenceMinutes { get; set; }
    public int AvailableSeats { get; set; }
    public bool WomenOnly { get; set; }
    public bool IsVerified { get; set; }
    public List<string> Reasons { get; set; } = new();
  }
}
