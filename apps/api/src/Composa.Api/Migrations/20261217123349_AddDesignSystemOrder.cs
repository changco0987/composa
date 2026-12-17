using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Composa.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddDesignSystemOrder : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "DesignSystemOrders",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    DesignSystemId = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    Position = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DesignSystemOrders", x => new { x.UserId, x.DesignSystemId });
                    table.ForeignKey(
                        name: "FK_DesignSystemOrders_DesignSystems_DesignSystemId",
                        column: x => x.DesignSystemId,
                        principalTable: "DesignSystems",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_DesignSystemOrders_DesignSystemId",
                table: "DesignSystemOrders",
                column: "DesignSystemId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "DesignSystemOrders");
        }
    }
}
