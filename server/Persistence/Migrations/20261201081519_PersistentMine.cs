using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Aether.Api.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PersistentMine : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "HarvestVersion",
                table: "Buildings",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ProductionCursor",
                table: "Buildings",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "CrystalWallets",
                columns: table => new
                {
                    PlayerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Balance = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CrystalWallets", x => x.PlayerId);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CrystalWallets");

            migrationBuilder.DropColumn(
                name: "HarvestVersion",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "ProductionCursor",
                table: "Buildings");
        }
    }
}
