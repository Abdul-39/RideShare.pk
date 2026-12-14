namespace RideSharing.Application.Options;

public class MatchingOptions
{
  public const string SectionName = "Matching";

  public double RouteCorridorRadiusKm { get; set; } = 5.0;
  public double MaxPickupDistanceKm { get; set; } = 3.0;
  public double MaxDropoffDistanceKm { get; set; } = 3.0;
  public double MaxDestinationDistanceKm { get; set; } = 12.0;
  public double MaxDetourKm { get; set; } = 15.0;
  public double MaxDetourPercentage { get; set; } = 50.0;
  public int TimeToleranceMinutes { get; set; } = 15;
  public bool RequireVerifiedForWomenOnly { get; set; } = false;
  public double MinDirectionCosine { get; set; } = 0.2;

  public double WeightCorridorProximity { get; set; } = 0.35;
  public double WeightDestination { get; set; } = 0.2;
  public double WeightDirection { get; set; } = 0.15;
  public double WeightTime { get; set; } = 0.2;
  public double WeightDetour { get; set; } = 0.1;
  public double WeightVerification { get; set; } = 0.1;
  public double WeightCapacity { get; set; } = 0.1;
  public double WeightPreference { get; set; } = 0.05;

  // S1 live GPS
  public int LiveGpsMaxAgeMinutes { get; set; } = 15;
  public double LiveGpsMatchRadiusKm { get; set; } = 6.0;
  public int IdleMaxDriveMinutes { get; set; } = 10;
  public int IdleMinDriveMinutes { get; set; } = 0;
  public double IdleCoarseMaxKm { get; set; } = 15.0;

  // ========== Sharing Phase S2 ==========
  /// <summary>2nd passenger destination must be within this of locked trip dest (km).</summary>
  public double ShareDestRadiusKm { get; set; } = 1.0;

  /// <summary>2nd passenger pickup must be within this of locked driver route corridor (km).</summary>
  public double SharePickupCorridorKm { get; set; } = 3.0;

  /// <summary>If true, only drivers with IsSharingEnabled get 2nd-passenger matches while locked.</summary>
  public bool RequireSharingEnabledForJoin { get; set; } = true;
}
