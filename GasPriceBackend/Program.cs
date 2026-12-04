using System.Diagnostics;
using System.Globalization;
using Microsoft.EntityFrameworkCore;


Console.Error.WriteLine("startup: entering program");
var builder = WebApplication.CreateBuilder(args);
Console.Error.WriteLine("startup: builder created");

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(DbConfig.ResolveConnectionString(builder.Configuration)));
builder.Services.AddBrowserAuthentication();
builder.Services.AddFuelNewsMcp(builder.Configuration);
builder.Services.AddSingleton<TimeProvider>(TimeProvider.System);
builder.Services.AddSingleton<FuelNewsNotificationSignal>();
builder.Services.AddScoped<FuelNewsService>();
builder.Services.AddSingleton<FuelMapGeography>();
builder.Services.AddSingleton<StationReportCatalog>();
builder.Services.AddSingleton<StationPriceOcr>();
builder.Services.AddSingleton<StationPricePhotoStorage>();
builder.Services.AddHostedService<StationPricePhotoCleanup>();
builder.Services.AddScoped<FuelMapPriceService>();
builder.Services.AddScoped<FuelAdviceService>();
builder.Services.AddHostedService<FuelNewsNotificationWorker>();
builder.Services.AddHttpClient("fuel-news-push", client =>
{
    client.BaseAddress = new Uri("https://exp.host/--/api/v2/push/");
    client.Timeout = TimeSpan.FromSeconds(10);
}).RemoveAllLoggers(); // Never log device tokens or push access credentials.
builder.Services.AddSingleton<FuelAdjustmentBackfill>();
builder.Services.AddHostedService(provider => provider.GetRequiredService<FuelAdjustmentBackfill>());
builder.Services.AddSingleton<DoeImportWorker>();
builder.Services.AddHostedService(provider => provider.GetRequiredService<DoeImportWorker>());
var sourcePolicy = new FuelPriceSourcePolicy(builder.Environment);
var websiteCatalog = new FuelPriceWebsiteCatalog(builder.Environment);
if (sourcePolicy.BlockedDomains.Concat(
        websiteCatalog.Sources.Select(source => new Uri(source.Origin).Host))
    .Distinct(StringComparer.OrdinalIgnoreCase).Count() > 100)
    throw new InvalidDataException("Fuel-price web search supports at most 100 blocked domains in total.");
builder.Services.AddSingleton(sourcePolicy);
builder.Services.AddSingleton(websiteCatalog);
builder.Services.AddHttpClient<FuelPriceWebsiteClient>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(8);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("GasPriceApp/1.0 (fuel-price lookup)");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddHttpClient<OpenAiResponsesClient>(client =>
{
    client.BaseAddress = new Uri("https://api.openai.com/");
    client.Timeout = TimeSpan.FromSeconds(45);
});
builder.Services.AddHttpClient<FuelAdjustmentImporter>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(20);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("GasPriceApp/1.0 (DOE adjustment import)");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddHttpClient("fuel-adjustment-openai", client =>
{
    client.BaseAddress = new Uri("https://api.openai.com/");
    client.Timeout = TimeSpan.FromSeconds(90);
});
builder.Services.AddHttpClient<DoeFuelPriceImporter>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(20);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("GasPriceApp/1.0 (DOE pump price import)");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddHttpClient("doe-pump-price-openai", client =>
{
    client.BaseAddress = new Uri("https://api.openai.com/");
    client.Timeout = TimeSpan.FromMinutes(5);
});
builder.Services.AddHttpClient<GeoapifyReverseGeocodingClient>(client =>
{
    client.BaseAddress = new Uri("https://api.geoapify.com/");
    client.Timeout = TimeSpan.FromSeconds(10);
}).RemoveAllLoggers(); // Geoapify requires the API key in the query string.

Console.Error.WriteLine("startup: building app");
var app = builder.Build();
Console.Error.WriteLine("startup: app built");
// Fail startup on missing/corrupt packaged map data instead of failing the first map request.
_ = app.Services.GetRequiredService<FuelMapGeography>();

// Apply pending EF Core migrations before accepting requests.
Console.Error.WriteLine("startup: migrating database");
using (var scope = app.Services.CreateScope())
    scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.Migrate();
Console.Error.WriteLine("startup: database migrated");

// Resolve the client address before rate limiting and guest persistence.
app.UseClientIpForwarding(builder.Configuration);

// In-memory state (resets when you restart the app)
var state = new ServerState
{
    ServerName = "AEnlight API Server",
    Status = ServerStatus.Stopped,
};

var health = new HealthState
{
    ServerName = "AEnlight API Server",
    Status = "healthy",
};

var InstanceId = GetInstanceId();

IResult GetServerStatus() => ApiResults.Ok(state, "success", InstanceId);

IResult StartServer()
{
    if (state.Status == ServerStatus.Running)
        return ApiResults.BadRequest("Server already running...", InstanceId, "Current status: running");

    var now = DateTime.UtcNow;
    state.Status = ServerStatus.Running;
    state.StartedAt = now;
    state.LastStartedAt = now;
    return ApiResults.Ok(state, "server is running...", InstanceId);
}

IResult StopServer()
{
    if (state.Status == ServerStatus.Stopped)
        return ApiResults.BadRequest("Server already stopped...", InstanceId);

    var now = DateTime.UtcNow;
    if (state.StartedAt is not null)
        state.AccumulatedUptimeSeconds += (now - state.StartedAt.Value).TotalSeconds;

    state.Status = ServerStatus.Stopped;
    state.StartedAt = null;
    state.LastStoppedAt = now;
    return ApiResults.Ok(state, "server is stopped...", InstanceId);
}

IResult RestartServer()
{
    if (state.Status != ServerStatus.Running)
        return ApiResults.BadRequest("Server is not running...", InstanceId, "Start the server before restarting.");

    var now = DateTime.UtcNow;
    if (state.StartedAt is not null)
        state.AccumulatedUptimeSeconds += (now - state.StartedAt.Value).TotalSeconds;

    state.StartedAt = now;
    state.LastStartedAt = now;
    state.RestartCount++;
    return ApiResults.Ok(state, "server restarted...", InstanceId);
}

var auth = new AuthService();
var pingStartedAtKey = new object();

// Middleware
app.Use(async (context, next) =>
{
    if (context.Request.Path == ApiRoutes.Ping)
        context.Items[pingStartedAtKey] = Stopwatch.GetTimestamp();

    await next();
});
app.UseMiddleware<RateLimitMiddleware>();
app.UseMiddleware<AdminAuthMiddleware>();
app.UseAuthentication();
app.UseFuelNewsMcpBoundary(InstanceId);
app.UseAuthorization();

app.MapGet(ApiRoutes.Ping, (HttpContext context) =>
{
    var startedAt = context.Items.TryGetValue(pingStartedAtKey, out var value) && value is long timestamp
        ? timestamp
        : Stopwatch.GetTimestamp();
    var elapsedMilliseconds = Stopwatch.GetElapsedTime(startedAt).TotalMilliseconds;

    return new PingResponse
    {
        ProcessingTime = $"{elapsedMilliseconds.ToString("F2", CultureInfo.InvariantCulture)}ms"
    };
});
app.MapGet(ApiRoutes.Health, () => ApiResults.Ok(health, "success", InstanceId));
app.MapGet(ApiRoutes.Status, GetServerStatus);
app.MapGet(ApiRoutes.Info, () => ApiResults.Ok(ApiMetadata.Info));
app.MapGet(ApiRoutes.Routes, () => ApiResults.Ok(RouteRegistry.Public, "public_routes", InstanceId));

app.MapAuthEndpoints(auth, InstanceId);
app.MapPlayerProfileEndpoints(auth, InstanceId);
app.MapAiChatEndpoints(auth, InstanceId);
app.MapFuelPriceEndpoints(auth, InstanceId);
app.MapFuelPriceReadEndpoints(auth, InstanceId);
app.MapFeaturedFuelPriceEndpoints(auth, InstanceId);
app.MapFuelAdjustmentEndpoints(auth, InstanceId);
app.MapFuelNewsEndpoints(auth, InstanceId);
app.MapFuelAdviceEndpoints(InstanceId);
app.MapFuelNewsMcp(InstanceId);
app.MapDoeFuelPriceEndpoints(auth, InstanceId);
app.MapDoePriceBrowseEndpoints(auth, InstanceId);
app.MapFuelMapEndpoints(auth, InstanceId);
app.MapStationPriceReportEndpoints(auth, InstanceId);
app.MapDoeImportEndpoints(InstanceId);
app.MapDoeExtractedImportEndpoints(InstanceId);
app.MapDoeBenchmarkEndpoints(InstanceId);

app.MapGet(ApiRoutes.AdminRoutes, () => ApiResults.Ok(RouteRegistry.Admin, "admin_routes", InstanceId));
app.MapAdminChangelogEndpoint();
app.MapGet(ApiRoutes.AdminServerStatus, GetServerStatus);
app.MapPost(ApiRoutes.AdminServerStart, StartServer);
app.MapPost(ApiRoutes.AdminServerStop, StopServer);
app.MapPost(ApiRoutes.AdminServerRestart, RestartServer);

// Compatibility aliases for older admin tools. Prefer /admin/server/* in new clients.
app.MapPost(ApiRoutes.LegacyAdminStart, StartServer);
app.MapPost(ApiRoutes.LegacyAdminStop, StopServer);
app.MapPost(ApiRoutes.LegacyAdminRestart, RestartServer);

app.MapFallback((HttpContext context) => ApiResults.NotFound("The requested endpoint does not exist.", InstanceId, context.Request.Path));


var port = Environment.GetEnvironmentVariable("PORT") ?? "8080";
app.Urls.Add($"http://0.0.0.0:{port}");

Console.Error.WriteLine($"startup: running on {port}");
app.Run();


static string GetInstanceId()
{
    // On Render: unique per running instance
    var renderInstanceId = Environment.GetEnvironmentVariable("RENDER_INSTANCE_ID");
    if (!string.IsNullOrWhiteSpace(renderInstanceId))
        return renderInstanceId;

    // Local fallback
    return Environment.MachineName;
}
