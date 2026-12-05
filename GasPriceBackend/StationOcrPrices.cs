using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

internal static partial class StationOcrPrices
{
    private sealed record Word(string Text, int Left, int Top, int Width, int Height);
    private sealed record Token(Match Match, int Left, int Right, int Top, int Bottom)
    {
        public int Center => (Left + Right) / 2;
    }
    private sealed record Row(string Text, Token[] Labels, Token[] Prices, int Top, int Bottom)
    {
        public int Height => Bottom - Top;
    }

    public static StationPriceInput[] Read(string tsv)
    {
        var rows = ReadRows(tsv);
        var candidates = new List<StationPriceInput>();
        for (var index = 0; index < rows.Length; index++)
        {
            var row = rows[index];
            if (row.Labels.Length == 0)
                continue;
            if (row.Prices.Length > 0)
            {
                MatchInline(row, candidates);
                continue;
            }
            if (index + 1 < rows.Length)
                MatchBelow(row, rows[index + 1], candidates);
        }

        return candidates.Distinct().GroupBy(candidate => candidate.FuelGrade)
            .Where(group => group.Count() == 1).Select(group => group.Single()).ToArray();
    }

    public static IEnumerable<StationOcrLabel> ReadLabels(string tsv) => ReadRows(tsv)
        .SelectMany(row => row.Labels)
        .Select(label => new StationOcrLabel(GradeFor(label), label.Left, label.Top, label.Right, label.Bottom))
        .Distinct();

    private static void MatchInline(Row row, List<StationPriceInput> candidates)
    {
        if (row.Labels.Length == 1)
        {
            if (row.Prices.Length == 1)
                Add(candidates, row.Labels[0], row.Prices[0]);
            return;
        }

        // Require an alternating label/price sequence. A line with an extra
        // quantity or subtotal cannot shift the remaining labels by one.
        if (row.Labels.Length != row.Prices.Length)
            return;
        var labelFirst = row.Labels[0].Match.Index < row.Prices[0].Match.Index;
        for (var index = 0; index < row.Labels.Length; index++)
        {
            var label = row.Labels[index].Match.Index;
            var price = row.Prices[index].Match.Index;
            if ((label < price) != labelFirst)
                return;
            if (index > 0 && Math.Max(row.Labels[index - 1].Match.Index, row.Prices[index - 1].Match.Index) >= Math.Min(label, price))
                return;
        }
        for (var index = 0; index < row.Labels.Length; index++)
            Add(candidates, row.Labels[index], row.Prices[index]);
    }

    private static void MatchBelow(Row labels, Row numbers, List<StationPriceInput> candidates)
    {
        if (numbers.Top < labels.Top || numbers.Top > labels.Bottom + 3 * Math.Max(labels.Height, numbers.Height) ||
            numbers.Labels.Length != 0 || numbers.Prices.Length == 0 ||
            !PriceRowRemainder().IsMatch(Price().Replace(numbers.Text, "")))
            return;

        // Match one-to-one by position only. A short or partially read price
        // row cannot shift a price to a different grade.
        foreach (var label in labels.Labels)
        {
            var aligned = numbers.Prices.Where(price => Aligned(label, price)).ToArray();
            if (aligned.Length == 1 && labels.Labels.Count(other => Aligned(other, aligned[0])) == 1)
                Add(candidates, label, aligned[0]);
        }
    }

    private static bool Aligned(Token label, Token price) =>
        (label.Left <= price.Center && price.Center <= label.Right) ||
        (price.Left <= label.Center && label.Center <= price.Right);

    private static void Add(List<StationPriceInput> candidates, Token label, Token price)
    {
        var amount = price.Match.Value.Replace(" ", "").Replace(',', '.');
        if (!decimal.TryParse(amount, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var value) ||
            !StationPriceInput.ValidPrice(value))
            return;
        candidates.Add(new StationPriceInput(GradeFor(label), value));
    }

    private static string GradeFor(Token label)
    {
        var text = label.Match.Value;
        return text.Equals("diesel", StringComparison.OrdinalIgnoreCase) ? "diesel" :
            text.EndsWith("91", StringComparison.Ordinal) ? "gasoline_91" : "gasoline_95";
    }

    private static Row[] ReadRows(string tsv)
    {
        var lines = new Dictionary<string, List<Word>>();
        foreach (var line in tsv.Split('\n'))
        {
            var cells = line.Split('\t', 12);
            if (cells.Length != 12 || cells[0] != "5" || string.IsNullOrWhiteSpace(cells[11]) ||
                !int.TryParse(cells[6], out var left) || !int.TryParse(cells[7], out var top) ||
                !int.TryParse(cells[8], out var width) || !int.TryParse(cells[9], out var height) ||
                width <= 0 || height <= 0)
                continue;
            var key = string.Join('/', cells[1..5]);
            if (!lines.TryGetValue(key, out var words))
                lines.Add(key, words = []);
            words.Add(new Word(cells[11].Trim(), left, top, width, height));
        }

        // Sparse OCR can report adjacent columns as distinct lines. Combine
        // segments with closely aligned baselines before matching.
        var rows = new List<List<Word>>();
        foreach (var words in lines.Values.OrderBy(words => words.Min(word => word.Top)))
        {
            if (rows.Count > 0 && SharesRow(rows[^1], words))
                rows[^1].AddRange(words);
            else
                rows.Add(words);
        }
        return rows.Select(CreateRow).ToArray();
    }

    private static bool SharesRow(List<Word> first, List<Word> second)
    {
        var top = Math.Max(first.Min(word => word.Top), second.Min(word => word.Top));
        var bottom = Math.Min(first.Max(word => word.Top + word.Height), second.Max(word => word.Top + word.Height));
        return bottom > top && 2 * (bottom - top) >= Math.Min(first.Max(word => word.Height), second.Max(word => word.Height));
    }

    private static Row CreateRow(List<Word> words)
    {
        var text = new StringBuilder();
        var positions = new List<(Word Word, int Start, int End)>();
        foreach (var word in words.OrderBy(word => word.Left))
        {
            if (text.Length > 0) text.Append(' ');
            var start = text.Length;
            text.Append(word.Text);
            positions.Add((word, start, text.Length));
        }
        var line = text.ToString();

        Token Locate(Match match)
        {
            var covered = positions.Where(word => word.Start < match.Index + match.Length && word.End > match.Index);
            return new Token(match, covered.Min(entry => entry.Word.Left),
                covered.Max(entry => entry.Word.Left + entry.Word.Width),
                covered.Min(entry => entry.Word.Top), covered.Max(entry => entry.Word.Top + entry.Word.Height));
        }

        var prices = Price().Matches(line).ToArray();
        var labels = Grade().Matches(line)
            .Where(label => !prices.Any(price => label.Index < price.Index + price.Length && price.Index < label.Index + label.Length));
        return new Row(line, labels.Select(Locate).ToArray(), prices.Select(Locate).ToArray(),
            words.Min(word => word.Top), words.Max(word => word.Top + word.Height));
    }

    [GeneratedRegex(@"\b(?:diesel|(?:(?:gasoline|octane|ron|unleaded|premium) *-? *)?(?:91|95))\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Grade();

    [GeneratedRegex(@"(?<![\d.,])\d{1,3} *[.,] *\d{2}(?![\d.,])", RegexOptions.CultureInvariant)]
    private static partial Regex Price();

    [GeneratedRegex(@"^(?:\s|[₱P]|PHP|/\s*L|PER\s+LIT(?:ER|RE))*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex PriceRowRemainder();
}
