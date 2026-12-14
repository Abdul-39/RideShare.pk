
using Microsoft.EntityFrameworkCore;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Infrastructure.Services;
using RideSharing.Persistence.Context;
using Xunit;

namespace RideSharing.Application.Tests;

public class RideServiceSharingTests
{
  private static RideSharingDbContext CreateDb()
  {
    var options = new DbContextOptionsBuilder<RideSharingDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString())
        .Options;

    return new RideSharingDbContext(options);
  }

  private static async Task<Ride> CreateRideAsync(
      RideSharingDbContext db,
      RideStatus status = RideStatus.Confirmed,
      bool isRouteLocked = true,
      int seatingCapacity = 4,
      int existingPassengers = 0)
  {
    var driverId = Guid.NewGuid();

    var route = new Route
    {
      Id = Guid.NewGuid(),
      UserId = driverId,
      SourceLatitude = 33.6000m,
      SourceLongitude = 73.0000m,
      SourceAddress = "Islamabad",
      DestinationLatitude = 33.7000m,
      DestinationLongitude = 73.1000m,
      DestinationAddress = "PIMS Islamabad",
      PreferredDepartureTime = new TimeOnly(9, 0),
      MaximumTimeToleranceMinutes = 15,
      IsActive = true,
      IsDriverRoute = true,
      AvailableSeats = seatingCapacity
    };

    var vehicle = new Vehicle
    {
      Id = Guid.NewGuid(),
      DriverId = driverId,
      SeatingCapacity = seatingCapacity,
      Make = "Suzuki",
      Model = "Alto",
      RegistrationNumber = "TEST-123",
      IsActive = true
    };

    var ride = new Ride
    {
      Id = Guid.NewGuid(),
      RouteId = route.Id,
      Route = route,
      VehicleId = vehicle.Id,
      Vehicle = vehicle,
      TravelDate = DateOnly.FromDateTime(DateTime.UtcNow),
      ScheduledDepartureTime = new TimeOnly(9, 0),
      Status = status,
      IsRouteLocked = isRouteLocked,
      LockedRouteId = isRouteLocked ? route.Id : null,
      LockedDestLatitude = isRouteLocked
            ? route.DestinationLatitude
            : null,
      LockedDestLongitude = isRouteLocked
            ? route.DestinationLongitude
            : null,
      LockedDestAddress = isRouteLocked
            ? route.DestinationAddress
            : null
    };

    ride.Participants.Add(new RideParticipant
    {
      Id = Guid.NewGuid(),
      RideId = ride.Id,
      UserId = driverId,
      Role = ParticipantRole.Driver,
      HasConfirmed = true,
      ConfirmedAt = DateTime.UtcNow
    });

    for (var i = 0; i < existingPassengers; i++)
    {
      ride.Participants.Add(new RideParticipant
      {
        Id = Guid.NewGuid(),
        RideId = ride.Id,
        UserId = Guid.NewGuid(),
        Role = ParticipantRole.Passenger,
        HasConfirmed = true,
        ConfirmedAt = DateTime.UtcNow
      });
    }

    db.Routes.Add(route);
    db.Vehicles.Add(vehicle);
    db.Rides.Add(ride);

    await db.SaveChangesAsync();

    return ride;
  }

  private static async Task AssertRouteLockClearedAsync(
      RideSharingDbContext db,
      Guid rideId)
  {
    var savedRide = await db.Rides
        .AsNoTracking()
        .SingleAsync(r => r.Id == rideId);

    Assert.False(savedRide.IsRouteLocked);
    Assert.Null(savedRide.LockedRouteId);
    Assert.Null(savedRide.LockedDestLatitude);
    Assert.Null(savedRide.LockedDestLongitude);
    Assert.Null(savedRide.LockedDestAddress);
  }

  [Fact]
  public async Task Locked_active_ride_allows_passenger_to_join()
  {
    await using var db = CreateDb();

    var ride = await CreateRideAsync(db);

    var passengerId = Guid.NewGuid();

    var service = new RideService(db, null!, null!);

    await service.JoinLockedRideAsync(
        passengerId,
        ride.Id,
        1);

    var passenger = await db.RideParticipants
        .FirstOrDefaultAsync(p =>
            p.RideId == ride.Id &&
            p.UserId == passengerId);

    Assert.NotNull(passenger);
    Assert.Equal(ParticipantRole.Passenger, passenger.Role);
    Assert.True(passenger.HasConfirmed);
  }

  [Fact]
  public async Task Unlocked_ride_rejects_passenger_join()
  {
    await using var db = CreateDb();

    var ride = await CreateRideAsync(
        db,
        isRouteLocked: false);

    var passengerId = Guid.NewGuid();

    var service = new RideService(db, null!, null!);

    await service.JoinLockedRideAsync(
        passengerId,
        ride.Id,
        1);

    var passenger = await db.RideParticipants
        .FirstOrDefaultAsync(p =>
            p.RideId == ride.Id &&
            p.UserId == passengerId);

    Assert.Null(passenger);
  }

  [Fact]
  public async Task Completed_ride_rejects_passenger_join()
  {
    await using var db = CreateDb();

    var ride = await CreateRideAsync(
        db,
        status: RideStatus.Completed);

    var passengerId = Guid.NewGuid();

    var service = new RideService(db, null!, null!);

    await service.JoinLockedRideAsync(
        passengerId,
        ride.Id,
        1);

    var passenger = await db.RideParticipants
        .FirstOrDefaultAsync(p =>
            p.RideId == ride.Id &&
            p.UserId == passengerId);

    Assert.Null(passenger);
  }

  [Fact]
  public async Task Full_vehicle_capacity_rejects_additional_passenger()
  {
    await using var db = CreateDb();

    var ride = await CreateRideAsync(
        db,
        seatingCapacity: 2,
        existingPassengers: 2);

    var passengerId = Guid.NewGuid();

    var service = new RideService(db, null!, null!);

    await service.JoinLockedRideAsync(
        passengerId,
        ride.Id,
        1);

    var passenger = await db.RideParticipants
        .FirstOrDefaultAsync(p =>
            p.RideId == ride.Id &&
            p.UserId == passengerId);

    Assert.Null(passenger);
  }

  [Fact]
  public async Task Existing_passenger_cannot_be_added_twice()
  {
    await using var db = CreateDb();

    var ride = await CreateRideAsync(db);

    var passengerId = Guid.NewGuid();

    db.RideParticipants.Add(new RideParticipant
    {
      Id = Guid.NewGuid(),
      RideId = ride.Id,
      UserId = passengerId,
      Role = ParticipantRole.Passenger,
      HasConfirmed = true,
      ConfirmedAt = DateTime.UtcNow
    });

    await db.SaveChangesAsync();

    var service = new RideService(db, null!, null!);

    await service.JoinLockedRideAsync(
        passengerId,
        ride.Id,
        1);

    var passengerCount = await db.RideParticipants
        .CountAsync(p =>
            p.RideId == ride.Id &&
            p.UserId == passengerId);

    Assert.Equal(1, passengerCount);
  }

  [Fact]
  public async Task Completing_ride_clears_all_route_lock_fields()
  {
    await using var db = CreateDb();

    var ride = await CreateRideAsync(db);

    var driverId = await db.RideParticipants
        .Where(p =>
            p.RideId == ride.Id &&
            p.Role == ParticipantRole.Driver)
        .Select(p => p.UserId)
        .SingleAsync();

    var service = new RideService(db, null!, null!);

    var arrivingResult = await service.MarkDriverArrivingAsync(
        ride.Id,
        driverId);

    Assert.True(arrivingResult.Success);

    var arrivedResult = await service.MarkDriverArrivedAsync(
        ride.Id,
        driverId);

    Assert.True(arrivedResult.Success);

    var startResult = await service.StartAsync(
        ride.Id,
        driverId);

    Assert.True(startResult.Success);

    var completeResult = await service.CompleteAsync(
        ride.Id,
        driverId);

    Assert.True(completeResult.Success);

    var savedRide = await db.Rides
        .AsNoTracking()
        .SingleAsync(r => r.Id == ride.Id);

    Assert.Equal(RideStatus.Completed, savedRide.Status);

    await AssertRouteLockClearedAsync(db, ride.Id);
  }

  [Fact]
  public async Task Cancelling_ride_clears_all_route_lock_fields()
  {
    await using var db = CreateDb();

    var ride = await CreateRideAsync(db);

    var driverId = await db.RideParticipants
        .Where(p =>
            p.RideId == ride.Id &&
            p.Role == ParticipantRole.Driver)
        .Select(p => p.UserId)
        .SingleAsync();

    var service = new RideService(db, null!, null!);

    var cancelResult = await service.CancelAsync(
        ride.Id,
        driverId,
        "Test cancellation");

    Assert.True(cancelResult.Success);

    var savedRide = await db.Rides
        .AsNoTracking()
        .SingleAsync(r => r.Id == ride.Id);

    Assert.Equal(RideStatus.Cancelled, savedRide.Status);
    Assert.Equal("Test cancellation", savedRide.CancellationReason);

    await AssertRouteLockClearedAsync(db, ride.Id);
  }
}
