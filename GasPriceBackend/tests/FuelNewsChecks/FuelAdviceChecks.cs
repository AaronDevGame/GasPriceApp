using System.Text.Json;
using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

internal static class FuelAdviceChecks
{
    public static async Task RunHttpValidationAsync()
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions
        {
            Args = ["--hostBuilder:reloadConfigOnChange=false"],
            ContentRootPath = Path.GetFullPath("GasPriceBackend")
        });
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        // Invalid requests must return before any database access. Never use configured application credentials.
        builder.Services.AddDbContext<AppDbContext>(o => o.UseNpgsql(
            "Host=127.0.0.1;Port=1;Database=advice_validation_fixture;Username=fixture;Timeout=1"));
        builder.Services.AddSingleton<TimeProvider>(TimeProvider.System);
        builder.Services.AddScoped<FuelAdviceService>();
        await using var app = builder.Build();
        app.MapFuelAdviceEndpoints("advice-validation-fixture");
        await app.StartAsync();
        try
        {
            var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single();
            using var http = new HttpClient { BaseAddress = new Uri(address) };
            foreach (var query in new[] { "", "?fuelType=", "?fuelType=petrol", "?fuelType=Gasoline",
                "?fuelType=gasoline&fuelType=diesel", "?fuelType=gasoline&unknown=1",
                "?fuelType=gasoline&oilCompany=", "?fuelType=gasoline&oilCompany=%20Shell",
                "?fuelType=gasoline&oilCompany=%0aShell", "?fuelType=gasoline&oilCompany=A&oilCompany=B",
                "?fuelType=gasoline&oilCompany=" + new string('a', 101) })
            {
                using var response = await http.GetAsync(ApiRoutes.FuelAdvice + query);
                if (response.StatusCode != HttpStatusCode.BadRequest || response.Headers.CacheControl?.NoStore != true)
                    throw new InvalidOperationException("Invalid advice query was not rejected with no-store: " + query);
                using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                if (json.RootElement.GetProperty("code").GetInt32() != 400)
                    throw new InvalidOperationException("Missing shared error envelope");
            }
            Console.WriteLine("PASS fuel advice HTTP parameter validation and no-store/error envelope checks");
        }
        finally { await app.StopAsync(); }
    }

    public static void Run()
    {
        // November 10, 06:00 in the Philippines. These are fixtures, not real price figures.
        var effective = new DateTime(2026, 11, 9, 22, 0, 0, DateTimeKind.Utc);
        var date = new DateOnly(2026, 11, 10);
        var rollback = new FuelAdviceEvidence("confirmed", date, effective, -2, -2, null,
            Guid.NewGuid(), null, ["https://example.com/fixture"], effective.AddDays(20));
        FuelAdviceResponse Advice(DateTime now, params FuelAdviceEvidence[] rows) =>
            FuelAdviceCalculator.Calculate("gasoline", null, now, rows);
        void Check(bool condition, string description)
        {
            if (!condition) throw new InvalidOperationException(description);
        }
        Check(Advice(effective.AddTicks(-1), rollback).Status == FuelAdviceStatus.Wait, "Rollback before boundary");
        var applied = Advice(effective, rollback);
        Check(applied.Status == FuelAdviceStatus.GasNow && applied.Reason == "rollback_effective", "Rollback at exact boundary");
        Check(applied.ValidUntilUtc == effective.AddDays(7), "Hard seven-day validity");
        Check(Advice(effective.AddDays(7), rollback).Status == FuelAdviceStatus.Unknown, "Old rollback expires at boundary");
        Check(Advice(effective, rollback with { ValidUntilUtc = effective }).Status == FuelAdviceStatus.Unknown, "Article expiry boundary");
        var increase = rollback with { MinChangePerLiter = 2, MaxChangePerLiter = 2 };
        Check(Advice(effective.AddMinutes(-1), increase).Status == FuelAdviceStatus.GasNow, "Increase upcoming");
        Check(Advice(effective, increase).Status == FuelAdviceStatus.Neutral, "Increase effective");
        Check(Advice(effective, rollback with { MinChangePerLiter = 0, MaxChangePerLiter = 0 }).Status == FuelAdviceStatus.Neutral,
            "Zero adjustment");
        var forecast = rollback with { ConfirmationStatus = "forecast", MinChangePerLiter = -3 };
        var onlyForecast = Advice(effective.AddHours(-1), forecast);
        Check(onlyForecast.Status == FuelAdviceStatus.Unknown && onlyForecast.Forecast is not null &&
            onlyForecast.ValidUntilUtc == effective, "Forecast never gives confirmed advice and expires at effective time");
        Check(Advice(effective, forecast).Forecast is null, "Past forecast is not upcoming");
        Check(Advice(effective).Reason == "no_confirmed_adjustment", "Empty evidence");
        Check(Advice(effective, rollback, increase).Reason == "conflicting_adjustments", "Conflicting amounts");
        Check(Advice(effective, rollback, rollback with { EffectiveAtUtc = effective.AddHours(1) }).Status == FuelAdviceStatus.Unknown,
            "Conflicting exact effective times");
        var dateOnly = rollback with { EffectiveAtUtc = null };
        var start = FuelAdviceCalculator.StartUtc(date);
        Check(Advice(start.AddTicks(-1), dateOnly).Status == FuelAdviceStatus.Wait, "Date-only before PH midnight");
        Check(Advice(start.AddTicks(-1), dateOnly).ValidUntilUtc == effective, "Date-only advice ends at default 6 AM PH");
        Check(Advice(start, dateOnly).Status == FuelAdviceStatus.Wait, "Date-only at PH midnight is still upcoming");
        Check(Advice(effective.AddTicks(-1), dateOnly).Status == FuelAdviceStatus.Wait, "Default rollback before 6 AM PH");
        var defaultApplied = Advice(effective, dateOnly);
        Check(defaultApplied.Status == FuelAdviceStatus.GasNow && defaultApplied.Evidence[0].EffectiveAtUtc == effective &&
            defaultApplied.Evidence[0].IsEffectiveTimeDefaulted, "Default rollback at 6 AM PH with provenance");
        Check(defaultApplied.ValidUntilUtc == effective.AddDays(7), "Default time also controls expiration");
        Check(Advice(start.AddDays(1), dateOnly).Status == FuelAdviceStatus.GasNow, "Date-only after PH date");
        Check(Advice(effective, rollback, dateOnly).Status == FuelAdviceStatus.GasNow, "Matching explicit and fallback times agree");
        var evening = rollback with { EffectiveAtUtc = start.AddHours(20) };
        var explicitAdvice = Advice(effective, evening, dateOnly);
        Check(explicitAdvice.Status == FuelAdviceStatus.Wait && explicitAdvice.Evidence.All(e =>
            e.EffectiveAtUtc == evening.EffectiveAtUtc && !e.IsEffectiveTimeDefaulted), "Explicit 8 PM overrides default 6 AM");
        Check(Advice(start.AddHours(20), evening, dateOnly).Status == FuelAdviceStatus.GasNow, "Explicit 8 PM exact boundary");
        var dateOnlyIncrease = increase with { EffectiveAtUtc = null };
        Check(Advice(effective.AddTicks(-1), dateOnlyIncrease).Status == FuelAdviceStatus.GasNow &&
            Advice(effective, dateOnlyIncrease).Status == FuelAdviceStatus.Neutral, "Default increase boundary");
        var wednesday = dateOnly with { EffectiveDatePhilippines = date.AddDays(1) };
        Check(Advice(effective.AddDays(1), wednesday).Status == FuelAdviceStatus.GasNow &&
            Advice(effective.AddDays(1), wednesday).Evidence[0].EffectiveDatePhilippines == date.AddDays(1),
            "Preserve non-Tuesday announcement date");
        Check(!applied.Evidence[0].IsEffectiveTimeDefaulted, "Explicit time is not marked defaulted");
        Check(Advice(effective, forecast with { EffectiveAtUtc = null }).Status == FuelAdviceStatus.Unknown,
            "Default time does not confirm a forecast");
        var next = increase with { EffectiveDatePhilippines = date.AddDays(2), EffectiveAtUtc = effective.AddDays(2) };
        Check(Advice(effective, rollback, next).Reason == "increase_upcoming", "Upcoming event replaces prior event");
        var later = next with { EffectiveDatePhilippines = date.AddDays(3), EffectiveAtUtc = effective.AddDays(3),
            MinChangePerLiter = -2, MaxChangePerLiter = -2 };
        Check(Advice(effective, rollback, next, later).Reason == "increase_upcoming", "Nearest upcoming event wins");
        Check(Advice(effective.AddDays(3), rollback, next, later).Reason == "rollback_effective", "Latest applied event wins");
        Check(Advice(effective.AddDays(3), rollback, next with { ValidUntilUtc = effective.AddDays(3) }).Status == FuelAdviceStatus.Unknown,
            "Expired newer event must not revive an older rollback");
        Check(Advice(effective, rollback, forecast with { EffectiveDatePhilippines = date.AddDays(1), EffectiveAtUtc = effective.AddDays(1) })
            .Status == FuelAdviceStatus.GasNow, "Forecast context does not override confirmed advice");
        var json = JsonSerializer.Serialize(applied, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Check(JsonDocument.Parse(json).RootElement.GetProperty("status").GetString() == "gas_now", "Stable snake-case JSON enum");
        Check(RouteRegistry.Public.Any(r => r.Route == ApiRoutes.FuelAdvice && r.Method == "GET"), "Route registry");
        var companyAnnouncements = new[]
        {
            rollback with { OilCompany = "Shell" },
            rollback with { OilCompany = "Seaoil" }
        };
        var companyAdvice = FuelAdviceCalculator.Calculate("gasoline", null, effective.AddHours(-1), companyAnnouncements);
        Check(companyAdvice.Reason == "rollback_upcoming" && companyAdvice.Evidence.Count == 2,
            "Matching company announcements produce unfiltered advice with both companies retained");
        var nationwideAdvice = FuelAdviceCalculator.Calculate("gasoline", null, effective.AddHours(-1),
            [.. companyAnnouncements, rollback]);
        Check(nationwideAdvice.Evidence.Count == 1 && nationwideAdvice.Evidence[0].OilCompany is null,
            "Active nationwide confirmation takes precedence on the same date");

        var companyRollback = rollback with { OilCompany = "Fixture Company", NewsId = null, AdjustmentId = 1 };
        var current = FuelAdviceCalculator.CurrentAdjustments(effective, [companyRollback, forecast]);
        Check(current.Count == 1 && current[0].OilCompany == "Fixture Company" && current[0].MinChangePerLiter == -2,
            "Current DOE context retains company scope and excludes forecasts");
        Check(FuelAdviceCalculator.CurrentAdjustments(effective, [companyRollback, next])[0].ValidUntilUtc == next.EffectiveAtUtc,
            "Current context expires when a newer confirmed adjustment takes effect");
        Check(FuelAdviceCalculator.CurrentAdjustments(effective.AddTicks(-1), [companyRollback]).Count == 0,
            "Upcoming decrease is not current");
        Check(FuelAdviceCalculator.CurrentAdjustments(effective.AddDays(7), [companyRollback]).Count == 0,
            "Current context expires after seven days");
        var earlierCompany = companyRollback with { OilCompany = "Earlier Company",
            EffectiveAtUtc = effective.AddHours(-6).AddMinutes(1), AdjustmentId = 2 };
        var nearExpiry = effective.AddDays(7).AddHours(-2);
        var earlyReports = FuelAdviceCalculator.CurrentAdjustments(nearExpiry, [earlierCompany, companyRollback]);
        Check(earlyReports.Count == 2 && earlyReports.All(e => e.ValidUntilUtc == effective.AddDays(7)),
            "Early DOE adjustment remains eligible until the usual weekly rollover");
        Check(Advice(nearExpiry, earlierCompany).Reason == "rollback_effective" &&
              Advice(effective.AddDays(7), earlierCompany).Reason == "no_confirmed_adjustment",
            "Company advice uses the same rollover and expires at 6 AM");
        var replacement = next with { EffectiveDatePhilippines = date.AddDays(7), EffectiveAtUtc = nearExpiry.AddMinutes(1) };
        var beforeReplacement = FuelAdviceCalculator.CurrentAdjustments(nearExpiry, [earlierCompany, companyRollback, replacement]);
        Check(beforeReplacement.Count == 2 && beforeReplacement.All(e => e.ValidUntilUtc == replacement.EffectiveAtUtc),
            "New confirmed adjustment can supersede the rollover earlier");
        var expiredEarlierCompany = earlierCompany with { ValidUntilUtc = nearExpiry };
        Check(FuelAdviceCalculator.CurrentAdjustments(nearExpiry, [expiredEarlierCompany, companyRollback])
            .Single().OilCompany == "Fixture Company", "An earlier source expiry still applies independently");
        Check(FuelAdviceCalculator.CurrentAdjustments(nearExpiry, [companyRollback,
            expiredEarlierCompany with { MinChangePerLiter = 1, MaxChangePerLiter = 1 }]).Count == 0,
            "An expired conflicting report still blocks reassurance for that date");
        var currentIncrease = FuelAdviceCalculator.CurrentAdjustments(effective.AddDays(2), [companyRollback, next]);
        Check(currentIncrease.Count == 1 && currentIncrease[0].MinChangePerLiter > 0,
            "Latest applied increase replaces prior decrease context");
        Check(FuelAdviceCalculator.CurrentAdjustments(effective.AddDays(2),
            [companyRollback, next with { ValidUntilUtc = effective.AddDays(2) }]).Count == 0,
            "Expired newer context blocks older rollback");
        Check(FuelAdviceCalculator.CurrentAdjustments(effective, [companyRollback, increase]).Count == 2,
            "Mixed company directions retained for consumer validation");
        Check(FuelAdviceCalculator.CurrentAdjustments(effective, [dateOnly])[0].IsEffectiveTimeDefaulted,
            "Current context uses the six AM date-only default");
        Console.WriteLine("PASS fuel advice timing, expiry, forecasts, conflicts, event priority, JSON and route checks");
    }
}
