using System.Text.Json.Serialization;

public class ApiResponse<T>
{
    public int Code { get ; set;}  = 200;
    public string? Message { get; set; } = "Success";
    public string? InstanceId {get; set; } = ""; 

    public DateTime Date {get; set; } = DateTime.UtcNow;

    public T? Data {get; set;} 
    public ApiError? Error {get; set;}
}

public sealed class PingResponse : ApiResponse<object>
{
    public string ProcessingTime { get; init; } = "0.00ms";
}

public class ApiError
{
    public string Error {get; set;} = "";
    public string? Detail {get; set;} = "";

}

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum TokenType
{
    Guest,
    Email,
    Gmail,
    AppleId
}

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum ServerStatus
{
    Stopped,
    Running
}

public class ServerState
{
    public string ServerName { get; set; } = "";
    public ServerStatus Status { get; set; } = ServerStatus.Stopped;
    public string Version { get; set; } = APIVersion.Version;

    // Current session: UTC timestamp of when the server was last started; null while stopped.
    public DateTime? StartedAt { get; set; }

    // Lifecycle history
    public DateTime? LastStartedAt { get; set; }
    public DateTime? LastStoppedAt { get; set; }
    public int RestartCount { get; set; }

    // Cumulative uptime of all completed sessions, in seconds.
    // A field (not a property) so it stays out of the JSON response.
    public double AccumulatedUptimeSeconds;

    // How long the server has been active in the current session; null while stopped.
    public double? UptimeSeconds =>
        StartedAt is null ? null : (DateTime.UtcNow - StartedAt.Value).TotalSeconds;

    public string? Uptime =>
        StartedAt is null ? null : FormatUptime(DateTime.UtcNow - StartedAt.Value);

    // Total uptime across all sessions, including the current one.
    public double TotalUptimeSeconds =>
        AccumulatedUptimeSeconds + (UptimeSeconds ?? 0);

    public string TotalUptime =>
        FormatUptime(TimeSpan.FromSeconds(TotalUptimeSeconds));

    private static string FormatUptime(TimeSpan t) =>
        $"{(int)t.TotalDays}d {t.Hours}h {t.Minutes}m {t.Seconds}s";
}

public record HealthState
{
    public string ServerName { get; init; } = "";
    public string Status { get; init; } = "healthy";
    public string Version { get; init; } = APIVersion.Version;
}

public record ApiInfo 
{
    public string DeveloperName {get; init; } = "";
    public string ContactEmail {get; init; } = "";
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
    public string CopyrightNotice {get; init; } = "";
    public string Version {get; init; } = APIVersion.Version;
}

public static class ApiRoutes
{
    public const string Ping = "/ping";
    public const string Health = "/health";
    public const string Status = "/status";
    public const string Info = "/info";
    public const string Routes = "/routes";

    public const string AuthStatus = "/auth/status";
    public const string AuthGuestLogin = "/auth/guest/login";
    public const string BrowserAuthRoot = "/auth/browser";
    public const string BrowserCsrf = BrowserAuthRoot + "/csrf";
    public const string BrowserStatus = BrowserAuthRoot + "/status";
    public const string BrowserGuestLogin = BrowserAuthRoot + "/guest/login";
    public const string BrowserLogout = BrowserAuthRoot + "/logout";
    public const string AuthLogout = "/auth/logout";

    public const string PlayerProfile = "/player/profile";
    public const string AiChat = "/ai/chat";
    public const string AiFuelPrices = "/ai/fuel-prices";
    public const string FuelPrices = "/fuel-prices";
    public const string StationPriceReports = FuelPrices + "/reports";
    public const string StationPriceReportOcr = StationPriceReports + "/ocr";
    public const string CurrentStationPrices = StationPriceReports + "/current";
    public const string AdminStationPriceReports = "/admin" + StationPriceReports;
    public const string AdminStationPriceReportOcr = AdminStationPriceReports + "/ocr";
    public const string AdminStationPriceReport = AdminStationPriceReports + "/{reportId:guid}";
    public const string AdminStationPriceEvidence = AdminStationPriceReports + "/evidence/{evidenceId:guid}";
    public const string FuelNews = "/fuel-news";
    public const string FuelAdvice = "/fuel-advice";
    public const string Mcp = "/mcp";
    public const string McpMetadata = "/.well-known/oauth-protected-resource/mcp";
    public const string FuelNewsLatest = "/fuel-news/latest";
    public const string FuelNewsDetail = "/fuel-news/{id}";
    public const string FuelNewsSubscription = "/fuel-news/subscription";
    public const string AdminFuelNews = "/admin/fuel-news";
    public const string AdminFuelNewsImport = AdminFuelNews + "/import";
    public const string AdminFuelNewsRevisions = AdminFuelNews + "/{id}/revisions";
    public const string FeaturedFuelPrices = "/fuel-prices/featured";
    public const string FuelPriceHistory = "/fuel-prices/history";
    public const string FuelPriceAdjustments = "/fuel-prices/adjustments";
    public const string DoeFuelPrices = "/fuel-prices/doe";
    public const string FuelMapGeographyPrefix = "/fuel-prices/map/geography";
    public const string FuelMapIndex = FuelMapGeographyPrefix + "/index";
    public const string FuelMapBoundary = FuelMapGeographyPrefix + "/{version}/{fileId}";
    public const string FuelMapPrices = "/fuel-prices/map/prices";
    public const string DoeFuelPricesBrowse = "/fuel-prices/doe/browse";

    public const string AdminServerStatus = "/admin/server/status";
    public const string AdminServerStart = "/admin/server/start";
    public const string AdminServerStop = "/admin/server/stop";
    public const string AdminServerRestart = "/admin/server/restart";
    public const string AdminRoutes = "/admin/routes";
    public const string AdminChangelog = "/admin/changelog";
    public const string AdminFuelPriceAdjustmentsImport = "/admin/fuel-prices/adjustments/import";
    public const string AdminFuelPriceAdjustmentsImportExtracted = AdminFuelPriceAdjustmentsImport + "/extracted";
    public const string AdminFuelPriceAdjustmentsImportJob = "/admin/fuel-prices/adjustments/import/jobs/{jobId}";
    public const string AdminDoeFuelPricesBenchmark = "/admin/fuel-prices/doe/benchmark";
    public const string AdminDoeFuelPricesBenchmarkJob = "/admin/fuel-prices/doe/benchmark/jobs/{jobId}";
    public const string AdminDoeFuelPricesImport = "/admin/fuel-prices/doe/import";
    public const string AdminDoeFuelPricesImportExtracted = "/admin/fuel-prices/doe/import/extracted";
    public const string AdminDoeExtractedReports = AdminDoeFuelPricesImportExtracted + "/reports";
    public const string AdminDoeExtractedJob = AdminDoeFuelPricesImportExtracted + "/jobs/{jobId}";
    public const string AdminDoeFuelPricesImportJobs = "/admin/fuel-prices/doe/import/jobs";
    public const string AdminDoeFuelPricesImportJob = "/admin/fuel-prices/doe/import/jobs/{jobId}";
    public const string AdminDoeFuelPricesHistory = "/admin/fuel-prices/doe/history";

    public const string LegacyAdminStart = "/admin/start";
    public const string LegacyAdminStop = "/admin/stop";
    public const string LegacyAdminRestart = "/admin/restart";
}

public static class RouteRegistry
{
    public static readonly RouteInfo[] Public =
    {
        new(ApiRoutes.Ping, "GET"),
        new(ApiRoutes.Health, "GET"),
        new(ApiRoutes.Status, "GET"),
        new(ApiRoutes.Info, "GET"),
        new(ApiRoutes.Routes, "GET"),
        new(ApiRoutes.AuthStatus, "GET"),
        new(ApiRoutes.AuthGuestLogin, "POST"),
        new(ApiRoutes.AuthLogout, "POST"),
        new(ApiRoutes.BrowserCsrf, "GET"),
        new(ApiRoutes.BrowserStatus, "GET"),
        new(ApiRoutes.BrowserGuestLogin, "POST"),
        new(ApiRoutes.BrowserLogout, "POST"),
        new(ApiRoutes.PlayerProfile, "PATCH"),
        new(ApiRoutes.AiChat, "POST"),
        new(ApiRoutes.AiFuelPrices, "POST"),
        new(ApiRoutes.FuelPrices, "GET"),
        new(ApiRoutes.StationPriceReports, "POST"),
        new(ApiRoutes.StationPriceReportOcr, "POST"),
        new(ApiRoutes.CurrentStationPrices, "GET"),
        new(ApiRoutes.FuelNews, "GET"),
        new(ApiRoutes.FuelAdvice, "GET"),
        new(ApiRoutes.Mcp, "POST"),
        new(ApiRoutes.McpMetadata, "GET"),
        new(ApiRoutes.FuelNewsLatest, "GET"),
        new(ApiRoutes.FuelNewsDetail, "GET"),
        new(ApiRoutes.FuelNewsSubscription, "GET"),
        new(ApiRoutes.FuelNewsSubscription, "PUT"),
        new(ApiRoutes.FuelNewsSubscription, "DELETE"),
        new(ApiRoutes.FeaturedFuelPrices, "GET"),
        new(ApiRoutes.FuelPriceHistory, "GET"),
        new(ApiRoutes.FuelPriceAdjustments, "GET"),
        new(ApiRoutes.DoeFuelPrices, "GET"),
        new(ApiRoutes.DoeFuelPricesBrowse, "GET"),
        new(ApiRoutes.FuelMapIndex, "GET"),
        new(ApiRoutes.FuelMapBoundary, "GET"),
        new(ApiRoutes.FuelMapPrices, "POST"),
    };

    public static readonly RouteInfo[] Admin =
    {
        new(ApiRoutes.AdminRoutes, "GET"),
        new(ApiRoutes.AdminFuelNewsImport, "POST"),
        new(ApiRoutes.AdminFuelNewsRevisions, "GET"),
        new(ApiRoutes.AdminChangelog, "GET"),
        new(ApiRoutes.AdminFuelPriceAdjustmentsImport, "POST"),
        new(ApiRoutes.AdminFuelPriceAdjustmentsImportExtracted, "POST"),
        new(ApiRoutes.AdminFuelPriceAdjustmentsImportJob, "GET"),
        new(ApiRoutes.AdminStationPriceReports, "POST"),
        new(ApiRoutes.AdminStationPriceReports, "GET"),
        new(ApiRoutes.AdminStationPriceReportOcr, "POST"),
        new(ApiRoutes.AdminStationPriceReport, "PATCH"),
        new(ApiRoutes.AdminStationPriceEvidence, "GET"),
        new(ApiRoutes.AdminDoeFuelPricesBenchmark, "POST"),
        new(ApiRoutes.AdminDoeFuelPricesBenchmarkJob, "GET"),
        new(ApiRoutes.AdminDoeFuelPricesImport, "POST"),
        new(ApiRoutes.AdminDoeFuelPricesImportJobs, "POST"),
        new(ApiRoutes.AdminDoeFuelPricesImportExtracted, "POST"),
        new(ApiRoutes.AdminDoeExtractedReports, "GET"),
        new(ApiRoutes.AdminDoeExtractedJob, "GET"),
        new(ApiRoutes.AdminDoeFuelPricesImportJob, "GET"),
        new(ApiRoutes.AdminDoeFuelPricesHistory, "GET"),
        new(ApiRoutes.AdminServerStatus, "GET"),
        new(ApiRoutes.AdminServerStart, "POST"),
        new(ApiRoutes.AdminServerStop, "POST"),
        new(ApiRoutes.AdminServerRestart, "POST"),
        new(ApiRoutes.LegacyAdminStart, "POST", true),
        new(ApiRoutes.LegacyAdminStop, "POST", true),
        new(ApiRoutes.LegacyAdminRestart, "POST", true),
    };
}

public record RouteInfo(string Route, string Method, bool IsLegacy = false);

public static class APIVersion
{
    public const string Version = "1.19.0";
}
