using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

public sealed record FuelMapRange(decimal MinPrice, decimal MaxPrice, string Currency = "PHP", string Unit = "liter");
public sealed record FuelMapCompanyPrice(string OilCompany, string FuelGrade, decimal MinPricePerLiter, decimal MaxPricePerLiter)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DoePreviousPrice? PreviousPrice { get; init; }
}
public sealed record FuelMapCityPrices(string CityId, string Scope, string Status, string GasolineGrade,
    FuelMapRange? Gasoline, FuelMapRange? Diesel, DateOnly? WeekStart, DateOnly? WeekEnd,
    DateOnly? MonitoringStart, DateOnly? MonitoringEnd, string[] SourceUrls, DateTime? FetchedAtUtc,
    DateTime ExpiresAtUtc)
{
    public string PriceKind { get; init; } = "unavailable";
    public bool IsOutdated { get; init; }
    public DateOnly? AsOf { get; init; }
    public FuelMapRange? Gasoline95 { get; init; }
    public FuelMapRange? ReportedGasoline { get; init; }
    public FuelMapRange? ReportedGasoline95 { get; init; }
    public FuelMapRange? ReportedDiesel { get; init; }
    public FuelMapAdjustment[] Adjustments { get; init; } = [];
    public FuelMapCompanyPrice[] EstimatedCompanyPrices { get; init; } = [];
}
public sealed record FuelMapPriceFeed(string BoundaryVersion, string GasolineGrade, string DieselGrade,
    DateTime GeneratedAtUtc, DateTime ExpiresAtUtc, string FreshnessPolicy, IReadOnlyList<FuelMapCityPrices> Items);

public sealed class FuelMapPriceService(AppDbContext db, FuelMapGeography geography, TimeProvider clock)
{
    public const string GasolineGrade = "RON 91";
    public const string Gasoline95Grade = "RON 95";
    public const string DieselGrade = "DIESEL";
    public const int MaxCities = 2000;
    public const string FreshnessPolicy = "doe-reported-or-confirmed-estimate-30-days-v2";

    public async Task<FuelMapPriceFeed> ReadAsync(IReadOnlyList<string> cityIds, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var today = PhilippineDate(now);
        // One bounded, no-tracking query for candidate province keys and three exact grades.
        // Geography.Resolve also checks actual province/name identity; no province fallback.
        var keys = cityIds.Select(id => geography.Cities[id])
            .SelectMany(city => DoeLocationMatcher.ProvinceKeyCandidates(
                city.RegionId == "1300000000" ? "Metro Manila" : city.GroupName))
            .ToHashSet(StringComparer.Ordinal);
        if (keys.Any(key => key.Contains("MAGUINDANAO", StringComparison.Ordinal))) keys.UnionWith(DoeLocationMatcher.ProvinceKeyCandidates("Maguindanao"));
        var rows = await db.DoeFuelPrices.AsNoTracking().Where(row => keys.Contains(row.ProvinceKey) &&
            (row.FuelGrade == GasolineGrade || row.FuelGrade == Gasoline95Grade || row.FuelGrade == DieselGrade) &&
            (row.City != "" || row.CityKey != "") && row.WeekStart <= today && row.WeekEnd >= today.AddDays(-30))
            .ToListAsync(cancellationToken);
        var from = today.AddDays(-37);
        var notices = await db.FuelAdjustments.AsNoTracking().Where(row =>
            row.EffectiveDatePhilippines >= from && row.EffectiveDatePhilippines <= today.AddDays(1))
            .ToArrayAsync(cancellationToken);
        var news = await db.FuelNews.AsNoTracking().Where(row => row.Category == "adjustment" &&
            row.Status == "confirmed" && row.SupersededById == null && row.UpdatedAtUtc >= FuelMapEstimates.StartUtc(from))
            .ToArrayAsync(cancellationToken);
        return BuildFeed(cityIds, rows, geography, now, FuelMapEstimates.Evidence(notices, news, now));
    }

    public static FuelMapPriceFeed BuildFeed(IReadOnlyList<string> cityIds, IEnumerable<DoeFuelPrice> rows,
        FuelMapGeography geography, DateTime now, FuelMapAdjustment[]? adjustments = null)
    {
        var today = PhilippineDate(now);
        var wanted = cityIds.ToHashSet(StringComparer.Ordinal);
        adjustments ??= [];
        var eligible = rows.Where(row => row.WeekStart <= today && row.WeekEnd >= today.AddDays(-30) &&
                row.WeekEnd >= row.WeekStart && row.WeekEnd <= row.WeekStart.AddDays(7) &&
                row.FetchedAtUtc <= now && row.MinPricePerLiter > 0 && row.MaxPricePerLiter >= row.MinPricePerLiter &&
                row.MaxPricePerLiter <= 999999.99m &&
                row.FuelGrade is GasolineGrade or Gasoline95Grade or DieselGrade && !string.IsNullOrWhiteSpace(row.OilCompany) &&
                Uri.TryCreate(row.SourceUrl, UriKind.Absolute, out var uri) && FuelAdjustmentImporter.IsAllowedPdfUrl(uri))
            .Select(row => (Row: row, City: geography.Resolve(row)))
            .Where(item => item.City is not null && wanted.Contains(item.City.Id))
            .GroupBy(item => item.City!.Id).ToDictionary(group => group.Key, group => group.Select(item => item.Row).ToArray());
        var items = cityIds.Select(id =>
        {
            // Re-evaluate at Philippine midnight and at confirmed effective-time boundaries.
            var expiry = new[] { now.AddHours(6), FuelMapEstimates.StartUtc(today.AddDays(1)) }
                .Concat(adjustments.Where(item => item.EffectiveAtUtc > now).Select(item => item.EffectiveAtUtc)).Min();
            if (!eligible.TryGetValue(id, out var candidates))
                return new FuelMapCityPrices(id, "city", "unavailable", GasolineGrade, null, null,
                    null, null, null, null, [], null, expiry);
            // Choose a complete report identity; never mix source reports or reporting periods.
            var report = candidates.GroupBy(row => new { row.WeekStart, row.WeekEnd, row.SourceUrl, row.ReportId })
                .OrderByDescending(group => group.Key.WeekStart).ThenByDescending(group => group.Key.WeekEnd)
                .ThenByDescending(group => group.Max(row => row.FetchedAtUtc))
                .ThenBy(group => group.Key.SourceUrl, StringComparer.Ordinal).First();
            var selected = report.GroupBy(row => DoeLocationMatcher.Normalize(row.OilCompany) + "|" + row.FuelGrade)
                .Select(group => group.OrderByDescending(row => row.FetchedAtUtc)
                    .ThenByDescending(row => row.Id).First()).ToArray();
            FuelMapRange? Range(DoeFuelPrice[] source, string grade)
            {
                var values = source.Where(row => row.FuelGrade == grade).ToArray();
                return values.Length == 0 ? null : new(values.Min(row => row.MinPricePerLiter), values.Max(row => row.MaxPricePerLiter));
            }
            var reportedGasoline = Range(selected, GasolineGrade);
            var reportedGasoline95 = Range(selected, Gasoline95Grade);
            var reportedDiesel = Range(selected, DieselGrade);
            var estimate = FuelMapEstimates.Estimate(selected, adjustments, today, now);
            var gasoline = estimate.HasValue ? Range(estimate.Value.Rows, GasolineGrade) : reportedGasoline;
            var diesel = estimate.HasValue ? Range(estimate.Value.Rows, DieselGrade) : reportedDiesel;
            var eligibleUntil = FuelMapEstimates.StartUtc(report.Key.WeekEnd.AddDays(31));
            expiry = new[] { expiry, eligibleUntil }.Min();
            DateOnly? Common(Func<DoeFuelPrice, DateOnly?> field)
            {
                var values = selected.Select(field).Distinct().ToArray();
                return values.Length == 1 ? values[0] : null;
            }
            return new FuelMapCityPrices(id, "city", gasoline is not null && diesel is not null ? "available" : "partial",
                GasolineGrade, gasoline, diesel, report.Key.WeekStart, report.Key.WeekEnd,
                Common(row => row.MonitoringStart), Common(row => row.MonitoringEnd),
                [report.Key.SourceUrl], selected.Max(row => row.FetchedAtUtc), expiry)
            {
                PriceKind = estimate.HasValue ? "estimated" : "doe_reported",
                IsOutdated = !estimate.HasValue && report.Key.WeekEnd < today.AddDays(-7),
                AsOf = estimate.HasValue ? today : report.Key.WeekEnd,
                Gasoline95 = estimate.HasValue ? Range(estimate.Value.Rows, Gasoline95Grade) : reportedGasoline95,
                ReportedGasoline95 = reportedGasoline95,
                ReportedGasoline = reportedGasoline, ReportedDiesel = reportedDiesel,
                Adjustments = estimate?.Applied ?? [],
                // Estimate preserves the order of the selected DOE rows.
                EstimatedCompanyPrices = estimate?.Rows.Zip(selected, (row, original) => new FuelMapCompanyPrice(
                    row.OilCompany, row.FuelGrade, row.MinPricePerLiter, row.MaxPricePerLiter)
                {
                    PreviousPrice = new(original.MinPricePerLiter, original.MaxPricePerLiter,
                        row.MinPricePerLiter - original.MinPricePerLiter)
                }).ToArray() ?? []
            };
        }).ToArray();
        return new(FuelMapGeography.Version, GasolineGrade, DieselGrade, now,
            items.Min(item => item.ExpiresAtUtc), FreshnessPolicy, items);
    }

    private static DateOnly PhilippineDate(DateTime now) => DateOnly.FromDateTime(
        TimeZoneInfo.ConvertTimeFromUtc(now, TimeZoneInfo.FindSystemTimeZoneById("Asia/Manila")));
}
