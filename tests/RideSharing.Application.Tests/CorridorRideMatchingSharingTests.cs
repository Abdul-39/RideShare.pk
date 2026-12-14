
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using RideSharing.Application.DTOs.Geo;
using RideSharing.Application.Interfaces;
using RideSharing.Application.Options;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.Matching;
using RideSharing.Persistence.Context;
using Xunit;

namespace RideSharing.Application.Tests;

public class CorridorRideMatchingSharingTests
{
  [Fact]
  public async Task FindMatchesAsync_SharingEnabled_ReturnsSharedRideOffer()
  {
    var result = await RunMatchingAsync(
        sharingEnabled: true,
        addDriverProfile: true,
        requireSharingEnabled: true);

    var match = Assert.Single(result);

    Assert.True(match.IsSharedTripOffer);
    Assert.NotNull(match.LockedActiveRideId);
  }

  [Fact]
  public async Task FindMatchesAsync_SharingDisabled_DoesNotReturnMatch()
  {
    var result = await RunMatchingAsync(
        sharingEnabled: false,
        addDriverProfile: true,
        requireSharingEnabled: true);

    Assert.Empty(result);
  }

  [Fact]
  public async Task FindMatchesAsync_SharingRequirementDisabled_AllowsMatch()
  {
    var result = await RunMatchingAsync(
        sharingEnabled: false,
        addDriverProfile: true,
        requireSharingEnabled: false);

    var match = Assert.Single(result);

    Assert.True(match.IsSharedTripOffer);
    Assert.NotNull(match.LockedActiveRideId);
  }

  [Fact]
  public async Task FindMatchesAsync_DriverProfileMissing_CurrentImplementationAllowsMatch()
  {
    var result = await RunMatchingAsync(
        sharingEnabled: false,
        addDriverProfile: false,
        requireSharingEnabled: true);

    // Current implementation checks sharing only when profile != null.
    // This test documents that existing behavior.
    var match = Assert.Single(result);

    Assert.True(match.IsSharedTripOffer);
    Assert.NotNull(match.LockedActiveRideId);
  }

  private static async Task<IReadOnlyList<RideSharing.Application.DTOs.Rides.CorridorMatchDto>>
      RunMatchingAsync(
          bool sharingEnabled,
          bool addDriverProfile,
          bool requireSharingEnabled)
  {
    var dbOptions = new DbContextOptionsBuilder<RideSharingDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString())
        .Options;

    await using var db = new RideSharingDbContext(dbOptions);

    var driverId = Guid.NewGuid();
    var passengerId = Guid.NewGuid();
    var driverRouteId = Guid.NewGuid();

    var driver = new User
    {
      Id = driverId,
      FirstName = "Test",
      LastName = "Driver",
      Email = "driver@test.com",
      Gender = Gender.Male,
      IsActive = true,
      IsVerified = true
    };

    var passenger = new User
    {
      Id = passengerId,
      FirstName = "Test",
      LastName = "Passenger",
      Email = "passenger@test.com",
      Gender = Gender.Male,
      IsActive = true
    };

    var driverRoute = new Route
    {
      Id = driverRouteId,
      UserId = driverId,
      User = driver,

      SourceLatitude = 33.600000m,
      SourceLongitude = 73.000000m,
      SourceAddress = "Driver Source",

      DestinationLatitude = 33.700000m,
      DestinationLongitude = 73.100000m,
      DestinationAddress = "Driver Destination",

      PreferredDepartureTime = new TimeOnly(10, 0),
      MaximumTimeToleranceMinutes = 120,

      IsActive = true,
      IsDriverRoute = true,
      AvailableSeats = 3,
      DistanceKm = 15
    };

    var passengerRoute = new Route
    {
      Id = Guid.NewGuid(),
      UserId = passengerId,
      User = passenger,

      SourceLatitude = 33.600000m,
      SourceLongitude = 73.000000m,
      SourceAddress = "Passenger Pickup",

      DestinationLatitude = 33.700000m,
      DestinationLongitude = 73.100000m,
      DestinationAddress = "Passenger Destination",

      PreferredDepartureTime = new TimeOnly(10, 0),
      MaximumTimeToleranceMinutes = 120,

      IsActive = true,
      IsDriverRoute = false,
      DistanceKm = 15
    };

    var request = new RideRequest
    {
      Id = Guid.NewGuid(),
      UserId = passengerId,
      User = passenger,
      RouteId = passengerRoute.Id,
      Route = passengerRoute,

      TravelDate = DateOnly.FromDateTime(DateTime.UtcNow),
      PreferredDepartureTime = new TimeOnly(10, 0),
      SeatsNeeded = 1,
      GenderPreference = GenderPreference.Any,
      TimeToleranceMinutes = 120,
      Status = RideRequestStatus.Open
    };

    var lockedRideId = Guid.NewGuid();

    var lockedRide = new Ride
    {
      Id = lockedRideId,
      RouteId = driverRouteId,
      Route = driverRoute,

      TravelDate = request.TravelDate,
      ScheduledDepartureTime = new TimeOnly(10, 0),

      Status = RideStatus.Confirmed,
      IsRouteLocked = true,

      LockedRouteId = driverRouteId,
      LockedDestLatitude = driverRoute.DestinationLatitude,
      LockedDestLongitude = driverRoute.DestinationLongitude,
      LockedDestAddress = driverRoute.DestinationAddress,

      Participants = new List<RideParticipant>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    UserId = driverId,
                    Role = ParticipantRole.Driver,
                    HasConfirmed = true
                }
            }
    };

    db.Users.AddRange(driver, passenger);
    db.Routes.AddRange(driverRoute, passengerRoute);
    db.RideRequests.Add(request);
    db.Rides.Add(lockedRide);

    db.UserLocations.Add(new UserLocation
    {
      Id = Guid.NewGuid(),
      UserId = driverId,
      Latitude = driverRoute.SourceLatitude,
      Longitude = driverRoute.SourceLongitude,
      RecordedAt = DateTime.UtcNow,
      IsCurrent = true
    });

    if (addDriverProfile)
    {
      db.DriverProfiles.Add(new DriverProfile
      {
        Id = Guid.NewGuid(),
        UserId = driverId,
        IsAvailable = true,
        IsSharingEnabled = sharingEnabled
      });
    }

    await db.SaveChangesAsync();

    var options = new MatchingOptions
    {
      RouteCorridorRadiusKm = 5,
      MaxDestinationDistanceKm = 12,
      TimeToleranceMinutes = 120,
      MaxDetourKm = 15,
      MaxDetourPercentage = 50,

      WeightCorridorProximity = 0.35,
      WeightDestination = 0.20,
      WeightTime = 0.20,
      WeightVerification = 0.10,
      WeightCapacity = 0.10,
      WeightPreference = 0.05,

      RequireVerifiedForWomenOnly = false,

      LiveGpsMaxAgeMinutes = 15,
      LiveGpsMatchRadiusKm = 6,
      IdleMaxDriveMinutes = 10,
      IdleMinDriveMinutes = 0,
      IdleCoarseMaxKm = 15,

      ShareDestRadiusKm = 3,
      SharePickupCorridorKm = 3,
      RequireSharingEnabledForJoin = requireSharingEnabled
    };

    var service = new CorridorRideMatchingService(
     db,
     new StubRoutingService(),
     Microsoft.Extensions.Options.Options.Create(options),
     NullLogger<CorridorRideMatchingService>.Instance);

    var savedRequest = await db.RideRequests
        .SingleAsync(r => r.Id == request.Id);

    return await service.FindMatchesAsync(savedRequest);
  }

  private sealed class StubRoutingService : IRoutingService
  {
    public Task<RouteGeometryResult> GetRouteAsync(
        double sourceLat,
        double sourceLng,
        double destLat,
        double destLng,
        CancellationToken ct = default)
    {
      var result = new RouteGeometryResult
      {
        DistanceKm = 15,
        DurationMinutes = 5,
        Points = new[]
          {
                    new GeoPoint(33.600000, 73.000000),
                    new GeoPoint(33.700000, 73.100000)
                }
      };

      return Task.FromResult(result);
    }
  }
}
