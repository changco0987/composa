using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Composa.Api.Migrations
{
    /// <inheritdoc />
    public partial class ArchiveDesignSystems : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "ArchivedAt",
                table: "DesignSystems",
                type: "datetime(6)",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ArchivedAt",
                table: "DesignSystems");
        }
    }
}
