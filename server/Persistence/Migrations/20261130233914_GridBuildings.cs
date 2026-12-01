using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Aether.Api.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class GridBuildings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Les sauvegardes à huit emplacements fixes n'ont pas de position sur la grille.
            migrationBuilder.Sql("DELETE FROM \"Buildings\";");

            migrationBuilder.DropPrimaryKey(
                name: "PK_Buildings",
                table: "Buildings");

            migrationBuilder.AlterColumn<string>(
                name: "SlotId",
                table: "Buildings",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true,
                oldClrType: typeof(string),
                oldType: "character varying(16)",
                oldMaxLength: 16);

            migrationBuilder.AddColumn<Guid>(
                name: "Id",
                table: "Buildings",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"));

            migrationBuilder.AddColumn<double>(
                name: "Angle",
                table: "Buildings",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<double>(
                name: "FootAngle",
                table: "Buildings",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<double>(
                name: "FootX",
                table: "Buildings",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<double>(
                name: "FootZ",
                table: "Buildings",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<double>(
                name: "HalfDepth",
                table: "Buildings",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<double>(
                name: "HalfWidth",
                table: "Buildings",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<double>(
                name: "X",
                table: "Buildings",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<double>(
                name: "Y",
                table: "Buildings",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<double>(
                name: "Z",
                table: "Buildings",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddPrimaryKey(
                name: "PK_Buildings",
                table: "Buildings",
                column: "Id");

            migrationBuilder.CreateIndex(
                name: "IX_Buildings_PlayerId",
                table: "Buildings",
                column: "PlayerId");

            migrationBuilder.CreateIndex(
                name: "IX_Buildings_PlayerId_SlotId",
                table: "Buildings",
                columns: new[] { "PlayerId", "SlotId" },
                unique: true,
                filter: "\"SlotId\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_Buildings",
                table: "Buildings");

            migrationBuilder.DropIndex(
                name: "IX_Buildings_PlayerId",
                table: "Buildings");

            migrationBuilder.DropIndex(
                name: "IX_Buildings_PlayerId_SlotId",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "Id",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "Angle",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "FootAngle",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "FootX",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "FootZ",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "HalfDepth",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "HalfWidth",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "X",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "Y",
                table: "Buildings");

            migrationBuilder.DropColumn(
                name: "Z",
                table: "Buildings");

            migrationBuilder.AlterColumn<string>(
                name: "SlotId",
                table: "Buildings",
                type: "character varying(16)",
                maxLength: 16,
                nullable: false,
                defaultValue: "",
                oldClrType: typeof(string),
                oldType: "character varying(16)",
                oldMaxLength: 16,
                oldNullable: true);

            migrationBuilder.AddPrimaryKey(
                name: "PK_Buildings",
                table: "Buildings",
                columns: new[] { "PlayerId", "SlotId" });
        }
    }
}
