using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Aether.Api.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddPlayerSave : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Saves",
                columns: table => new
                {
                    PlayerId = table.Column<Guid>(type: "uuid", nullable: false),
                    PublicId = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: true),
                    Level = table.Column<int>(type: "integer", nullable: false),
                    Data = table.Column<string>(type: "text", nullable: false),
                    Stamp = table.Column<long>(type: "bigint", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Saves", x => x.PlayerId);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Saves_PublicId",
                table: "Saves",
                column: "PublicId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Saves_UpdatedAt",
                table: "Saves",
                column: "UpdatedAt");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Saves");
        }
    }
}
