using Microsoft.EntityFrameworkCore;

public sealed class StationPriceReport
{
    public Guid Id { get; set; }
    public string StationId { get; set; } = "";
    public long? ReporterPlayerId { get; set; }
    public bool SubmittedByAdmin { get; set; }
    public DateTime ObservedAt { get; set; }
    public DateTime SubmittedAt { get; set; }
    public string Status { get; set; } = "pending_review";
    public DateTime? ReviewedAt { get; set; }
    public Guid? EvidenceId { get; set; }
    public List<StationReportedPrice> Prices { get; set; } = [];
}

public sealed class StationReportedPrice
{
    public Guid ReportId { get; set; }
    public string FuelGrade { get; set; } = "";
    public decimal PricePerLiter { get; set; }
}

public sealed class StationPriceEvidence
{
    public Guid Id { get; set; }
    public long? ReporterPlayerId { get; set; }
    public string ContentType { get; set; } = "";
    public DateTime UploadedAt { get; set; }
}

internal static class StationPriceReportModel
{
    public static void Configure(ModelBuilder model)
    {
        model.Entity<StationPriceReport>(e =>
        {
            e.ToTable("station_price_reports");
            e.HasKey(r => r.Id);
            e.Property(r => r.Id).HasColumnName("id");
            e.Property(r => r.StationId).HasColumnName("station_id").HasMaxLength(48);
            e.Property(r => r.ReporterPlayerId).HasColumnName("reporter_player_id");
            e.Property(r => r.SubmittedByAdmin).HasColumnName("submitted_by_admin");
            e.Property(r => r.ObservedAt).HasColumnName("observed_at");
            e.Property(r => r.SubmittedAt).HasColumnName("submitted_at");
            e.Property(r => r.Status).HasColumnName("status").HasMaxLength(16);
            e.Property(r => r.ReviewedAt).HasColumnName("reviewed_at");
            e.Property(r => r.EvidenceId).HasColumnName("evidence_id");
            e.HasIndex(r => new { r.StationId, r.Status, r.ObservedAt });
            e.HasIndex(r => new { r.Status, r.SubmittedAt });
            e.HasIndex(r => r.EvidenceId).IsUnique();
            e.HasOne<StationPriceEvidence>().WithMany().HasForeignKey(r => r.EvidenceId);
            e.HasMany(r => r.Prices).WithOne().HasForeignKey(p => p.ReportId);
        });
        model.Entity<StationReportedPrice>(e =>
        {
            e.ToTable("station_reported_prices");
            e.HasKey(p => new { p.ReportId, p.FuelGrade });
            e.Property(p => p.ReportId).HasColumnName("report_id");
            e.Property(p => p.FuelGrade).HasColumnName("fuel_grade").HasMaxLength(16);
            e.Property(p => p.PricePerLiter).HasColumnName("price_per_liter").HasPrecision(8, 2);
        });
        model.Entity<StationPriceEvidence>(e =>
        {
            e.ToTable("station_price_evidence");
            e.HasKey(p => p.Id);
            e.Property(p => p.Id).HasColumnName("id");
            e.Property(p => p.ReporterPlayerId).HasColumnName("reporter_player_id");
            e.Property(p => p.ContentType).HasColumnName("content_type").HasMaxLength(24);
            e.Property(p => p.UploadedAt).HasColumnName("uploaded_at");
        });
    }
}
