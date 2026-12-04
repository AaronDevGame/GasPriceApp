using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BackendServer.Migrations
{
    /// <inheritdoc />
    public partial class AddStationPriceReports : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "station_price_evidence",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    reporter_player_id = table.Column<long>(type: "bigint", nullable: true),
                    content_type = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    uploaded_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_station_price_evidence", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "station_price_reports",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    station_id = table.Column<string>(type: "character varying(48)", maxLength: 48, nullable: false),
                    reporter_player_id = table.Column<long>(type: "bigint", nullable: true),
                    submitted_by_admin = table.Column<bool>(type: "boolean", nullable: false),
                    observed_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    submitted_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    reviewed_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    evidence_id = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_station_price_reports", x => x.id);
                    table.ForeignKey(
                        name: "FK_station_price_reports_station_price_evidence_evidence_id",
                        column: x => x.evidence_id,
                        principalTable: "station_price_evidence",
                        principalColumn: "id");
                });

            migrationBuilder.CreateTable(
                name: "station_reported_prices",
                columns: table => new
                {
                    report_id = table.Column<Guid>(type: "uuid", nullable: false),
                    fuel_grade = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    price_per_liter = table.Column<decimal>(type: "numeric(8,2)", precision: 8, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_station_reported_prices", x => new { x.report_id, x.fuel_grade });
                    table.ForeignKey(
                        name: "FK_station_reported_prices_station_price_reports_report_id",
                        column: x => x.report_id,
                        principalTable: "station_price_reports",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_station_price_reports_evidence_id",
                table: "station_price_reports",
                column: "evidence_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_station_price_reports_station_id_status_observed_at",
                table: "station_price_reports",
                columns: new[] { "station_id", "status", "observed_at" });

            migrationBuilder.CreateIndex(
                name: "IX_station_price_reports_status_submitted_at",
                table: "station_price_reports",
                columns: new[] { "status", "submitted_at" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "station_reported_prices");

            migrationBuilder.DropTable(
                name: "station_price_reports");

            migrationBuilder.DropTable(
                name: "station_price_evidence");
        }
    }
}
