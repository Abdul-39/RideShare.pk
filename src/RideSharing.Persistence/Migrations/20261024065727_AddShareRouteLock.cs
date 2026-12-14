using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RideSharing.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddShareRouteLock : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsRouteLocked",
                table: "Rides",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "LockedDestAddress",
                table: "Rides",
                type: "nvarchar(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "LockedDestLatitude",
                table: "Rides",
                type: "float(9)",
                precision: 9,
                scale: 6,
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "LockedDestLongitude",
                table: "Rides",
                type: "float(9)",
                precision: 9,
                scale: 6,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "LockedRouteId",
                table: "Rides",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Rides_IsRouteLocked_Status",
                table: "Rides",
                columns: new[] { "IsRouteLocked", "Status" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Rides_IsRouteLocked_Status",
                table: "Rides");

            migrationBuilder.DropColumn(
                name: "IsRouteLocked",
                table: "Rides");

            migrationBuilder.DropColumn(
                name: "LockedDestAddress",
                table: "Rides");

            migrationBuilder.DropColumn(
                name: "LockedDestLatitude",
                table: "Rides");

            migrationBuilder.DropColumn(
                name: "LockedDestLongitude",
                table: "Rides");

            migrationBuilder.DropColumn(
                name: "LockedRouteId",
                table: "Rides");

            migrationBuilder.DropColumn(
                name: "IsSharingEnabled",
                table: "DriverProfiles");
        }
    }
}
