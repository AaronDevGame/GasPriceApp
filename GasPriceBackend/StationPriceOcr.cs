using System.Buffers.Binary;
using System.ComponentModel;
using System.Diagnostics;
using System.IO.Compression;
using System.Text.Json;

public sealed class StationReportCatalog
{
    private readonly Dictionary<string, string> _stations;

    public StationReportCatalog()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "StationData", "stations.json.gz");
        using var source = File.OpenRead(path);
        using var uncompressed = new GZipStream(source, CompressionMode.Decompress);
        _stations = JsonSerializer.Deserialize<Dictionary<string, string>>(uncompressed)
            ?? throw new InvalidDataException("The station catalog is missing.");
    }

    public bool Contains(string id) => _stations.ContainsKey(id);
    public string? Name(string id) => _stations.GetValueOrDefault(id);
}

public sealed class StationPriceOcr(IConfiguration configuration)
{
    public const int MaximumBytes = 8 * 1024 * 1024;

    private readonly string _executable = configuration["STATION_PRICE_TESSERACT"] ?? "tesseract";
    private readonly SemaphoreSlim _ocrSlots = new(2, 2);

    public async Task<StationPriceInput[]?> RecognizeAsync(byte[] image, CancellationToken cancellation)
    {
        if (!await _ocrSlots.WaitAsync(0, cancellation))
            return null;

        string? temporaryDirectory = null;
        try
        {
            temporaryDirectory = Directory.CreateTempSubdirectory("station-price-ocr-").FullName;
            var imagePath = Path.Combine(temporaryDirectory, "image");
            await File.WriteAllBytesAsync(imagePath, image, cancellation);
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
            timeout.CancelAfter(TimeSpan.FromSeconds(12));

            var table = await ReadWordsAsync(imagePath, "6", timeout.Token);
            cancellation.ThrowIfCancellationRequested();
            if (table is null)
                return null;
            var prices = StationOcrPrices.Read(table);
            if (prices.Length == 3 || timeout.IsCancellationRequested)
                return prices;

            var sparse = await ReadWordsAsync(imagePath, "11", timeout.Token);
            cancellation.ThrowIfCancellationRequested();
            if (sparse is not null) prices = Combine(prices, StationOcrPrices.Read(sparse));
            if (prices.Length == 3 || timeout.IsCancellationRequested)
                return prices;

            var led = StationLedPrices.Load(image);
            if (led is null) return prices;
            var labels = StationOcrPrices.ReadLabels(table).Concat(StationOcrPrices.ReadLabels(sparse ?? ""))
                .Select(led.ScaleLabel).Distinct().ToList();
            var grayscale = Path.Combine(temporaryDirectory, "grayscale.pgm");
            try
            {
                await led.WriteGrayscaleAsync(grayscale, timeout.Token);
                var alternative = await ReadWordsAsync(grayscale, "11", timeout.Token);
                if (alternative is not null) labels.AddRange(StationOcrPrices.ReadLabels(alternative));
                var missing = labels.Distinct().Where(label => prices.All(price => price.FuelGrade != label.Grade))
                    .OrderByDescending(label => label.Bottom - label.Top).Take(8)
                    .Select(label => (label.Grade, Price: led.ReadBeside(label, timeout.Token)))
                    .Where(match => match.Price.HasValue)
                    .Select(match => new StationPriceInput(match.Grade, match.Price!.Value));
                return Combine(prices, missing);
            }
            catch (OperationCanceledException) when (!cancellation.IsCancellationRequested)
            {
                return prices;
            }
        }
        catch (Win32Exception)
        {
            return null;
        }
        finally
        {
            _ocrSlots.Release();
            if (temporaryDirectory is not null) Directory.Delete(temporaryDirectory, recursive: true);
        }
    }

    private static StationPriceInput[] Combine(IEnumerable<StationPriceInput> first, IEnumerable<StationPriceInput> second) =>
        first.Concat(second).Distinct().GroupBy(price => price.FuelGrade)
            .Where(group => group.Count() == 1).Select(group => group.Single()).ToArray();

    private async Task<string?> ReadWordsAsync(string imagePath, string pageMode, CancellationToken cancellation)
    {
        if (cancellation.IsCancellationRequested) return null;
        var start = new ProcessStartInfo(_executable)
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
        };
        foreach (var arg in new[] { imagePath, "stdout", "-l", "eng", "--psm", pageMode, "tsv" })
            start.ArgumentList.Add(arg);
        start.Environment["OMP_THREAD_LIMIT"] = "1";

        using var process = Process.Start(start);
        if (process is null) return null;
        try
        {
            var output = process.StandardOutput.ReadToEndAsync(cancellation);
            var errors = process.StandardError.ReadToEndAsync(cancellation);
            await process.WaitForExitAsync(cancellation);
            await errors;
            return process.ExitCode == 0 ? await output : null;
        }
        catch (OperationCanceledException)
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                await process.WaitForExitAsync(CancellationToken.None);
            }
            return null;
        }
    }

    public static string? MediaType(ReadOnlySpan<byte> image)
    {
        if (image.Length >= 24 && image.StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) &&
            image[12..16].SequenceEqual("IHDR"u8) &&
            ValidDimensions(BinaryPrimitives.ReadInt32BigEndian(image[16..]), BinaryPrimitives.ReadInt32BigEndian(image[20..])))
            return "image/png";
        if (image.StartsWith(new byte[] { 0xff, 0xd8, 0xff }) && image.EndsWith(new byte[] { 0xff, 0xd9 }) &&
            ValidJpegDimensions(image))
            return "image/jpeg";
        if (image.Length >= 30 && image[..4].SequenceEqual("RIFF"u8) && image[8..12].SequenceEqual("WEBP"u8) &&
            ValidWebpDimensions(image))
            return "image/webp";
        return null;
    }

    private static bool ValidDimensions(int width, int height) =>
        width is > 0 and <= 8192 && height is > 0 and <= 8192 && (long)width * height <= 24_000_000;

    private static bool ValidJpegDimensions(ReadOnlySpan<byte> image)
    {
        for (var offset = 2; offset + 3 < image.Length;)
        {
            if (image[offset++] != 0xff) return false;
            while (offset < image.Length && image[offset] == 0xff) offset++;
            if (offset + 2 >= image.Length) return false;
            var marker = image[offset++];
            if (marker is 0xda or 0xd9) return false;
            var length = BinaryPrimitives.ReadUInt16BigEndian(image[offset..]);
            if (length < 2 || length > image.Length - offset) return false;
            if (marker is >= 0xc0 and <= 0xcf and not (0xc4 or 0xc8 or 0xcc))
                return length >= 8 && ValidDimensions(BinaryPrimitives.ReadUInt16BigEndian(image[(offset + 5)..]),
                    BinaryPrimitives.ReadUInt16BigEndian(image[(offset + 3)..]));
            offset += length;
        }
        return false;
    }

    private static bool ValidWebpDimensions(ReadOnlySpan<byte> image)
    {
        var chunk = image[12..16];
        if (chunk.SequenceEqual("VP8X"u8))
            return (image[20] & 2) == 0 && ValidDimensions(
                1 + image[24] + (image[25] << 8) + (image[26] << 16),
                1 + image[27] + (image[28] << 8) + (image[29] << 16));
        if (chunk.SequenceEqual("VP8L"u8) && image[20] == 0x2f)
        {
            var bits = BinaryPrimitives.ReadUInt32LittleEndian(image[21..]);
            return ValidDimensions((int)(bits & 0x3fff) + 1, (int)((bits >> 14) & 0x3fff) + 1);
        }
        return chunk.SequenceEqual("VP8 "u8) && image[23..26].SequenceEqual(new byte[] { 0x9d, 0x01, 0x2a }) &&
            ValidDimensions(BinaryPrimitives.ReadUInt16LittleEndian(image[26..]) & 0x3fff,
                BinaryPrimitives.ReadUInt16LittleEndian(image[28..]) & 0x3fff);
    }
}
