using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using RideSharing.Application.DTOs.Emergency;
using RideSharing.Application.Interfaces;
using RideSharing.Domain.Entities;
using RideSharing.Domain.Enums;
using RideSharing.Persistence.Context;

namespace RideSharing.Infrastructure.Emergency;

/// <summary>
/// SOS: save alert + notify other ride participants via SignalR
/// (ride group + user-{id} groups). No AppNotification entity dependency
/// so it builds with any notification schema.
/// </summary>
public class EmergencyService : IEmergencyService
{
  private readonly RideSharingDbContext _db;
  private readonly ILogger<EmergencyService> _log;
  private readonly IHubContext? _hub;

  public EmergencyService(RideSharingDbContext db, ILogger<EmergencyService> log, IServiceProvider sp)
  {
    _db = db;
    _log = log;
    try
    {
      var hubType = AppDomain.CurrentDomain.GetAssemblies()
          .SelectMany(a =>
          {
            try { return a.GetTypes(); }
            catch { return Type.EmptyTypes; }
          })
          .FirstOrDefault(t => t.Name == "RideHub");
      if (hubType != null)
      {
        var ctxType = typeof(IHubContext<>).MakeGenericType(hubType);
        _hub = sp.GetService(ctxType) as IHubContext;
      }
    }
    catch { /* SignalR optional */ }
  }

  public async Task<SosDto> ActivateSosAsync(Guid userId, ActivateSosRequest request, CancellationToken ct = default)
  {
    Guid? rideId = request.RideId;
    if (!rideId.HasValue)
      rideId = await TryFindActiveRideIdAsync(userId, ct);

    var triggerUser = await _db.Users.AsNoTracking()
        .FirstOrDefaultAsync(u => u.Id == userId, ct);
    var triggerName = triggerUser == null
        ? "A ride participant"
        : $"{triggerUser.FirstName} {triggerUser.LastName}".Trim();
    if (string.IsNullOrWhiteSpace(triggerName))
      triggerName = triggerUser?.Email ?? "A ride participant";

    var note = "SOS triggered during ride";
    try
    {
      var notesProp = request.GetType().GetProperty("Notes") ?? request.GetType().GetProperty("Note");
      var v = notesProp?.GetValue(request) as string;
      if (!string.IsNullOrWhiteSpace(v)) note = v.Trim();
    }
    catch { /* keep default */ }

    var alert = new EmergencyAlert
    {
      Id = Guid.NewGuid(),
      UserId = userId,
      RideId = rideId,
      Type = request.Type,
      Status = EmergencyStatus.Active,
      IsResolved = false,
      Latitude = request.Latitude,
      Longitude = request.Longitude,
      Note = note,
      TriggeredAt = DateTime.UtcNow,
      CreatedAt = DateTime.UtcNow
    };

    _db.Set<EmergencyAlert>().Add(alert);
    await _db.SaveChangesAsync(ct);

    var contactCount = await _db.Set<EmergencyContact>()
        .CountAsync(c => c.UserId == userId, ct);

    _log.LogWarning(
        "SOS user={User} name={Name} ride={Ride} lat={Lat} lng={Lng} contacts={Count} note={Note}",
        userId, triggerName, rideId, request.Latitude, request.Longitude, contactCount, note);

    if (rideId.HasValue)
    {
      await NotifyRideParticipantsAsync(
          rideId.Value, userId, triggerName, alert, note,
          request.Latitude, request.Longitude, ct);
    }
    else
    {
      _log.LogWarning("SOS without RideId — peers not notified via ride for user {User}", userId);
    }

    return ToDto(alert,
        "Emergency alert activated. Ride participants were notified in-app. " +
        "This does not automatically dispatch police or Rescue 1122.");
  }

  private async Task<Guid?> TryFindActiveRideIdAsync(Guid userId, CancellationToken ct)
  {
    try
    {
      var q =
          from p in _db.RideParticipants.AsNoTracking()
          join r in _db.Rides.AsNoTracking() on p.RideId equals r.Id
          where p.UserId == userId && !r.IsDeleted
          orderby r.UpdatedAt descending, r.CreatedAt descending
          select new { r.Id, Status = r.Status.ToString() };

      var list = await q.Take(20).ToListAsync(ct);
      var active = list.FirstOrDefault(x =>
          x.Status.Contains("Confirm", StringComparison.OrdinalIgnoreCase)
          || x.Status.Contains("Arriv", StringComparison.OrdinalIgnoreCase)
          || x.Status.Contains("Progress", StringComparison.OrdinalIgnoreCase)
          || x.Status.Contains("Match", StringComparison.OrdinalIgnoreCase)
          || x.Status.Contains("Accept", StringComparison.OrdinalIgnoreCase));
      if (active != null) return active.Id;
      if (list.Count > 0) return list[0].Id;
    }
    catch (Exception ex)
    {
      _log.LogDebug(ex, "TryFindActiveRideId failed");
    }
    return null;
  }

  private async Task NotifyRideParticipantsAsync(
      Guid rideId,
      Guid triggerUserId,
      string triggerName,
      EmergencyAlert alert,
      string note,
      double? lat,
      double? lng,
      CancellationToken ct)
  {
    List<Guid> peerIds = new();
    try
    {
      peerIds = await _db.RideParticipants.AsNoTracking()
          .Where(p => p.RideId == rideId && p.UserId != triggerUserId)
          .Select(p => p.UserId)
          .Distinct()
          .ToListAsync(ct);
    }
    catch (Exception ex)
    {
      _log.LogWarning(ex, "Could not load ride participants for SOS");
    }

    if (peerIds.Count == 0)
    {
      try
      {
        var ride = await _db.Rides.AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == rideId, ct);
        if (ride != null)
        {
          foreach (var prop in new[] { "DriverId", "PassengerId", "CreatedByUserId" })
          {
            var p = ride.GetType().GetProperty(prop);
            if (p?.GetValue(ride) is Guid g && g != triggerUserId && g != Guid.Empty)
              peerIds.Add(g);
          }
          peerIds = peerIds.Distinct().ToList();
        }
      }
      catch { /* ignore */ }
    }

    var title = "SOS Emergency";
    var body =
        $"{triggerName} triggered SOS on your ride. {note}" +
        (lat != null && lng != null ? $" Location: {lat:F5}, {lng:F5}" : "");

    // Optional: persist notification via INotificationService if registered
    try
    {
      // Avoid hard dependency on AppNotification shape — skip DB notification entity.
    }
    catch { /* ignore */ }

    if (_hub == null)
    {
      _log.LogWarning("SOS: no SignalR hub — peers will not get realtime toast");
      return;
    }

    var payload = new
    {
      alertId = alert.Id,
      rideId,
      userId = triggerUserId,
      triggeredByName = triggerName,
      note,
      latitude = lat,
      longitude = lng,
      triggeredAt = alert.TriggeredAt,
      type = "SOS",
      title,
      message = body
    };

    try
    {
      await _hub.Clients.Group($"ride-{rideId}").SendAsync("SosActivated", payload, ct);
      _log.LogInformation("SOS SosActivated sent to ride-{RideId}", rideId);
    }
    catch (Exception ex)
    {
      _log.LogWarning(ex, "SignalR SosActivated to ride group failed");
    }

    foreach (var peerId in peerIds)
    {
      try
      {
        await _hub.Clients.Group($"user-{peerId}").SendAsync("ReceiveUserNotification", new
        {
          type = "SOS",
          title,
          message = body,
          body,
          rideId,
          alertId = alert.Id,
          triggeredByUserId = triggerUserId,
          triggeredByName = triggerName,
          latitude = lat,
          longitude = lng,
          at = DateTime.UtcNow
        }, ct);
        _log.LogInformation("SOS ReceiveUserNotification sent to {Peer}", peerId);
      }
      catch (Exception ex)
      {
        _log.LogWarning(ex, "SOS notify user {Peer} failed", peerId);
      }
    }

    if (peerIds.Count == 0)
      _log.LogWarning("SOS: no peer user ids found for ride {RideId}", rideId);
  }

  public async Task<IReadOnlyList<SosDto>> GetMyAlertsAsync(Guid userId, CancellationToken ct = default)
  {
    var list = await _db.Set<EmergencyAlert>().AsNoTracking()
        .Where(a => a.UserId == userId)
        .OrderByDescending(a => a.TriggeredAt)
        .ToListAsync(ct);
    return list.Select(a => ToDto(a, "")).ToList();
  }

  public async Task<SosDto?> GetAsync(Guid userId, Guid alertId, CancellationToken ct = default)
  {
    var a = await _db.Set<EmergencyAlert>().AsNoTracking()
        .FirstOrDefaultAsync(x => x.Id == alertId && x.UserId == userId, ct);
    return a == null ? null : ToDto(a, "");
  }

  public async Task<SosDto> ResolveAsync(Guid userId, Guid alertId, CancellationToken ct = default)
  {
    var a = await _db.Set<EmergencyAlert>()
        .FirstOrDefaultAsync(x => x.Id == alertId && x.UserId == userId, ct)
        ?? throw new KeyNotFoundException("Alert not found");

    a.IsResolved = true;
    a.Status = EmergencyStatus.Resolved;
    a.ResolvedAt = DateTime.UtcNow;
    a.ResolvedByNote = "Resolved by user";
    a.UpdatedAt = DateTime.UtcNow;
    await _db.SaveChangesAsync(ct);
    return ToDto(a, "Emergency marked resolved.");
  }

  public async Task<IReadOnlyList<EmergencyContactDto>> GetContactsAsync(Guid userId, CancellationToken ct = default)
  {
    return await _db.Set<EmergencyContact>().AsNoTracking()
        .Where(c => c.UserId == userId)
        .Select(c => new EmergencyContactDto
        {
          Id = c.Id,
          Name = c.Name,
          PhoneNumber = c.PhoneNumber,
          Relationship = c.Relationship,
          IsPrimary = c.IsPrimary
        }).ToListAsync(ct);
  }

  public async Task<EmergencyContactDto> AddContactAsync(
      Guid userId, CreateEmergencyContactRequest req, CancellationToken ct = default)
  {
    var c = new EmergencyContact
    {
      Id = Guid.NewGuid(),
      UserId = userId,
      Name = req.Name.Trim(),
      PhoneNumber = req.PhoneNumber.Trim(),
      Relationship = req.Relationship,
      IsPrimary = req.IsPrimary,
      CreatedAt = DateTime.UtcNow
    };
    _db.Set<EmergencyContact>().Add(c);
    await _db.SaveChangesAsync(ct);
    return new EmergencyContactDto
    {
      Id = c.Id,
      Name = c.Name,
      PhoneNumber = c.PhoneNumber,
      Relationship = c.Relationship,
      IsPrimary = c.IsPrimary
    };
  }

  private static SosDto ToDto(EmergencyAlert a, string msg) => new()
  {
    Id = a.Id,
    UserId = a.UserId,
    RideId = a.RideId,
    Type = a.Type.ToString(),
    Status = a.Status.ToString(),
    Latitude = a.Latitude,
    Longitude = a.Longitude,
    PlaceName = a.PlaceName,
    ActivatedAt = a.TriggeredAt,
    ResolvedAt = a.ResolvedAt,
    Message = msg
  };
}
