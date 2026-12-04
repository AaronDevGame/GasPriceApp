using StbImageSharp;

internal readonly record struct StationOcrLabel(string Grade, int Left, int Top, int Right, int Bottom);

internal sealed class StationLedPrices(byte[] pixels, int imageWidth, int imageHeight, double scale)
{
    // The seven sample regions follow the usual top, upper-left, upper-right,
    // middle, lower-left, lower-right, bottom arrangement of an LED digit.
    private static readonly (double Left, double Top, double Right, double Bottom)[] Segments =
    [
        (.38, .01, .62, .18), (.03, .18, .34, .43), (.64, .18, .94, .43),
        (.36, .40, .64, .60), (.03, .58, .35, .83), (.67, .58, .98, .83), (.37, .83, .64, .99),
    ];
    private static readonly int[] Digits = [0b1110111, 0b0010010, 0b1011101, 0b1011011, 0b0111010,
        0b1101011, 0b1101111, 0b1010010, 0b1111111, 0b1111011];

    private readonly record struct Box(int Left, int Top, int Right, int Bottom)
    {
        public int Width => Right - Left;
        public int Height => Bottom - Top;
        public int Center => (Top + Bottom) / 2;
    }

    public static StationLedPrices? Load(byte[] bytes)
    {
        ImageResult image;
        try { image = ImageResult.FromMemory(bytes, ColorComponents.RedGreenBlue); }
        catch (InvalidOperationException) { return null; }

        const int maxEdge = 2600;
        var scale = Math.Min(1, maxEdge / (double)Math.Max(image.Width, image.Height));
        if (scale == 1) return new StationLedPrices(image.Data, image.Width, image.Height, scale);

        var width = Math.Max(1, (int)Math.Round(image.Width * scale));
        var height = Math.Max(1, (int)Math.Round(image.Height * scale));
        var reduced = new byte[width * height * 3];
        for (var y = 0; y < height; y++)
        for (var x = 0; x < width; x++)
        {
            var sourceX = (int)(x / scale);
            var sourceY = (int)(y / scale);
            var left = (sourceY * image.Width + sourceX) * 3;
            var right = sourceX + 1 < image.Width ? left + 3 : left;
            var stride = sourceY + 1 < image.Height ? image.Width * 3 : 0;
            var target = (y * width + x) * 3;
            for (var color = 0; color < 3; color++)
                reduced[target + color] = (byte)((image.Data[left + color] + image.Data[right + color] +
                    image.Data[left + stride + color] + image.Data[right + stride + color]) / 4);
        }
        return new StationLedPrices(reduced, width, height, scale);
    }

    public StationOcrLabel ScaleLabel(StationOcrLabel label) => new(label.Grade,
        (int)(label.Left * scale), (int)(label.Top * scale), (int)(label.Right * scale), (int)(label.Bottom * scale));

    public async Task WriteGrayscaleAsync(string path, CancellationToken cancellation)
    {
        await using var output = File.Create(path);
        await output.WriteAsync(System.Text.Encoding.ASCII.GetBytes($"P5\n{imageWidth} {imageHeight}\n255\n"), cancellation);
        var line = new byte[imageWidth];
        for (var y = 0; y < imageHeight; y++)
        {
            for (var x = 0; x < imageWidth; x++)
            {
                var offset = (y * imageWidth + x) * 3;
                line[x] = (byte)((77 * pixels[offset] + 150 * pixels[offset + 1] + 29 * pixels[offset + 2]) >> 8);
            }
            await output.WriteAsync(line, cancellation);
        }
    }

    public decimal? ReadBeside(StationOcrLabel label, CancellationToken cancellation)
    {
        var height = label.Bottom - label.Top;
        if (height < 12) return null;
        var left = Math.Min(imageWidth, label.Right + height / 5);
        var top = Math.Max(0, label.Top - 2 * height);
        var width = Math.Min(imageWidth - left, 12 * height);
        var rows = Math.Min(imageHeight - top, label.Bottom + 2 * height - top);
        if (width <= 0 || rows <= 0) return null;

        var possible = new HashSet<decimal>();
        var step = Math.Max(1, Math.Max(width, rows) / 850);
        var columns = (width + step - 1) / step;
        var lines = (rows + step - 1) / step;
        foreach (var threshold in new[] { 0, 155, 170 })
        {
            cancellation.ThrowIfCancellationRequested();
            var mask = new byte[columns * lines];
            for (var y = 0; y < lines; y++)
            for (var x = 0; x < columns; x++)
            {
                var offset = ((top + y * step) * imageWidth + left + x * step) * 3;
                var r = pixels[offset];
                var g = pixels[offset + 1];
                var b = pixels[offset + 2];
                var lit = threshold == 0 ? r > 130 && r > 1.8 * g && r > 1.3 * b :
                    r > threshold && g > threshold && b > threshold;
                if (lit) mask[y * columns + x] = 1;
            }

            var closed = Close(mask, columns, lines, Math.Max(1, 5 / step), Math.Max(1, 8 / step));
            var center = (label.Top + label.Bottom - 2 * top) / (2 * step);
            foreach (var price in ReadRows(mask, closed, columns, lines, height / (double)step, center))
                possible.Add(price);
        }
        return possible.Count == 1 ? possible.Single() : null;
    }

    private static IEnumerable<decimal> ReadRows(byte[] original, byte[] mask, int width, int height, double labelHeight, int center)
    {
        var boxes = FindGlyphs(mask, width, height)
            .Where(box => box.Height >= Math.Max(20, labelHeight * .65) && box.Height <= labelHeight * 3.8 &&
                box.Width >= box.Height * .28 && box.Width <= box.Height * .86 &&
                Math.Abs(box.Center - center) <= .78 * box.Height)
            .OrderBy(box => box.Left).ToArray();
        for (var index = 0; index + 3 < boxes.Length; index++)
        {
            var digits = boxes[index..(index + 4)];
            var minHeight = digits.Min(box => box.Height);
            if (digits.Max(box => box.Height) > 1.25 * minHeight ||
                digits.Max(box => box.Center) - digits.Min(box => box.Center) > .37 * minHeight)
                continue;

            var pitch = Enumerable.Range(1, 3).Select(i => digits[i].Left - digits[i - 1].Left).ToArray();
            if (pitch.Min() < .3 * minHeight || pitch.Max() > .92 * minHeight || pitch.Max() > 1.57 * pitch.Min())
                continue;

            var widths = digits.Select(box => box.Width).Order().ToArray();
            var typicalWidth = (widths[0] + widths[1] + widths[2]) / 3;
            if (digits[1].Width > 1.16 * typicalWidth)
                digits[1] = digits[1] with { Right = digits[1].Left + typicalWidth };
            if (digits[2].Width > 1.16 * typicalWidth)
                digits[2] = digits[2] with { Left = digits[2].Right - typicalWidth };

            // The decimal point must be visible between the two pairs. Never
            // assume where the decimal goes from the number of digits alone.
            var dotLeft = digits[1].Right + 1;
            var dotRight = digits[2].Left - 1;
            var dotTop = (int)(digits.Skip(1).Take(2).Average(box => box.Bottom - box.Height * .22));
            var dotBottom = Math.Min(height, (int)(digits.Skip(1).Take(2).Average(box => box.Bottom) + .1 * minHeight));
            if (dotRight <= dotLeft || dotBottom <= dotTop ||
                Density(original, width, new Box(dotLeft, dotTop, dotRight, dotBottom)) < .035)
                continue;

            var values = digits.Select(box => ReadDigit(mask, width, box)).ToArray();
            if (values.Any(value => value < 0)) continue;
            var amount = values[0] * 10 + values[1] + values[2] / 10m + values[3] / 100m;
            if (StationPriceInput.ValidPrice(amount)) yield return amount;
        }
    }

    private static int ReadDigit(byte[] mask, int width, Box box)
    {
        var pattern = 0;
        foreach (var (left, top, right, bottom) in Segments)
        {
            var section = new Box(box.Left + (int)(left * box.Width), box.Top + (int)(top * box.Height),
                box.Left + (int)(right * box.Width), box.Top + (int)(bottom * box.Height));
            var density = Density(mask, width, section);
            if (density is > .14 and < .27) return -1;
            pattern = (pattern << 1) | (density >= .27 ? 1 : 0);
        }
        return Array.IndexOf(Digits, pattern);
    }

    private static double Density(byte[] mask, int width, Box box)
    {
        var lit = 0;
        for (var y = box.Top; y < box.Bottom; y++)
        for (var x = box.Left; x < box.Right; x++)
            if (mask[y * width + x] != 0) lit++;
        return lit / (double)(box.Width * box.Height);
    }

    private static byte[] Close(byte[] mask, int width, int height, int across, int down)
    {
        // Bridge the gaps within printed rows of LED segments before grouping
        // the glyphs. The source mask is kept for checking the decimal point.
        var buffer = new byte[mask.Length];
        var closed = new byte[mask.Length];
        Filter(mask, buffer, height, width, width, 1, across, spread: true);
        Filter(buffer, closed, width, height, 1, width, down, spread: true);
        Filter(closed, buffer, width, height, 1, width, down, spread: false);
        Filter(buffer, closed, height, width, width, 1, across, spread: false);
        return closed;
    }

    private static void Filter(byte[] input, byte[] output, int rows, int length, int stride, int step, int size, bool spread)
    {
        for (var row = 0; row < rows; row++)
        {
            var offset = row * stride;
            var window = 0;
            var radius = size / 2;
            for (var i = -radius; i < length; i++)
            {
                if (i + radius < length) window += input[offset + (i + radius) * step];
                if (i - radius - 1 >= 0) window -= input[offset + (i - radius - 1) * step];
                if (i >= 0) output[offset + i * step] = (byte)((spread ? window > 0 : window == 2 * radius + 1) ? 1 : 0);
            }
        }
    }

    private static IEnumerable<Box> FindGlyphs(byte[] mask, int width, int height)
    {
        var pending = new Queue<int>();
        for (var start = 0; start < mask.Length; start++)
        {
            if (mask[start] != 1) continue;
            var left = width;
            var right = 0;
            var top = height;
            var bottom = 0;
            Visit(start);
            while (pending.TryDequeue(out var point))
            {
                var x = point % width;
                var y = point / width;
                left = Math.Min(left, x);
                right = Math.Max(right, x + 1);
                top = Math.Min(top, y);
                bottom = Math.Max(bottom, y + 1);
                if (x > 0) Visit(point - 1);
                if (x + 1 < width) Visit(point + 1);
                if (y > 0) Visit(point - width);
                if (y + 1 < height) Visit(point + width);
            }
            yield return new Box(left, top, right, bottom);
        }

        void Visit(int point)
        {
            if (mask[point] != 1) return;
            mask[point] = 2;
            pending.Enqueue(point);
        }
    }
}
