using System.Text.Json;
using Amazon.Runtime;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using Npgsql;

public static class StationPriceReportEndpoints
{
    private const string Pending = "pending_review";
    private const string Approved = "approved";
    private const string Rejected = "rejected";

    public static void MapStationPriceReportEndpoints(this WebApplication app, AuthService auth, string instanceId)
    {
        app.MapPost(ApiRoutes.StationPriceReports, async (HttpContext context, AppDbContext db, StationReportCatalog catalog) =>
        {
            var (guest, error) = await Authenticate(context, db, auth, instanceId);
            return error ?? await Submit(context, db, catalog, guest!.PlayerId, instanceId);
        });
        app.MapPost(ApiRoutes.StationPriceReportOcr, async (HttpContext context, AppDbContext db, StationPriceOcr ocr, StationPricePhotoStorage storage) =>
        {
            var (guest, error) = await Authenticate(context, db, auth, instanceId);
            return error ?? await Upload(context, db, ocr, storage, guest!.PlayerId, instanceId);
        });
        app.MapGet(ApiRoutes.CurrentStationPrices, (HttpContext context, AppDbContext db, StationReportCatalog catalog) =>
            Current(context, db, catalog, instanceId));
        app.MapPost(ApiRoutes.AdminStationPriceReports, (HttpContext context, AppDbContext db, StationReportCatalog catalog) =>
            Submit(context, db, catalog, null, instanceId));
        app.MapPost(ApiRoutes.AdminStationPriceReportOcr, (HttpContext context, AppDbContext db, StationPriceOcr ocr, StationPricePhotoStorage storage) =>
            Upload(context, db, ocr, storage, null, instanceId));
        app.MapGet(ApiRoutes.AdminStationPriceReports, (HttpContext context, AppDbContext db, StationReportCatalog catalog) =>
            List(context, db, catalog, instanceId));
        app.MapPatch(ApiRoutes.AdminStationPriceReport, (Guid reportId, HttpContext context, AppDbContext db) =>
            Review(reportId, context, db, instanceId));
        app.MapGet(ApiRoutes.AdminStationPriceEvidence, (Guid evidenceId, HttpContext context, AppDbContext db, StationPricePhotoStorage storage) =>
            ReadPhoto(evidenceId, context, db, storage, instanceId));
    }

    private static async Task<(Guest?, IResult?)> Authenticate(HttpContext context, AppDbContext db, AuthService auth, string instanceId)
    {
        var result = await PlayerAuthentication.AuthenticateAsync(context.Request, db, auth);
        if (result.IsValid) return (result.Guest, null);
        return (null, result.IsBadRequest
            ? ApiResults.BadRequest(result.Error, instanceId)
            : ApiResults.Unauthorized(result.Error, instanceId));
    }

    private static async Task<IResult> Submit(
        HttpContext context, AppDbContext db, StationReportCatalog catalog, long? playerId, string instanceId)
    {
        context.Response.Headers.CacheControl = "no-store";
        var cancel = context.RequestAborted;
        var input = await ReadJson<StationReportInput>(context);
        var now = DateTime.UtcNow;
        if (input is null || input.StationId is null || !catalog.Contains(input.StationId) ||
            input.ObservedAt is not { } observedAt || observedAt.UtcDateTime > now.AddMinutes(5) ||
            observedAt.UtcDateTime < now.AddDays(-90) ||
            input.Prices is not { Length: >= 1 and <= 3 } prices ||
            prices.Any(p => p is null || !StationPriceInput.ValidGrade(p.FuelGrade) || !StationPriceInput.ValidPrice(p.PricePerLiter)) ||
            prices.Select(p => p!.FuelGrade).Distinct().Count() != prices.Length ||
            input.SubmissionId == Guid.Empty || input.EvidenceId == Guid.Empty)
            return ApiResults.BadRequest("invalid_station_price_report", instanceId,
                "Use a valid station, a recent observation time, and one price per fuel grade in PHP per liter.");

        // PostgreSQL timestamps retain microsecond precision.
        var observedUtc = observedAt.UtcDateTime.AddTicks(-(observedAt.Ticks % 10));

        async Task<IResult?> Existing()
        {
            if (input.SubmissionId is not { } id) return null;
            var found = await db.StationPriceReports.AsNoTracking().Include(r => r.Prices)
                .SingleOrDefaultAsync(r => r.Id == id, cancel);
            if (found is null) return null;
            return found.ReporterPlayerId == playerId && found.StationId == input.StationId &&
                found.EvidenceId == input.EvidenceId && found.ObservedAt == observedUtc &&
                found.Prices.Count == prices.Length &&
                prices.All(p => found.Prices.Any(x => x.FuelGrade == p!.FuelGrade && x.PricePerLiter == p.PricePerLiter))
                ? ApiResults.Ok(Receipt(found), "fuel_price_report_exists", instanceId)
                : ApiResults.BadRequest("invalid_submission_id", instanceId);
        }

        if (await Existing() is { } existing) return existing;

        if (input.EvidenceId is { } evidenceId &&
            !await db.StationPriceEvidence.AsNoTracking().AnyAsync(x => x.Id == evidenceId &&
                x.ReporterPlayerId == playerId && x.UploadedAt >= now.AddHours(-24), cancel))
            return ApiResults.BadRequest("invalid_price_evidence", instanceId);

        var report = new StationPriceReport
        {
            Id = input.SubmissionId ?? Guid.NewGuid(),
            StationId = input.StationId,
            ReporterPlayerId = playerId,
            SubmittedByAdmin = playerId is null,
            ObservedAt = observedUtc,
            SubmittedAt = now,
            Status = playerId is null ? Approved : Pending,
            ReviewedAt = playerId is null ? now : null,
            EvidenceId = input.EvidenceId,
            Prices = prices.Select(p => new StationReportedPrice
            {
                FuelGrade = p!.FuelGrade!,
                PricePerLiter = p.PricePerLiter,
            }).ToList(),
        };
        db.StationPriceReports.Add(report);
        try
        {
            await db.SaveChangesAsync(cancel);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return await Existing() ?? ApiResults.BadRequest("price_evidence_already_used", instanceId);
        }

        return Results.Json(new ApiResponse<object>
        {
            Code = StatusCodes.Status201Created,
            InstanceId = instanceId,
            Message = "fuel_price_report_created",
            Data = Receipt(report),
        }, statusCode: StatusCodes.Status201Created);
    }

    private static object Receipt(StationPriceReport report) => new
    {
        reportId = report.Id, report.StationId, report.ObservedAt, report.Status, report.SubmittedByAdmin,
    };

    private static async Task<IResult> Upload(
        HttpContext context, AppDbContext db, StationPriceOcr ocr, StationPricePhotoStorage storage, long? playerId, string instanceId)
    {
        context.Response.Headers.CacheControl = "no-store";
        var request = context.Request;
        var cancel = context.RequestAborted;
        if (!request.HasFormContentType ||
            !request.ContentType!.StartsWith("multipart/form-data", StringComparison.OrdinalIgnoreCase))
            return ApiResults.BadRequest("expected_multipart_image", instanceId);

        const int maximumRequestBytes = StationPriceOcr.MaximumBytes + 32 * 1024;
        if (!LimitBody(context, maximumRequestBytes))
            return ApiResults.BadRequest("price_photo_too_large", instanceId);

        IFormCollection form;
        try
        {
            form = await request.ReadFormAsync(cancel);
        }
        catch (Exception error) when (error is InvalidDataException or BadHttpRequestException)
        {
            return ApiResults.BadRequest("invalid_price_photo", instanceId);
        }

        if (form.Count != 0 || form.Files.Count != 1 || form.Files.GetFile("image") is not { Length: > 0 } file ||
            file.Length > StationPriceOcr.MaximumBytes)
            return ApiResults.BadRequest("invalid_price_photo", instanceId,
                "Send one image file up to 8 MB.");

        using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, cancel);
        var image = buffer.ToArray();
        if (StationPriceOcr.MediaType(image) is not { } contentType)
            return ApiResults.BadRequest("unsupported_price_photo", instanceId, "Use a JPEG, PNG, or WebP image.");

        var text = await ocr.RecognizeAsync(image, cancel);
        if (text is null)
            return ApiResults.ServiceUnavailable("price_ocr_unavailable", instanceId,
                "Photo reading is temporarily unavailable. Enter the price manually or try again.");

        var id = Guid.NewGuid();
        try
        {
            await storage.SaveAsync(id, image, contentType, cancel);
        }
        catch (Exception error) when (error is AmazonServiceException or IOException or UnauthorizedAccessException)
        {
            return ApiResults.ServiceUnavailable("price_photo_storage_unavailable", instanceId);
        }

        db.StationPriceEvidence.Add(new StationPriceEvidence
        {
            Id = id, ReporterPlayerId = playerId, ContentType = contentType, UploadedAt = DateTime.UtcNow,
        });
        // Complete the metadata write once the object exists, even if the uploader disconnects.
        await db.SaveChangesAsync(CancellationToken.None);
        return ApiResults.Ok(new { evidenceId = id, suggestedPrices = StationOcrPrices.Read(text) },
            "fuel_price_photo_read", instanceId);
    }

    private static async Task<IResult> Current(HttpContext context, AppDbContext db, StationReportCatalog catalog, string instanceId)
    {
        var stationIds = context.Request.Query["stationId"].ToArray();
        if (stationIds.Length is < 1 or > 30 || stationIds.Any(id => id is null || !catalog.Contains(id)))
            return ApiResults.BadRequest("invalid_station_id", instanceId);
        var rows = await db.StationPriceReports.AsNoTracking()
            .Where(r => r.Status == Approved && stationIds.Contains(r.StationId))
            .SelectMany(r => r.Prices.Select(p => new
            {
                r.StationId, p.FuelGrade, p.PricePerLiter, r.ObservedAt, r.SubmittedByAdmin, r.Id, r.SubmittedAt,
            }))
            .GroupBy(p => new { p.StationId, p.FuelGrade })
            .Select(g => g.OrderByDescending(p => p.ObservedAt).ThenByDescending(p => p.SubmittedAt)
                .ThenByDescending(p => p.Id).First())
            .ToListAsync(context.RequestAborted);
        return ApiResults.Ok(rows.Select(p => new
        {
            p.StationId, p.FuelGrade, p.PricePerLiter, p.ObservedAt,
            source = p.SubmittedByAdmin ? "admin" : "community",
        }), "station_prices", instanceId);
    }

    private static async Task<IResult> List(HttpContext context, AppDbContext db, StationReportCatalog catalog, string instanceId)
    {
        context.Response.Headers.CacheControl = "no-store";
        var query = context.Request.Query;
        var status = query["status"].ToString();
        if (status.Length == 0) status = Pending;
        var offset = 0;
        var stationId = query["stationId"].ToString();
        if (status is not (Pending or Approved or Rejected) ||
            (stationId.Length > 0 && !catalog.Contains(stationId)) ||
            (query.ContainsKey("offset") && (!int.TryParse(query["offset"], out offset) || offset < 0)))
            return ApiResults.BadRequest("invalid_report_filter", instanceId);

        const int pageSize = 50;
        var reports = db.StationPriceReports.AsNoTracking().Include(r => r.Prices).Where(r => r.Status == status);
        if (stationId.Length > 0) reports = reports.Where(r => r.StationId == stationId);
        var rows = await reports.OrderByDescending(r => r.SubmittedAt).ThenByDescending(r => r.Id)
            .Skip(offset).Take(pageSize + 1).ToListAsync(context.RequestAborted);
        return ApiResults.Ok(new
        {
            reports = rows.Take(pageSize).Select(r => new
            {
                reportId = r.Id, r.StationId, stationName = catalog.Name(r.StationId),
                r.ReporterPlayerId, r.SubmittedByAdmin, r.ObservedAt,
                r.SubmittedAt, r.ReviewedAt, r.Status, r.EvidenceId,
                evidencePath = r.EvidenceId is { } id ? $"{ApiRoutes.AdminStationPriceReports}/evidence/{id}" : null,
                prices = r.Prices.Select(p => new { p.FuelGrade, p.PricePerLiter }),
            }),
            nextOffset = rows.Count > pageSize ? (long?)offset + pageSize : null,
        }, "station_price_reports", instanceId);
    }

    private static async Task<IResult> Review(Guid reportId, HttpContext context, AppDbContext db, string instanceId)
    {
        context.Response.Headers.CacheControl = "no-store";
        var input = await ReadJson<StationPriceReview>(context);
        if (input?.Status is not (Approved or Rejected))
            return ApiResults.BadRequest("invalid_report_status", instanceId);
        var now = DateTime.UtcNow;
        var cancel = context.RequestAborted;
        await db.StationPriceReports.Where(r => r.Id == reportId && r.Status == Pending)
            .ExecuteUpdateAsync(r => r.SetProperty(p => p.Status, input.Status)
                .SetProperty(p => p.ReviewedAt, now), cancel);
        var report = await db.StationPriceReports.AsNoTracking().SingleOrDefaultAsync(r => r.Id == reportId, cancel);
        if (report is null) return ApiResults.NotFound("station_price_report_not_found", instanceId, context.Request.Path);
        return report.Status == input.Status && !report.SubmittedByAdmin
            ? ApiResults.Ok(Receipt(report), "fuel_price_report_reviewed", instanceId)
            : ApiResults.BadRequest("report_already_reviewed", instanceId);
    }

    private static async Task<IResult> ReadPhoto(Guid evidenceId, HttpContext context, AppDbContext db,
        StationPricePhotoStorage storage, string instanceId)
    {
        context.Response.Headers.CacheControl = "no-store";
        context.Response.Headers.XContentTypeOptions = "nosniff";
        var evidence = await db.StationPriceEvidence.AsNoTracking().SingleOrDefaultAsync(x => x.Id == evidenceId,
            context.RequestAborted);
        if (evidence is null)
            return ApiResults.NotFound("price_evidence_not_found", instanceId, context.Request.Path);
        try
        {
            var image = await storage.ReadAsync(evidenceId, context.RequestAborted);
            return image is null
                ? ApiResults.NotFound("price_evidence_not_found", instanceId, context.Request.Path)
                : Results.File(image, evidence.ContentType);
        }
        catch (Exception error) when (error is AmazonServiceException or IOException or UnauthorizedAccessException)
        {
            return ApiResults.ServiceUnavailable("price_photo_storage_unavailable", instanceId);
        }
    }

    private static async Task<T?> ReadJson<T>(HttpContext context) where T : class
    {
        if (!context.Request.HasJsonContentType() || !LimitBody(context, 8192)) return null;
        try { return await context.Request.ReadFromJsonAsync<T>(context.RequestAborted); }
        catch (Exception error) when (error is JsonException or BadHttpRequestException) { return null; }
    }

    private static bool LimitBody(HttpContext context, long maximum)
    {
        if (context.Request.ContentLength > maximum) return false;
        if (context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit &&
            (limit.MaxRequestBodySize is null || limit.MaxRequestBodySize > maximum))
            limit.MaxRequestBodySize = maximum;
        return true;
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record StationReportInput(string? StationId, DateTimeOffset? ObservedAt,
    StationPriceInput?[]? Prices, Guid? EvidenceId, Guid? SubmissionId);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record StationPriceReview(string? Status);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record StationPriceInput(string? FuelGrade, decimal PricePerLiter)
{
    internal static bool ValidGrade(string? value) => value is "gasoline_91" or "gasoline_95" or "diesel";
    internal static bool ValidPrice(decimal value) => value is >= 1 and <= 500 && decimal.Round(value, 2) == value;
}
