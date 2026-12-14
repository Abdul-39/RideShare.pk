
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.SignalR;

/// <summary>
/// Live ride hub. On connect, user joins user-{id} so match/accept notifications work
/// without requiring JoinRide first.
/// </summary>
[Authorize]
public class RideHub : Hub
{
  private readonly RideSharingDbContext _db;

  public RideHub(RideSharingDbContext db)
  {
    _db = db;
  }

  public static string GroupName(string rideId) => $"ride-{rideId}";
  public static string GroupName(Guid rideId) => $"ride-{rideId}";
  public static string UserGroup(string userId) => $"user-{userId}";
  public static string UserGroup(Guid userId) => $"user-{userId}";

  private Guid? GetUserId()
  {
    var id =
        Context.User?.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? Context.User?.FindFirstValue("sub")
        ?? Context.User?.FindFirstValue("uid");

    return Guid.TryParse(id, out var g) ? g : null;
  }

  private string GetRole()
  {
    return Context.User?.FindFirstValue(ClaimTypes.Role)
        ?? Context.User?.FindFirst("role")?.Value
        ?? string.Empty;
  }

  /// <summary>
  /// Checks whether the authenticated user belongs to the requested ride.
  /// Supports current RideParticipants and legacy Ride properties.
  /// </summary>
  private async Task<bool> IsRideParticipantAsync(Guid rideId, Guid userId)
  {
    var isParticipant = await _db.RideParticipants
        .AsNoTracking()
        .AnyAsync(p =>
            p.RideId == rideId &&
            p.UserId == userId &&
            !p.IsDeleted);

    if (isParticipant)
      return true;

    var ride = await _db.Rides
        .AsNoTracking()
        .FirstOrDefaultAsync(r => r.Id == rideId);

    if (ride == null)
      throw new HubException("Ride not found");

    var driverId =
        ride.GetType().GetProperty("DriverId")?.GetValue(ride) as Guid?;

    var passengerId =
        ride.GetType().GetProperty("PassengerId")?.GetValue(ride) as Guid?;

    var createdBy =
        ride.GetType().GetProperty("CreatedByUserId")?.GetValue(ride) as Guid?;

    return
        (driverId.HasValue && driverId.Value == userId) ||
        (passengerId.HasValue && passengerId.Value == userId) ||
        (createdBy.HasValue && createdBy.Value == userId);
  }

  /// <summary>
  /// Join personal group on every connection so user notifications work
  /// without requiring JoinRide first.
  /// </summary>
  public override async Task OnConnectedAsync()
  {
    var userId = GetUserId();

    if (userId != null)
    {
      await Groups.AddToGroupAsync(
          Context.ConnectionId,
          UserGroup(userId.Value));
    }

    await base.OnConnectedAsync();
  }

  public async Task JoinRide(string rideId)
  {
    if (string.IsNullOrWhiteSpace(rideId) ||
        !Guid.TryParse(rideId, out var rid))
    {
      throw new HubException("Invalid ride id");
    }

    var userId = GetUserId();

    if (userId == null)
      throw new HubException("Not authenticated");

    var isParticipant = await IsRideParticipantAsync(rid, userId.Value);

    if (!isParticipant)
      throw new HubException("You are not a participant of this ride");

    await Groups.AddToGroupAsync(
        Context.ConnectionId,
        GroupName(rid));

    await Groups.AddToGroupAsync(
        Context.ConnectionId,
        UserGroup(userId.Value));

    await Clients.Caller.SendAsync("JoinedRide", new { rideId });
  }

  public async Task LeaveRide(string rideId)
  {
    if (string.IsNullOrWhiteSpace(rideId))
      return;

    await Groups.RemoveFromGroupAsync(
        Context.ConnectionId,
        GroupName(rideId));
  }

  public async Task SendLocation(
      string rideId,
      double latitude,
      double longitude,
      double? accuracyMeters)
  {
    if (string.IsNullOrWhiteSpace(rideId) ||
        !Guid.TryParse(rideId, out var rid))
    {
      throw new HubException("Invalid ride id");
    }

    var userId = GetUserId();

    if (userId == null)
      throw new HubException("Not authenticated");

    // Validate GPS coordinates.
    if (double.IsNaN(latitude) ||
        double.IsInfinity(latitude) ||
        latitude < -90 ||
        latitude > 90)
    {
      throw new HubException("Invalid latitude");
    }

    if (double.IsNaN(longitude) ||
        double.IsInfinity(longitude) ||
        longitude < -180 ||
        longitude > 180)
    {
      throw new HubException("Invalid longitude");
    }

    if (accuracyMeters.HasValue &&
        (double.IsNaN(accuracyMeters.Value) ||
         double.IsInfinity(accuracyMeters.Value) ||
         accuracyMeters.Value < 0))
    {
      throw new HubException("Invalid location accuracy");
    }

    // SECURITY: Only actual ride participants can share ride location.
    var isParticipant = await IsRideParticipantAsync(rid, userId.Value);

    if (!isParticipant)
      throw new HubException("You are not a participant of this ride");

    // Add connection only after authorization succeeds.
    await Groups.AddToGroupAsync(
        Context.ConnectionId,
        GroupName(rid));

    var payload = new
    {
      rideId,
      userId = userId.Value.ToString(),
      role = GetRole(),
      latitude,
      longitude,
      accuracyMeters,
      at = DateTime.UtcNow
    };

    await Clients.OthersInGroup(GroupName(rid))
        .SendAsync("ReceiveLocation", payload);

    try
    {
      var loc = await _db.UserLocations
          .FirstOrDefaultAsync(x =>
              x.UserId == userId.Value &&
              x.IsCurrent);

      if (loc != null)
      {
        loc.Latitude = (decimal)latitude;
        loc.Longitude = (decimal)longitude;

        var atProp = loc.GetType().GetProperty("RecordedAt");
        atProp?.SetValue(loc, DateTime.UtcNow);

        await _db.SaveChangesAsync();
      }
    }
    catch
    {
      // Preserve existing behavior: GPS persistence failure
      // must not interrupt the realtime location broadcast.
    }
  }

  public override Task OnDisconnectedAsync(Exception? exception)
  {
    return base.OnDisconnectedAsync(exception);
  }
}
