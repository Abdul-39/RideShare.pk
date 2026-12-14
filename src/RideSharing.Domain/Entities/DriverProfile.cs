using RideSharing.Domain.Common;
using RideSharing.Domain.Enums;

namespace RideSharing.Domain.Entities;

public class DriverProfile : BaseEntity
{
  public Guid UserId { get; set; }
  public User User { get; set; } = null!;

  public string? LicenseNumber { get; set; }
  public DateOnly? LicenseExpiryDate { get; set; }
  public int YearsOfExperience { get; set; }
  public VerificationStatus VerificationStatus { get; set; } = VerificationStatus.Pending;

  /// <summary>Driver is online / accepting work.</summary>
  public bool IsAvailable { get; set; } = true;

  /// <summary>
  /// Sharing Phase S1/S2: when true, driver accepts shared rides
  /// (2nd passenger on locked destination corridor).
  /// </summary>
  public bool IsSharingEnabled { get; set; } = true;

  public string? Notes { get; set; }
}
