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

  // =============================================================
  // MODE 2 — NEARBY / RANDOM ROUTE SETTINGS
  // =============================================================

  // Mode 2 fallback: saved driver route source → passenger pickup
  private const double NearbySourceDistanceKm = 12.0;

  // Mode 2 primary (realtime): driver LIVE GPS → passenger source
  private const double LiveGpsMatchRadiusKm = 6.0;

  // How fresh driver GPS must be (minutes)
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

  // =============================================================
  // MAIN MATCHING
  // =============================================================

  public async Task<IReadOnlyList<CorridorMatchDto>> FindMatchesAsync(
      RideRequest request,
      CancellationToken ct = default)
  {
    // =========================================================
    // LOAD REQUEST ROUTE + USER
    // =========================================================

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

    // =========================================================
    // PASSENGER ROUTE ROAD DISTANCE
    //
    // Prefer the distance already calculated and stored when
    // the passenger route was created. If it is not available,
    // calculate the road route once using the routing service.
    // This is NOT Haversine/straight-line distance.
    // =========================================================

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

    _log.LogInformation(
        "PASSENGER ROUTE DISTANCE CHECK: Request={RequestId}, Route={RouteId}, " +
        "PassengerRoute={PassengerSource} -> {PassengerDestination}, " +
        "RoadDistance={PassengerRouteDistance}",
        request.Id,
        passengerRoute.Id,
        passengerRoute.SourceAddress,
        passengerRoute.DestinationAddress,
        passengerRouteDistanceKm.HasValue
            ? $"{passengerRouteDistanceKm.Value:F2} km"
            : "N/A");

    var tolerance =
        request.TimeToleranceMinutes > 0
            ? request.TimeToleranceMinutes
            : _opt.TimeToleranceMinutes;

    // =========================================================
    // MODE SELECTION (product rule)
    // =========================================================
    // BOTH entry points (Routes/Find Ride AND Maps) support dual matching:
    //   Mode 1 CORRIDOR — route geometry (+ schedule day when schedules exist)
    //   Mode 2 LIVE GPS — driver UserLocation near passenger pickup
    // timeTolerance >= 120 (map): schedule optional for corridor
    // timeTolerance < 120 (daily): corridor prefers scheduleOk; live GPS still allowed
    // Gender / women-only + seats always enforced
    // =========================================================
    var isMode2RealtimeOnly = tolerance >= 120;

    _log.LogInformation(
        "MATCHING MODE: {Mode} (tolerance={Tolerance} min)",
        "GPS_ON_DRIVERS_ONLY + CORRIDOR_OR_LIVE_GPS",
        tolerance);

    _log.LogInformation(
        "MATCHING: Request={RequestId}, User={UserId}, " +
        "Pickup={PickupLat},{PickupLon}, " +
        "Dropoff={DropoffLat},{DropoffLon}",
        request.Id,
        request.UserId,
        pickup.Latitude,
        pickup.Longitude,
        dropoff.Latitude,
        dropoff.Longitude);

    // =========================================================
    // GET ACTIVE DRIVER ROUTES
    // =========================================================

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

    _log.LogInformation(
        "MATCHING: {CandidateCount} active driver routes found.",
        candidates.Count);

    // =========================================================
    // GET DRIVER IDS
    // =========================================================

    var driverIds = candidates
        .Select(c => c.UserId)
        .Distinct()
        .ToList();

    // =========================================================
    // GET VEHICLES
    // =========================================================

    var vehicles = await _db.Vehicles
        .AsNoTracking()
        .Where(v =>
            driverIds.Contains(v.DriverId) &&
            v.IsActive)
        .ToListAsync(ct);

    // =========================================================
    // GET DRIVER PROFILES
    // =========================================================

    var profiles = await _db.DriverProfiles
        .AsNoTracking()
        .Where(p =>
            driverIds.Contains(p.UserId))
        .ToListAsync(ct);

    // Live GPS — only drivers who currently shared location are matchable.
    // Random/map rides and daily rides: unavailable drivers (GPS off) are skipped entirely
    // so we do not score their other saved routes.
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

    var routesBeforeGpsFilter = candidates.Count;
    candidates = candidates
        .Where(c => liveDriverIds.Contains(c.UserId))
        .ToList();

    _log.LogInformation(
        "MATCHING GPS FILTER: liveDrivers={LiveDrivers}, routesBefore={Before}, routesAfter={After} " +
        "(only drivers with GPS on / Share to server within {MaxAge} min)",
        liveDriverIds.Count,
        routesBeforeGpsFilter,
        candidates.Count,
        liveGpsMaxAgeMinutes);

    if (candidates.Count == 0)
    {
      _log.LogInformation(
          "MATCHING COMPLETED: Request={RequestId}, DriverCandidates=0, FinalMatchesSaved=0 " +
          "(no driver has live GPS on)",
          request.Id);
      return Array.Empty<CorridorMatchDto>();
    }

    // Refresh driver id list after GPS filter (vehicles/profiles already loaded for broader set — OK)
    driverIds = candidates
            .Select(c => c.UserId)
            .Distinct()
            .ToList();

    // =========================================================
    // SHARING PHASE S2 — active locked trips by driver
    // =========================================================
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

    _log.LogInformation(
        "SHARE LOCK MAP: lockedDrivers={Count}, shareDestKm={Dest}, sharePickupKm={Pick}",
        lockedByDriver.Count,
        shareDestKm,
        sharePickupKm);

    // =========================================================
    // EXISTING MATCHES FOR THIS REQUEST

    // =========================================================

    var existingMatches = await _db.RideMatches
        .AsNoTracking()
        .Where(m =>
            m.RideRequestId == request.Id &&
            !m.IsDeleted)
        .ToListAsync(ct);

    // =========================================================
    // EXISTING MATCHES (for seat reservation + already-matched)
    // Seats only held by Accepted matches whose ride is still
    // active (not Completed/Cancelled), or Accepted with no ride yet.
    // =========================================================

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

    // Terminal rides free seats. Active/progress keep seats reserved.
    var terminalRideStatusNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
      "Completed", "Cancelled", "Canceled"
    };

    // Ride.RideRequestId link (if schema differs, dictionary stays empty → Accepted still reserves)
    Dictionary<Guid, string> rideStatusByRequest = new();
    if (matchRequestIds.Count > 0)
    {
      try
      {
        // Filter in memory — avoids Guid? / Guid Contains translation errors
        var idSet = matchRequestIds.ToHashSet();
        var allRides = await _db.Rides.AsNoTracking().ToListAsync(ct);
        foreach (var ride in allRides)
        {
          Guid reqId;
          try
          {
            var prop = ride.GetType().GetProperty("RideRequestId");
            var val = prop?.GetValue(ride);
            if (val is Guid g) reqId = g;
            else if (val != null) reqId = (Guid)val;
            else continue;
          }
          catch
          {
            continue;
          }

          if (reqId == Guid.Empty || !idSet.Contains(reqId))
            continue;

          if (!rideStatusByRequest.ContainsKey(reqId))
            rideStatusByRequest[reqId] = ride.Status.ToString();
        }
      }
      catch (Exception ex)
      {
        _log.LogWarning(ex, "SEAT: could not load Rides for reservation; using Accepted-only fallback");
      }
    }

    // Per MatchedRouteId → reserved seat count (SUM SeatsNeeded, not just match count)
    var reservedSeatsByRoute = new Dictionary<Guid, int>();
    foreach (var m in acceptedMatches)
    {
      var statusName = m.Status.ToString();
      if (statusName.Equals("Rejected", StringComparison.OrdinalIgnoreCase) ||
          statusName.Equals("Expired", StringComparison.OrdinalIgnoreCase) ||
          statusName.Equals("Pending", StringComparison.OrdinalIgnoreCase))
      {
        continue;
      }

      if (!statusName.Equals("Accepted", StringComparison.OrdinalIgnoreCase))
        continue;

      // RideRequestId: Guid or Guid?
      Guid? requestNullable = m.RideRequestId;
      if (!requestNullable.HasValue || requestNullable.Value == Guid.Empty)
        continue;
      var requestKey = requestNullable.Value;

      if (rideStatusByRequest.TryGetValue(requestKey, out var rs) &&
          terminalRideStatusNames.Contains(rs))
      {
        continue;
      }

      // MatchedRouteId: Guid or Guid?
      Guid? matchedRouteNullable = m.MatchedRouteId;
      if (!matchedRouteNullable.HasValue || matchedRouteNullable.Value == Guid.Empty)
        continue;
      var routeId = matchedRouteNullable.Value;

      var need = seatsNeededByRequest.TryGetValue(requestKey, out var sn)
          ? Math.Max(1, sn)
          : 1;

      if (reservedSeatsByRoute.TryGetValue(routeId, out var already))
        reservedSeatsByRoute[routeId] = already + need;
      else
        reservedSeatsByRoute[routeId] = need;
    }

    _log.LogInformation(
        "SEAT RESERVATION MAP: routesWithReservation={Count}, totalReserved={Total}",
        reservedSeatsByRoute.Count,
        reservedSeatsByRoute.Values.Sum());

    // =========================================================
    // ALREADY MATCHED DRIVERS
    //
    // If this driver already has an active match for this
    // passenger request, don't create another match.
    // =========================================================

    var alreadyMatchedDrivers =
        existingMatches
            .Where(m =>
                m.Status != MatchStatus.Rejected &&
                m.Status != MatchStatus.Expired)
            .Select(m => m.MatchedUserId)
            .ToHashSet();

    // =========================================================
    // IMPORTANT:
    //
    // One driver can have multiple saved recurring routes.
    //
    // Example:
    //
    // Driver
    //   Route A
    //   Route B
    //   Route C
    //
    // We evaluate ALL routes but save only the BEST route
    // for that driver.
    //
    // Priority:
    //
    // 1. CORRIDOR / SAME ROUTE
    // 2. NEARBY / RANDOM
    //
    // Inside the same mode:
    //
    // Higher score wins.
    // =========================================================

    var bestCandidateByDriver =
        new Dictionary<Guid, MatchingCandidate>();

    // =========================================================
    // TRAVEL DAY
    // =========================================================

    var travelDay =
        request.TravelDate.DayOfWeek;

    // =========================================================
    // EVALUATE EACH DRIVER ROUTE
    // =========================================================

    foreach (var driverRoute in candidates)
    {
      try
      {
        // =================================================
        // ALREADY MATCHED DRIVER
        // =================================================

        if (alreadyMatchedDrivers.Contains(
                driverRoute.UserId))
        {
          _log.LogDebug(
              "MATCH REJECTED: Driver={DriverId} " +
              "already has an active match for Request={RequestId}",
              driverRoute.UserId,
              request.Id);

          continue;
        }

        // =================================================
        // SCHEDULE / DAY / EFFECTIVE DATE
        // =================================================

        var activeSchedules =
            driverRoute.RideSchedules
                .Where(s =>
                    s.IsActive &&
                    !s.IsDeleted)
                .ToList();

        // Soft schedule flag:
        // - Mode 1 corridor still prefers matching day/time schedule
        // - Mode 2 live-GPS fallback can proceed even if day does not match
        var scheduleOk = true;
        if (activeSchedules.Count > 0)
        {
          scheduleOk = activeSchedules.Any(
              s => MatchesSchedule(s, request.TravelDate, travelDay));

          if (!scheduleOk)
          {
            _log.LogInformation(
                "SCHEDULE MISMATCH (corridor needs day; live-GPS may still match): " +
                "Driver={DriverId}, Route={RouteId}, TravelDate={TravelDate}, Day={Day}",
                driverRoute.UserId,
                driverRoute.Id,
                request.TravelDate,
                travelDay);
          }
        }
        else if (isMode2RealtimeOnly)
        {
          _log.LogInformation(
              "SCHEDULE SKIPPED (map/realtime request): Driver={DriverId}, Route={RouteId}",
              driverRoute.UserId,
              driverRoute.Id);
        }

        // =================================================
        // DRIVER AVAILABILITY
        // =================================================

        var profile =
            profiles.FirstOrDefault(
                p => p.UserId == driverRoute.UserId);

        if (profile != null &&
            !profile.IsAvailable)
        {
          _log.LogInformation(
              "MATCH REJECTED: Driver={DriverId} is unavailable.",
              driverRoute.UserId);

          continue;
        }

        // =================================================
        // GENDER PREFERENCE
        // =================================================

        var driverPref =
            GenderPreference.Any;

        try
        {
          var property =
              profile?.GetType()
                  .GetProperty("WomenOnlyPreference")
              ??
              profile?.GetType()
                  .GetProperty("GenderPreference");

          if (property != null)
          {
            var value =
                property.GetValue(profile);

            if (value is bool boolValue &&
                boolValue)
            {
              driverPref =
                  GenderPreference.FemaleOnly;
            }
            else if (
                value is GenderPreference genderPreference)
            {
              driverPref =
                  genderPreference;
            }
          }
        }
        catch
        {
          // Keep default Any preference.
        }

        if (!GenderMatchingRules.IsEligible(
                driverRoute.User.Gender,
                driverPref,
                passengerUser.Gender,
                request.GenderPreference))
        {
          _log.LogInformation(
              "MATCH REJECTED: Driver={DriverId}, " +
              "gender preference mismatch.",
              driverRoute.UserId);

          continue;
        }

        // =================================================
        // VERIFICATION
        // =================================================

        if (_opt.RequireVerifiedForWomenOnly &&
            (
                GenderMatchingRules.IsWomenOnly(driverPref) ||
                GenderMatchingRules.IsWomenOnly(
                    request.GenderPreference)
            ) &&
            !driverRoute.User.IsVerified)
        {
          _log.LogInformation(
              "MATCH REJECTED: Driver={DriverId} " +
              "does not satisfy verification requirement.",
              driverRoute.UserId);

          continue;
        }

        // =================================================
        // VEHICLE
        //
        // Vehicle is mainly used for display.
        // Route.AvailableSeats remains source of truth.
        // =================================================

        var vehicle =
            vehicles
                .Where(v =>
                    v.DriverId == driverRoute.UserId)
                .OrderByDescending(
                    v => v.SeatingCapacity)
                .FirstOrDefault();

        // =================================================
        // ROUTE-SPECIFIC SEAT CALCULATION (active rides only)
        // Capacity = route seats (capped by vehicle if present)
        // Reserved  = SUM(SeatsNeeded) for Accepted matches on
        //             this route whose ride is still in progress
        //             (or accepted, ride not created yet)
        // Completed / Cancelled / Rejected / Expired → free
        // =================================================

        var routeCapacity = driverRoute.AvailableSeats;
        if (vehicle != null && vehicle.SeatingCapacity > 0)
        {
          routeCapacity = Math.Min(routeCapacity, vehicle.SeatingCapacity);
        }

        var reservedOnRoute = 0;
        if (reservedSeatsByRoute.TryGetValue(driverRoute.Id, out var reservedTmp))
          reservedOnRoute = reservedTmp;

        var available =
            Math.Max(
                0,
                routeCapacity - reservedOnRoute);

        // =================================================
        // SEAT DEBUG
        // =================================================

        _log.LogInformation(
            "SEAT DEBUG: Driver={DriverId}, Route={RouteId}, " +
            "RouteCapacity={RouteCapacity}, Vehicle={VehicleId}, " +
            "VehicleCapacity={VehicleCapacity}, " +
            "ReservedOnRoute={Reserved}, " +
            "Available={Available}, Requested={Requested}",
            driverRoute.UserId,
            driverRoute.Id,
            routeCapacity,
            vehicle?.Id,
            vehicle?.SeatingCapacity,
            reservedOnRoute,
            available,
            request.SeatsNeeded);

        // =================================================
        // SEAT CHECK
        // =================================================

        if (available < request.SeatsNeeded)
        {
          _log.LogInformation(
              "MATCH REJECTED: Driver={DriverId}, Route={RouteId}, " +
              "available seats={Available}, requested={Requested}",
              driverRoute.UserId,
              driverRoute.Id,
              available,
              request.SeatsNeeded);

          continue;
        }

        // S4 — These flags are set only when this passenger passes
        // the active locked-trip sharing eligibility checks.
        Guid? lockedActiveRideId = null;
        var isSharedTripOffer = false;

        // =================================================
        // SHARING PHASE S2 — locked route join rules
        // If driver has an active locked trip, only allow
        // passengers whose dest is near locked dest AND
        // pickup is near the locked route corridor.
        // =================================================
        if (lockedByDriver.TryGetValue(driverRoute.UserId, out var lockedTrip))
        {
          if (_opt.RequireSharingEnabledForJoin &&
              profile != null &&
              !profile.IsSharingEnabled)
          {
            _log.LogInformation(
                "MATCH REJECTED (share): Driver={DriverId} sharing disabled while locked.",
                driverRoute.UserId);
            continue;
          }

          if (!lockedTrip.LockedDestLatitude.HasValue ||
              !lockedTrip.LockedDestLongitude.HasValue)
          {
            _log.LogInformation(
                "MATCH REJECTED (share): Driver={DriverId} lock missing dest coords.",
                driverRoute.UserId);
            continue;
          }

          var destToLocked = GeoMath.HaversineKm(
              dropoff.Latitude,
              dropoff.Longitude,
              (double)lockedTrip.LockedDestLatitude.Value,
              (double)lockedTrip.LockedDestLongitude.Value);

          if (destToLocked > shareDestKm)
          {
            _log.LogInformation(
                "MATCH REJECTED (share): Driver={DriverId}, passenger dest {DestKm:F2} km " +
                "from locked dest (max {Max} km).",
                driverRoute.UserId,
                destToLocked,
                shareDestKm);
            continue;
          }

          var lockRouteId = lockedTrip.LockedRouteId ?? lockedTrip.RouteId;
          var lockRoute = candidates.FirstOrDefault(c => c.Id == lockRouteId)
              ?? await _db.Routes.AsNoTracking()
                    .FirstOrDefaultAsync(r => r.Id == lockRouteId, ct);

          double pickupToLockPath = double.MaxValue;
          if (lockRoute != null)
          {
            var lockPath = RoutePolylineCodec.Deserialize(lockRoute.RoutePolylineJson);
            if (lockPath != null && lockPath.Count >= 2)
            {
              pickupToLockPath = GeoMath.DistancePointToPolylineKm(pickup, lockPath);
            }
            else
            {
              pickupToLockPath = Math.Min(
                  GeoMath.HaversineKm(
                      pickup.Latitude, pickup.Longitude,
                      (double)lockRoute.SourceLatitude, (double)lockRoute.SourceLongitude),
                  GeoMath.HaversineKm(
                      pickup.Latitude, pickup.Longitude,
                      (double)lockedTrip.LockedDestLatitude.Value,
                      (double)lockedTrip.LockedDestLongitude.Value));
            }
          }

          if (pickupToLockPath > sharePickupKm)
          {
            _log.LogInformation(
                "MATCH REJECTED (share): Driver={DriverId}, pickup {PickKm:F2} km " +
                "from locked corridor (max {Max} km).",
                driverRoute.UserId,
                pickupToLockPath,
                sharePickupKm);
            continue;
          }

          _log.LogInformation(
              "SHARE JOIN OK: Driver={DriverId}, DestToLocked={DestKm:F2} km, " +
              "PickupToPath={PickKm:F2} km",
              driverRoute.UserId,
              destToLocked,
              pickupToLockPath);

          // S4 — Carry the eligible active locked ride into the final match DTO.
          lockedActiveRideId = lockedTrip.Id;
          isSharedTripOffer = true;
        }

        // =================================================
        // TIME MATCHING

        // =================================================

        var timeDiff =
            Math.Abs(
                (
                    driverRoute.PreferredDepartureTime
                        .ToTimeSpan()
                    -
                    request.PreferredDepartureTime
                        .ToTimeSpan()
                ).TotalMinutes);

        // Handle midnight crossing.
        if (timeDiff > 12 * 60)
        {
          timeDiff =
              24 * 60 - timeDiff;
        }

        // Soft time flag for Mode 1 corridor; Mode 2 live-GPS ignores clock
        var timeOk = true;
        if (tolerance < 120 && timeDiff > tolerance)
        {
          timeOk = false;
          _log.LogInformation(
              "TIME MISMATCH (corridor needs time; live-GPS may still match): " +
              "Driver={DriverId}, timeDiff={TimeDifference} min, tolerance={Tolerance} min",
              driverRoute.UserId,
              timeDiff,
              tolerance);
        }
        else if (tolerance >= 120)
        {
          _log.LogInformation(
              "TIME CHECK SKIPPED (map/realtime tolerance): Driver={DriverId}, " +
              "timeDiff={TimeDifference} min",
              driverRoute.UserId,
              timeDiff);
        }

        // =================================================
        // DRIVER SOURCE / DESTINATION
        // =================================================

        var driverStart =
            new GeoPoint(
                (double)driverRoute.SourceLatitude,
                (double)driverRoute.SourceLongitude);

        var driverEnd =
            new GeoPoint(
                (double)driverRoute.DestinationLatitude,
                (double)driverRoute.DestinationLongitude);

        // =================================================
        // ROUTE DETAILS DEBUG
        //
        // This log is intentionally added so the exact
        // Driver Source -> Driver Destination pair can be
        // checked manually in Google Maps.
        //
        // It also logs the passenger Source -> Destination
        // pair and all coordinates.
        // =================================================

        _log.LogInformation(
            "ROUTE DETAILS: Driver={DriverId}, Route={RouteId}, " +
            "DriverSource={DriverSource}, DriverDestination={DriverDestination}, " +
            "DriverSourceCoords={DriverSourceLat:F6},{DriverSourceLon:F6}, " +
            "DriverDestinationCoords={DriverDestinationLat:F6},{DriverDestinationLon:F6}, " +
            "PassengerSource={PassengerSource}, PassengerDestination={PassengerDestination}, " +
            "PassengerSourceCoords={PassengerSourceLat:F6},{PassengerSourceLon:F6}, " +
            "PassengerDestinationCoords={PassengerDestinationLat:F6},{PassengerDestinationLon:F6}",
            driverRoute.UserId,
            driverRoute.Id,
            driverRoute.SourceAddress,
            driverRoute.DestinationAddress,
            driverStart.Latitude,
            driverStart.Longitude,
            driverEnd.Latitude,
            driverEnd.Longitude,
            passengerRoute.SourceAddress,
            passengerRoute.DestinationAddress,
            pickup.Latitude,
            pickup.Longitude,
            dropoff.Latitude,
            dropoff.Longitude);

        // =================================================
        // MODE 2 DIRECT DISTANCES
        // =================================================

        var sourceToPickupDistance =
            GeoMath.HaversineKm(
                driverStart.Latitude,
                driverStart.Longitude,
                pickup.Latitude,
                pickup.Longitude);

        var destinationToDropoffDistance =
            GeoMath.HaversineKm(
                driverEnd.Latitude,
                driverEnd.Longitude,
                dropoff.Latitude,
                dropoff.Longitude);

        // =================================================
        // MODE 2 — LIVE GPS + DRIVING TIME (Phase S1)
        // Idle nearby: driver live GPS → passenger pickup within
        // IdleMaxDriveMinutes (OSRM). Coarse Haversine pre-filter
        // then OSRM; if OSRM fails, fall back to LiveGpsMatchRadiusKm.
        // =================================================

        double? liveGpsDist = null;
        double? driveMinutes = null;
        var liveFresh = false;
        var liveGpsMaxAge =
            _opt.LiveGpsMaxAgeMinutes > 0
                ? _opt.LiveGpsMaxAgeMinutes
                : LiveGpsMaxAgeMinutes;
        var liveGpsRadiusKm =
            _opt.LiveGpsMatchRadiusKm > 0
                ? _opt.LiveGpsMatchRadiusKm
                : LiveGpsMatchRadiusKm;
        var idleMaxMin =
            _opt.IdleMaxDriveMinutes > 0
                ? _opt.IdleMaxDriveMinutes
                : 10;
        var idleMinMin = _opt.IdleMinDriveMinutes;
        var coarseKm =
            _opt.IdleCoarseMaxKm > 0
                ? _opt.IdleCoarseMaxKm
                : 15.0;

        if (liveByDriver.TryGetValue(driverRoute.UserId, out var liveLoc))
        {
          var ageMin = (DateTime.UtcNow - liveLoc.RecordedAt).TotalMinutes;
          if (ageMin <= liveGpsMaxAge)
          {
            liveFresh = true;
            liveGpsDist = GeoMath.HaversineKm(
                (double)liveLoc.Latitude,
                (double)liveLoc.Longitude,
                pickup.Latitude,
                pickup.Longitude);
          }
        }

        var liveGpsMatch = false;
        if (liveFresh && liveGpsDist.HasValue && liveGpsDist.Value <= coarseKm)
        {
          try
          {
            var live = liveByDriver[driverRoute.UserId];
            var liveGeometry = await _routing.GetRouteAsync(
                (double)live.Latitude,
                (double)live.Longitude,
                pickup.Latitude,
                pickup.Longitude,
                ct);

            driveMinutes = liveGeometry.DurationMinutes;
            liveGpsMatch =
                driveMinutes.Value >= idleMinMin &&
                driveMinutes.Value <= idleMaxMin;
          }
          catch (Exception ex)
          {
            _log.LogWarning(
                ex,
                "MODE 2 OSRM drive-time failed; fallback Haversine radius {Radius} km. Driver={DriverId}",
                liveGpsRadiusKm,
                driverRoute.UserId);
            liveGpsMatch = liveGpsDist.Value <= liveGpsRadiusKm;
          }
        }

        // Mode 2: ONLY live GPS + drive-time (or Haversine fallback).
        var nearbyRouteMatch = liveGpsMatch;

        _log.LogInformation(
            "MODE 2 CHECK: Driver={DriverId}, " +
            "LiveGps={LiveGps}, LiveDist={LiveDist}, " +
            "DriveMin={DriveMin}, MaxDriveMin={MaxDriveMin}, CoarseKm={Coarse}, " +
            "SourceToPickup={SourceDistance:F2} km / {MaxSource:F2} km, " +
            "NearbyMatch={NearbyMatch}",
            driverRoute.UserId,
            liveFresh ? "yes" : "no",
            liveGpsDist.HasValue ? $"{liveGpsDist.Value:F2} km" : "n/a",
            driveMinutes.HasValue ? $"{driveMinutes.Value:F1}" : "n/a",
            idleMaxMin,
            coarseKm,
            sourceToPickupDistance,
            NearbySourceDistanceKm,
            nearbyRouteMatch);

        // =================================================
        // GET DRIVER ROUTE POLYLINE
        // =================================================

        IReadOnlyList<GeoPoint> pathPoints =
            RoutePolylineCodec.Deserialize(
                driverRoute.RoutePolylineJson);

        // If no valid stored polyline exists,
        // get road geometry from OSRM.
        if (pathPoints.Count < 2)
        {
          _log.LogInformation(
              "MATCHING: Driver={DriverId}, Route={RouteId} " +
              "has no valid stored polyline. Requesting OSRM route.",
              driverRoute.UserId,
              driverRoute.Id);

          var geometry =
              await _routing.GetRouteAsync(
                  (double)driverRoute.SourceLatitude,
                  (double)driverRoute.SourceLongitude,
                  (double)driverRoute.DestinationLatitude,
                  (double)driverRoute.DestinationLongitude,
                  ct);

          pathPoints =
              geometry.Points;
        }

        // =================================================
        // DRIVER ROUTE ROAD DISTANCE DEBUG
        //
        // This is the distance along the route polyline,
        // not the straight-line Haversine distance.
        //
        // This is the value that should be compared with
        // Google Maps driving distance.
        // =================================================

        var driverRouteDistanceKm =
            pathPoints.Count >= 2
                ? pathPoints
                    .Zip(
                        pathPoints.Skip(1),
                        (a, b) =>
                            GeoMath.HaversineKm(
                                a.Latitude,
                                a.Longitude,
                                b.Latitude,
                                b.Longitude))
                    .Sum()
                : 0.0;

        _log.LogInformation(
            "ROUTE DISTANCE CHECK: Driver={DriverId}, Route={RouteId}, " +
            "DriverRoute={DriverSource} -> {DriverDestination}, " +
            "DriverRoadDistance={DriverRouteDistance:F2} km, " +
            "PassengerRoute={PassengerSource} -> {PassengerDestination}, " +
            "PassengerRoadDistance={PassengerRouteDistance}",
            driverRoute.UserId,
            driverRoute.Id,
            driverRoute.SourceAddress,
            driverRoute.DestinationAddress,
            driverRouteDistanceKm,
            passengerRoute.SourceAddress,
            passengerRoute.DestinationAddress,
            passengerRouteDistanceKm.HasValue
                ? $"{passengerRouteDistanceKm.Value:F2} km"
                : "N/A");

        _log.LogInformation(
            "ROUTE COORDINATES CHECK: Driver={DriverId}, Route={RouteId}, " +
            "DriverStart={DriverStartLat:F6},{DriverStartLon:F6}, " +
            "DriverEnd={DriverEndLat:F6},{DriverEndLon:F6}, " +
            "PassengerStart={PassengerStartLat:F6},{PassengerStartLon:F6}, " +
            "PassengerEnd={PassengerEndLat:F6},{PassengerEndLon:F6}",
            driverRoute.UserId,
            driverRoute.Id,
            driverStart.Latitude,
            driverStart.Longitude,
            driverEnd.Latitude,
            driverEnd.Longitude,
            pickup.Latitude,
            pickup.Longitude,
            dropoff.Latitude,
            dropoff.Longitude);

        _log.LogInformation(
            "ROAD DISTANCE COMPARISON: Driver={DriverId}, Route={RouteId}, " +
            "DriverRoadDistance={DriverRoadDistance:F2} km, " +
            "PassengerRoadDistance={PassengerRoadDistance}",
            driverRoute.UserId,
            driverRoute.Id,
            driverRouteDistanceKm,
            passengerRouteDistanceKm.HasValue
                ? $"{passengerRouteDistanceKm.Value:F2} km"
                : "N/A");

        // =================================================
        // MODE 1 VARIABLES
        // =================================================

        double pickupDist =
            double.MaxValue;

        double dropoffDist =
            double.MaxValue;

        double pickupProgress =
            0;

        double dropoffProgress =
            0;

        double progressGap =
            0;

        double directionCosine =
            0;

        double detourKm =
            0;

        double detourPercent =
            0;

        bool corridorRouteMatch =
            false;

        // =================================================
        // MODE 1 — CORRIDOR / SAME ROUTE
        //
        // This mode ALWAYS has priority over Mode 2.
        // =================================================

        if (pathPoints.Count >= 2)
        {
          pickupDist =
              GeoMath.DistancePointToPolylineKm(
                  pickup,
                  pathPoints);

          dropoffDist =
              GeoMath.DistancePointToPolylineKm(
                  dropoff,
                  pathPoints);

          // Passenger destination is close to driver's
          // final destination.
          var dropoffNearDriverEnd =
              GeoMath.HaversineKm(
                  dropoff.Latitude,
                  dropoff.Longitude,
                  driverEnd.Latitude,
                  driverEnd.Longitude)
              <= _opt.MaxDestinationDistanceKm;

          // Passenger pickup is close to driver's route.
          var pickupInsideCorridor =
              pickupDist <=
              _opt.RouteCorridorRadiusKm;

          // Passenger drop-off is also close to route.
          var dropoffInsideCorridor =
              dropoffDist <=
              _opt.RouteCorridorRadiusKm;

          var destinationCompatible =
              dropoffInsideCorridor ||
              dropoffNearDriverEnd;

          if (pickupInsideCorridor &&
              destinationCompatible)
          {
            pickupProgress =
                GeoMath.ProgressAlongRoute(
                    pickup,
                    pathPoints);

            dropoffProgress =
                GeoMath.ProgressAlongRoute(
                    dropoff,
                    pathPoints);

            progressGap =
                dropoffProgress -
                pickupProgress;

            // Passenger pickup must occur before
            // passenger drop-off along driver's route.
            if (progressGap > 0.01)
            {
              directionCosine =
                  GeoMath.DirectionCosine(
                      driverStart,
                      driverEnd,
                      pickup,
                      dropoff);

              if (directionCosine >= -0.25)
              {
                detourKm =
                    GeoMath.EstimateCorridorDetourKm(
                        driverStart,
                        driverEnd,
                        pickup,
                        dropoff,
                        pathPoints,
                        pickupProgress,
                        dropoffProgress);

                var baseKm =
                    Math.Max(
                        0.1,
                        pathPoints
                            .Zip(
                                pathPoints.Skip(1),
                                (a, b) =>
                                    GeoMath.HaversineKm(
                                        a.Latitude,
                                        a.Longitude,
                                        b.Latitude,
                                        b.Longitude))
                            .Sum());

                detourPercent =
                    100.0 *
                    detourKm /
                    baseKm;

                if (detourKm <=
                        _opt.MaxDetourKm
                    &&
                    detourPercent <=
                        _opt.MaxDetourPercentage)
                {
                  corridorRouteMatch =
                      true;
                }
              }
            }
          }
        }

        // =================================================
        // FINAL MODE DECISION
        //
        // IMPORTANT:
        //
        // If corridor matches, it wins.
        //
        // Nearby is used only when corridor does not match.
        // =================================================

        string matchingMode;

        // =====================================================
        // UNIFIED: Mode 1 + Mode 2 for BOTH daily Routes and Map
        // =====================================================
        if (corridorRouteMatch && (isMode2RealtimeOnly || (scheduleOk && timeOk)))
        {
          matchingMode = "CORRIDOR";
        }
        else if (nearbyRouteMatch)
        {
          matchingMode = "NEARBY/LIVE_GPS";
        }
        else
        {
          _log.LogInformation(
              "MATCH REJECTED (dual-mode): Driver={DriverId}, Route={RouteId}. " +
              "Corridor={Corridor}, ScheduleOk={ScheduleOk}, LiveGps={Live}, " +
              "SourceToPickup={Km:F2} km",
              driverRoute.UserId,
              driverRoute.Id,
              corridorRouteMatch,
              scheduleOk,
              liveGpsMatch,
              sourceToPickupDistance);
          continue;
        }

        _log.LogInformation(
            "MATCH ACCEPTED BY {MatchingMode}: " +
            "Driver={DriverId}, Route={RouteId}, " +
            "SourceToPickup={SourceDistance:F2} km, " +
            "DestinationToDropoff={DestinationDistance:F2} km",
            matchingMode,
            driverRoute.UserId,
            driverRoute.Id,
            sourceToPickupDistance,
            destinationToDropoffDistance);

        // =================================================
        // DESTINATION DISTANCE
        // =================================================

        var destinationDistance =
            GeoMath.HaversineKm(
                dropoff.Latitude,
                dropoff.Longitude,
                (double)driverRoute.DestinationLatitude,
                (double)driverRoute.DestinationLongitude);

        // =================================================
        // WOMEN ONLY
        // =================================================

        var womenOnly =
            GenderMatchingRules.IsWomenOnly(
                driverPref)
            ||
            GenderMatchingRules.IsWomenOnly(
                request.GenderPreference);

        // =================================================
        // MATCH REASONS
        // =================================================

        var reasons =
            new List<string>();

        if (corridorRouteMatch)
        {
          reasons.Add(
              $"MODE 1 - CORRIDOR/SAME ROUTE MATCH");

          reasons.Add(
              $"Pickup within {_opt.RouteCorridorRadiusKm} km of driver route ({pickupDist:F1} km)");

          reasons.Add(
              $"Drop-off within corridor ({dropoffDist:F1} km), " +
              $"route order {pickupProgress:P0} → {dropoffProgress:P0}");

          reasons.Add(
              $"Detour ~{detourKm:F1} km ({detourPercent:F1}%)");

          reasons.Add(
              $"Direction OK (cos {directionCosine:F2})");
        }
        else
        {
          reasons.Add("MODE 2 - REALTIME / NEARBY (drive-time)");
          if (liveGpsMatch && driveMinutes.HasValue)
            reasons.Add($"Driver live GPS → your pickup ~{driveMinutes.Value:F0} min drive (max {idleMaxMin} min), {liveGpsDist:F1} km");
          else if (liveGpsMatch)
            reasons.Add($"Driver live GPS → your pickup ({liveGpsDist:F1} km, radius fallback)");
          else
            reasons.Add("Live GPS / drive-time window not satisfied");
        }

        reasons.Add(
            $"Departure within ±{tolerance} min ({timeDiff:F0} min)");

        reasons.Add(
            $"Seats available ({available} ≥ {request.SeatsNeeded})");

        if (womenOnly)
        {
          reasons.Add(
              "Women-only preference satisfied");
        }

        if (driverRoute.User.IsVerified)
        {
          reasons.Add(
              "Verification requirements satisfied");
        }

        // =================================================
        // SCORE
        // =================================================

        double score;

        if (corridorRouteMatch)
        {
          // =================================================
          // MODE 1 SCORE
          // =================================================

          var destinationDistanceForScore =
              Math.Min(
                  destinationDistance /
                  Math.Max(
                      0.01,
                      _opt.MaxDestinationDistanceKm),

                  dropoffDist /
                  Math.Max(
                      0.01,
                      _opt.RouteCorridorRadiusKm));

          score =
              _opt.WeightCorridorProximity *
              (
                  1.0 -
                  pickupDist /
                  Math.Max(
                      0.01,
                      _opt.RouteCorridorRadiusKm)
              )

              +

              _opt.WeightDestination *
              (
                  1.0 -
                  Math.Clamp(
                      destinationDistanceForScore,
                      0,
                      1)
              )

              +

              _opt.WeightTime *
              (
                  1.0 -
                  timeDiff /
                  Math.Max(
                      1,
                      tolerance)
              )

              +

              (
                  driverRoute.User.IsVerified
                      ? _opt.WeightVerification
                      : 0
              )

              +

              _opt.WeightCapacity *
              Math.Min(
                  1.0,
                  available /
                  (double)Math.Max(
                      1,
                      request.SeatsNeeded))

              +

              _opt.WeightPreference;
        }
        else
        {
          // =================================================
          // MODE 2 SCORE
          // =================================================

          // Mode 2 score: pickup proximity is primary; dest only soft bonus
          var sourceScore =
              1.0 -
              Math.Clamp(
                  sourceToPickupDistance /
                  NearbySourceDistanceKm,
                  0,
                  1);

          // Soft dest score — no hard fail; closer dest ranks higher
          var destinationScore =
              1.0 -
              Math.Clamp(
                  destinationToDropoffDistance / 30.0, // soft scale ~30 km
                  0,
                  1);

          var timeScore =
              1.0 -
              Math.Clamp(
                  timeDiff /
                  Math.Max(
                      1,
                      tolerance),
                  0,
                  1);

          var capacityScore =
              Math.Min(
                  1.0,
                  available /
                  (double)Math.Max(
                      1,
                      request.SeatsNeeded));

          var verificationScore =
              driverRoute.User.IsVerified
                  ? 1.0
                  : 0.0;

          score =
              0.45 * sourceScore +
              0.15 * destinationScore +
              0.20 * timeScore +
              0.10 * capacityScore +
              0.05 * verificationScore +
              0.05;
        }

        // =================================================
        // KEEP SCORE BETWEEN 0 AND 1
        // =================================================

        score =
            Math.Max(
                0,
                Math.Min(
                    1.0,
                    score));

        // =================================================
        // BUILD CANDIDATE
        //
        // IMPORTANT:
        // We DO NOT save RideMatch here.
        //
        // We first compare all routes belonging to the
        // same driver.
        // =================================================

        var candidate =
            new MatchingCandidate
            {
              DriverRoute = driverRoute,

              Vehicle = vehicle,

              MatchingMode = matchingMode,

              IsCorridorMatch =
                    corridorRouteMatch,

              LockedActiveRideId =
                    lockedActiveRideId,

              IsSharedTripOffer =
                    isSharedTripOffer,

              Score =
                    score,

              SourceToPickupDistance =
                    sourceToPickupDistance,

              DestinationToDropoffDistance =
                    destinationToDropoffDistance,

              DestinationDistance =
                    destinationDistance,

              PickupDistanceFromRoute =
                    pickupDist,

              DropoffDistanceFromRoute =
                    dropoffDist,

              PickupProgress =
                    pickupProgress,

              DropoffProgress =
                    dropoffProgress,

              DetourKm =
                    detourKm,

              DetourPercent =
                    detourPercent,

              DirectionCosine =
                    directionCosine,

              TimeDifferenceMinutes =
                    timeDiff,

              AvailableSeats =
                    available,

              WomenOnly =
                    womenOnly,

              IsVerified =
                    driverRoute.User.IsVerified,

              Reasons =
                    reasons
            };

        // =================================================
        // DRIVER BEST ROUTE SELECTION
        // =================================================

        if (!bestCandidateByDriver.TryGetValue(
                driverRoute.UserId,
                out var existingBest))
        {
          bestCandidateByDriver[
              driverRoute.UserId] =
              candidate;

          _log.LogInformation(
              "BEST MATCH CANDIDATE SELECTED: " +
              "Driver={DriverId}, Route={RouteId}, " +
              "Mode={Mode}, Score={Score:F2}",
              driverRoute.UserId,
              driverRoute.Id,
              matchingMode,
              score);
        }
        else if (IsBetterCandidate(
                     candidate,
                     existingBest))
        {
          bestCandidateByDriver[
              driverRoute.UserId] =
              candidate;

          _log.LogInformation(
              "BEST MATCH CANDIDATE REPLACED: " +
              "Driver={DriverId}, " +
              "OldRoute={OldRouteId}, " +
              "OldMode={OldMode}, " +
              "OldScore={OldScore:F2}, " +
              "NewRoute={NewRouteId}, " +
              "NewMode={NewMode}, " +
              "NewScore={NewScore:F2}",
              driverRoute.UserId,
              existingBest.DriverRoute.Id,
              existingBest.MatchingMode,
              existingBest.Score,
              driverRoute.Id,
              matchingMode,
              score);
        }
        else
        {
          _log.LogInformation(
              "MATCH CANDIDATE NOT SELECTED: " +
              "Driver={DriverId}, Route={RouteId}, " +
              "Mode={Mode}, Score={Score:F2}. " +
              "Existing best route remains {ExistingRouteId}.",
              driverRoute.UserId,
              driverRoute.Id,
              matchingMode,
              score,
              existingBest.DriverRoute.Id);
        }

        _log.LogInformation(
            "MATCH CANDIDATE FOUND: " +
            "Mode={Mode}, Driver={DriverId}, " +
            "Request={RequestId}, Route={RouteId}, " +
            "Score={Score}, " +
            "SourceToPickup={SourceDistance:F2} km, " +
            "DestinationToDropoff={DestinationDistance:F2} km",
            matchingMode,
            driverRoute.UserId,
            request.Id,
            driverRoute.Id,
            score,
            sourceToPickupDistance,
            destinationToDropoffDistance);
      }
      catch (Exception ex)
      {
        _log.LogError(
            ex,
            "MATCH DRIVER ERROR: Driver={DriverId}, " +
            "Route={RouteId}, Request={RequestId}",
            driverRoute.UserId,
            driverRoute.Id,
            request.Id);
      }
    }

    // =========================================================
    // CREATE ONLY FINAL BEST MATCH PER DRIVER
    // =========================================================

    var results =
        new List<CorridorMatchDto>();

    foreach (var candidate in bestCandidateByDriver.Values)
    {
      var driverRoute =
          candidate.DriverRoute;

      var match =
          new RideMatch
          {
            Id = Guid.NewGuid(),
            RideRequestId = request.Id,
            MatchedUserId = driverRoute.UserId,
            MatchScore = (decimal)Math.Round(candidate.Score, 2),
            CreatedAt = DateTime.UtcNow,
            ScoreBreakdown = string.Join(" | ", candidate.Reasons)
          };

      // Assign route/vehicle in a Guid?/Guid-safe way
      // Prefer direct assign (Guid → Guid or Guid → Guid?)
      match.MatchedRouteId = driverRoute.Id;
      if (candidate.Vehicle != null)
        match.VehicleId = candidate.Vehicle.Id;

      SetMatchPending(match);

      _db.RideMatches.Add(match);

      // =====================================================
      // FINAL MATCH DTO
      // =====================================================

      results.Add(
          new CorridorMatchDto
          {
            MatchId =
                  match.Id,

            RideRequestId =
                  request.Id,

            MatchedUserId =
                  driverRoute.UserId,

            DriverName =
                  $"{driverRoute.User.FirstName} " +
                  $"{driverRoute.User.LastName}".Trim(),

            SourcePlaceName =
                  driverRoute.SourceAddress,

            DestinationPlaceName =
                  driverRoute.DestinationAddress,

            DistanceFromRouteKm =
                  Math.Round(
                      candidate.IsCorridorMatch
                          ? candidate.PickupDistanceFromRoute
                          : candidate.SourceToPickupDistance,
                      2),

            DestinationDistanceKm =
                  Math.Round(
                      candidate.IsCorridorMatch
                          ? candidate.DestinationDistance
                          : candidate.DestinationToDropoffDistance,
                      2),

            DepartureDifferenceMinutes =
                  (int)Math.Round(
                      candidate.TimeDifferenceMinutes),

            AvailableSeats =
                  candidate.AvailableSeats,

            RequestedSeats =
                  request.SeatsNeeded,

            MatchScore =
                  match.MatchScore,

            WomenOnly =
                  candidate.WomenOnly,

            IsVerified =
                  candidate.IsVerified,

            MatchReasons =
                  candidate.Reasons,

            VehicleInfo =
                  candidate.Vehicle != null
                      ? $"{candidate.Vehicle.Make} " +
                        $"{candidate.Vehicle.Model} " +
                        $"({candidate.Vehicle.Color})"
                      : null,

            Status =
                  "Pending",

            LockedActiveRideId =
                  candidate.LockedActiveRideId,

            IsSharedTripOffer =
                  candidate.IsSharedTripOffer
          });

      _log.LogInformation(
          "FINAL MATCH SELECTED: " +
          "Driver={DriverId}, Route={RouteId}, " +
          "Mode={Mode}, Score={Score:F2}",
          driverRoute.UserId,
          driverRoute.Id,
          candidate.MatchingMode,
          candidate.Score);
    }

    // =========================================================
    // SAVE ONLY FINAL MATCHES
    // =========================================================

    await _db.SaveChangesAsync(ct);

    _log.LogInformation(
        "MATCHING COMPLETED: Request={RequestId}, " +
        "DriverCandidates={DriverCandidates}, " +
        "FinalMatchesSaved={FinalMatches}",
        request.Id,
        bestCandidateByDriver.Count,
        results.Count);

    return results
        .OrderByDescending(
            r => r.MatchScore)
        .ToList();
  }

  // =============================================================
  // DRIVER -> PASSENGER MATCHING
  // =============================================================

  public Task<IReadOnlyList<CorridorMatchDto>>
      FindMatchingPassengersAsync(
          Guid driverUserId,
          Guid driverRouteId,
          DateOnly travelDate,
          TimeOnly departureTime,
          int availableSeats,
          CancellationToken ct = default)
  {
    // Passenger-side automatic matching currently uses
    // FindMatchesAsync().
    return Task.FromResult<
        IReadOnlyList<CorridorMatchDto>>(
            Array.Empty<CorridorMatchDto>());
  }

  // =============================================================
  // BEST CANDIDATE COMPARISON
  // =============================================================
  //
  // Priority:
  //
  // 1. CORRIDOR / SAME ROUTE
  // 2. NEARBY / RANDOM
  //
  // If both are same mode:
  // Higher score wins.
  //
  // This means:
  //
  // CORRIDOR 0.60
  // beats
  // NEARBY   0.90
  //
  // because same/overlapping route has priority.
  // =============================================================

  private static bool IsBetterCandidate(
      MatchingCandidate newCandidate,
      MatchingCandidate existingCandidate)
  {
    // Mode 1 always beats Mode 2.
    if (newCandidate.IsCorridorMatch &&
        !existingCandidate.IsCorridorMatch)
    {
      return true;
    }

    if (!newCandidate.IsCorridorMatch &&
        existingCandidate.IsCorridorMatch)
    {
      return false;
    }

    // Same mode -> higher score wins.
    if (newCandidate.Score >
        existingCandidate.Score)
    {
      return true;
    }

    if (newCandidate.Score <
        existingCandidate.Score)
    {
      return false;
    }

    // Final tie-breaker:
    // better source proximity wins.
    if (newCandidate.SourceToPickupDistance <
        existingCandidate.SourceToPickupDistance)
    {
      return true;
    }

    return false;
  }

  // =============================================================
  // MATCH STATUS
  // =============================================================

  private static void SetMatchPending(
      RideMatch match)
  {
    var property =
        typeof(RideMatch)
            .GetProperty("Status");

    if (property == null)
      return;

    var type =
        property.PropertyType;

    if (!type.IsEnum)
      return;

    foreach (var name in new[]
             {
                     "Pending",
                     "Open",
                     "Active"
                 })
    {
      if (Enum.TryParse(
              type,
              name,
              true,
              out var value))
      {
        property.SetValue(
            match,
            value);

        return;
      }
    }

    property.SetValue(
        match,
        Enum.GetValues(type)
            .GetValue(0));
  }

  // =============================================================
  // SCHEDULE MATCHING
  // =============================================================

  private static bool MatchesSchedule(
      RideSchedule schedule,
      DateOnly travelDate,
      DayOfWeek day)
  {
    // Schedule must be active.
    if (!schedule.IsActive ||
        schedule.IsDeleted)
    {
      return false;
    }

    // =========================================================
    // WEEKDAY
    // =========================================================

    var dayMatches =
        MatchesDay(
            schedule,
            day);

    if (!dayMatches)
    {
      return false;
    }

    // =========================================================
    // EFFECTIVE FROM
    // =========================================================

    if (schedule.EffectiveFrom.HasValue &&
        travelDate < schedule.EffectiveFrom.Value)
    {
      return false;
    }

    // =========================================================
    // EFFECTIVE TO
    // =========================================================

    if (schedule.EffectiveTo.HasValue &&
        travelDate > schedule.EffectiveTo.Value)
    {
      return false;
    }

    return true;
  }

  // =============================================================
  // DAY MATCHING
  // =============================================================

  private static bool MatchesDay(
      RideSchedule schedule,
      DayOfWeek day)
  {
    return day switch
    {
      DayOfWeek.Monday =>
          schedule.Monday,

      DayOfWeek.Tuesday =>
          schedule.Tuesday,

      DayOfWeek.Wednesday =>
          schedule.Wednesday,

      DayOfWeek.Thursday =>
          schedule.Thursday,

      DayOfWeek.Friday =>
          schedule.Friday,

      DayOfWeek.Saturday =>
          schedule.Saturday,

      DayOfWeek.Sunday =>
          schedule.Sunday,

      _ => false
    };
  }

  // =============================================================
  // INTERNAL MATCHING CANDIDATE
  // =============================================================

  private sealed class MatchingCandidate
  {
    public Route DriverRoute { get; set; } = null!;

    public Vehicle? Vehicle { get; set; }

    public string MatchingMode { get; set; } = string.Empty;

    public bool IsCorridorMatch { get; set; }

    // S4 — Active locked-route shared ride offer metadata.
    public Guid? LockedActiveRideId { get; set; }

    public bool IsSharedTripOffer { get; set; }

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

    public List<string> Reasons { get; set; } =
        new();
  }
}
