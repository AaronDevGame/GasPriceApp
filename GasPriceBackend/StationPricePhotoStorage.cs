using System.Net;
using Amazon;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.EntityFrameworkCore;

public sealed class StationPricePhotoStorage : IDisposable
{
    private readonly string _directory;
    private readonly string? _bucket;
    private readonly AmazonS3Client? _s3;

    public StationPricePhotoStorage(IConfiguration config)
    {
        _directory = Path.GetFullPath(config["STATION_PRICE_PHOTO_DIRECTORY"] ??
            Path.Combine(AppContext.BaseDirectory, "station-price-photos"));
        _bucket = config["STATION_PRICE_PHOTO_BUCKET"];
        if (string.IsNullOrWhiteSpace(_bucket)) return;

        var endpoint = config["STATION_PRICE_PHOTO_S3_ENDPOINT"];
        var region = config["STATION_PRICE_PHOTO_S3_REGION"] ?? "us-east-1";
        var options = new AmazonS3Config { MaxErrorRetry = 2, AllowAutoRedirect = false };
        if (string.IsNullOrWhiteSpace(endpoint))
            options.RegionEndpoint = RegionEndpoint.GetBySystemName(region);
        else
        {
            if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps ||
                uri.UserInfo.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0 || uri.AbsolutePath != "/")
                throw new InvalidOperationException("Configure the station photo S3 endpoint as an HTTPS origin.");
            options.ServiceURL = uri.AbsoluteUri;
            options.AuthenticationRegion = region;
            options.ForcePathStyle = true;
        }
        _s3 = new AmazonS3Client(options);
    }

    private string LocalPath(Guid id) => Path.Combine(_directory, id.ToString("N"));
    private static string ObjectKey(Guid id) => $"station-price-evidence/{id:N}";

    public async Task SaveAsync(Guid id, byte[] image, string contentType, CancellationToken cancellation)
    {
        if (_s3 is not null)
        {
            using var stream = new MemoryStream(image, writable: false);
            await _s3.PutObjectAsync(new PutObjectRequest
            {
                BucketName = _bucket, Key = ObjectKey(id), InputStream = stream, ContentType = contentType,
            }, cancellation);
            return;
        }

        Directory.CreateDirectory(_directory);
        var temporary = LocalPath(id) + ".tmp";
        try
        {
            await File.WriteAllBytesAsync(temporary, image, cancellation);
            File.Move(temporary, LocalPath(id));
        }
        finally
        {
            File.Delete(temporary);
        }
    }

    public async Task<byte[]?> ReadAsync(Guid id, CancellationToken cancellation)
    {
        var path = LocalPath(id);
        if (File.Exists(path)) return await File.ReadAllBytesAsync(path, cancellation);
        if (_s3 is null) return null;
        try
        {
            using var stored = await _s3.GetObjectAsync(_bucket, ObjectKey(id), cancellation);
            using var buffer = new MemoryStream();
            await stored.ResponseStream.CopyToAsync(buffer, cancellation);
            return buffer.ToArray();
        }
        catch (AmazonS3Exception error) when (error.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public async Task DeleteAsync(Guid id, CancellationToken cancellation)
    {
        var path = LocalPath(id);
        if (File.Exists(path)) File.Delete(path);
        else if (_s3 is not null) await _s3.DeleteObjectAsync(_bucket, ObjectKey(id), cancellation);
    }

    public void Dispose() => _s3?.Dispose();
}

internal sealed class StationPricePhotoCleanup(IServiceScopeFactory scopes, StationPricePhotoStorage storage,
    ILogger<StationPricePhotoCleanup> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                // The submission endpoint accepts drafts for 24 hours. Wait another day
                // before removing objects so an in-flight submission cannot claim one here.
                var cutoff = DateTime.UtcNow.AddDays(-2);
                var drafts = await db.StationPriceEvidence.AsNoTracking()
                    .Where(e => e.UploadedAt < cutoff && !db.StationPriceReports.Any(r => r.EvidenceId == e.Id))
                    .OrderBy(e => e.UploadedAt).Select(e => e.Id).Take(250).ToListAsync(stoppingToken);
                foreach (var id in drafts)
                {
                    await storage.DeleteAsync(id, stoppingToken);
                    await db.StationPriceEvidence.Where(e => e.Id == id).ExecuteDeleteAsync(stoppingToken);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception error)
            {
                logger.LogWarning("Station price draft cleanup failed ({ErrorType}); will retry.", error.GetType().Name);
            }
        }
    }
}
