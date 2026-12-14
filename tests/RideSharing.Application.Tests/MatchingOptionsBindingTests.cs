
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using RideSharing.Application.Options;
using Xunit;

namespace RideSharing.Application.Tests;

public class MatchingOptionsBindingTests
{
  [Fact]
  public void Matching_configuration_binds_values_correctly()
  {
    // Arrange
    var settings = new Dictionary<string, string?>
    {
      ["Matching:RouteCorridorRadiusKm"] = "5",
      ["Matching:MaxDestinationDistanceKm"] = "12",
      ["Matching:TimeToleranceMinutes"] = "15",
      ["Matching:LiveGpsMaxAgeMinutes"] = "15",
      ["Matching:LiveGpsMatchRadiusKm"] = "6",
      ["Matching:ShareDestRadiusKm"] = "3.0",
      ["Matching:SharePickupCorridorKm"] = "3.0",
      ["Matching:RequireSharingEnabledForJoin"] = "true",
      ["Matching:RequireVerifiedForWomenOnly"] = "false",
      ["Matching:IdleMaxDriveMinutes"] = "10",
      ["Matching:IdleMinDriveMinutes"] = "0",
      ["Matching:IdleCoarseMaxKm"] = "15"
    };

    var configuration = new ConfigurationBuilder()
        .AddInMemoryCollection(settings)
        .Build();

    var services = new ServiceCollection();

    services.Configure<MatchingOptions>(
        configuration.GetSection(MatchingOptions.SectionName));

    using var provider = services.BuildServiceProvider();

    // Act
    var options = provider
        .GetRequiredService<IOptions<MatchingOptions>>()
        .Value;

    // Assert
    Assert.Equal(5, options.RouteCorridorRadiusKm);
    Assert.Equal(12, options.MaxDestinationDistanceKm);
    Assert.Equal(15, options.TimeToleranceMinutes);

    Assert.Equal(15, options.LiveGpsMaxAgeMinutes);
    Assert.Equal(6, options.LiveGpsMatchRadiusKm);

    Assert.Equal(3.0, options.ShareDestRadiusKm);
    Assert.Equal(3.0, options.SharePickupCorridorKm);
    Assert.True(options.RequireSharingEnabledForJoin);

    Assert.False(options.RequireVerifiedForWomenOnly);

    Assert.Equal(10, options.IdleMaxDriveMinutes);
    Assert.Equal(0, options.IdleMinDriveMinutes);
    Assert.Equal(15, options.IdleCoarseMaxKm);
  }
}
