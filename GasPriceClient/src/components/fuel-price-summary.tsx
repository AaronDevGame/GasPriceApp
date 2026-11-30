import { memo, useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { AccessibilityInfo, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { formatPrice, type Prices, type PricePoint, type DoeFuelPriceFeed } from '@/fuel/api';
import { fuelPriceColors as colors } from '@/fuel/fuel-price-colors';
import { fuelNozzles } from '@/fuel/nozzles';

function asOf(value: string) {
  return new Date(value).toLocaleDateString('en-PH', {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Manila',
  });
}
const fuels = [
  { key: 'diesel', label: 'Diesel', shortLabel: 'Diesel', nozzle: fuelNozzles.diesel },
  { key: 'gasoline91', label: 'Gasoline 91', shortLabel: 'RON 91', nozzle: fuelNozzles.gasoline },
  { key: 'gasoline95', label: 'Gasoline 95', shortLabel: 'RON 95', nozzle: fuelNozzles.gasoline },
] as const;

type GridPrices = { [Fuel in keyof Prices]?: Prices[Fuel] | null };

export function PriceGrid({ prices, compactBar = false, areaKey, animate = false }: {
  prices: GridPrices;
  compactBar?: boolean;
  areaKey?: string;
  animate?: boolean;
}) {
  return compactBar ? <DispenserGrid prices={prices} areaKey={areaKey} animate={animate} /> : <HistoryGrid prices={prices} />;
}

function HistoryGrid({ prices }: { prices: GridPrices }) {
  const [width, setWidth] = useState(0);
  const compact = width < 360;
  const gap = compact ? 8 : 12;
  const columnWidth = (width - 2 * gap) / 3;
  const amountSize = width < 280 ? 16 : compact ? 20 : 24;
  return <View style={[styles.prices, { gap }]} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {fuels.map(({ key, label }) => {
      const range = prices[key];
      const price = range ? formatPrice(range) : 'Not available';
      const isRange = price.includes('–');
      // Reserve up to 0.65 em per character for the tabular price text.
      const fontSize = isRange && columnWidth > 0
        ? Math.min(amountSize, Math.floor(columnWidth / (price.length * 0.65)))
        : amountSize;
      return <View key={key} style={styles.price}>
        <ThemedText type="small" themeColor="textSecondary"
          style={[compact && styles.priceCaptionCompact, width < 280 && styles.priceLabelNarrow]}>{label}</ThemedText>
        <ThemedText numberOfLines={isRange ? 1 : undefined} adjustsFontSizeToFit={isRange}
          style={[styles.amount, { fontSize, lineHeight: fontSize + 8 }]}>{price}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={compact && styles.priceCaptionCompact}>per liter</ThemedText>
      </View>;
    })}
  </View>;
}

const lcdInk = '#0a203c';
const cardGap = 6;
const cardPadding = 6;
const lcdPadding = 4;
const digitAdvance = 0.57;
const decimalAdvance = 0.23;
const symbolAdvance = 0.67;
const countDuration = 900;
const minimumInlineDigitSize = 16.5;

// Segment order: top, upper right, lower right, bottom, lower left, upper left, middle.
const digitSegments = ['012345', '12', '01346', '01236', '1256', '02356', '023456', '012', '0123456', '012356'];
const segmentPositions = [
  [0.11, 0, 0.34, 0.14], [0.40, 0.16, 0.14, 0.25], [0.40, 0.59, 0.14, 0.25],
  [0.11, 0.86, 0.34, 0.14], [0.02, 0.59, 0.14, 0.25], [0.02, 0.16, 0.14, 0.25],
  [0.11, 0.43, 0.34, 0.14],
] as const;

const LcdGlyph = memo(function LcdGlyph({ character, size }: { character: string; size: number }) {
  const segments = digitSegments[Number(character)];
  if (character === '.' || character === '-')
    return <View style={{ width: decimalAdvance * size, height: size }}>
      <View style={[styles.segment, { width: size * 0.15, height: size * 0.14, left: size * 0.04 },
        character === '.' ? { bottom: 0 } : { top: size * 0.43 }]} />
    </View>;
  return <View style={{ width: size * digitAdvance, height: size }}>
    {character !== ' ' && segmentPositions.map(([left, top, width, height], index) =>
      <View key={index} style={[styles.segment, {
        left: left * size, top: top * size, width: width * size, height: height * size,
        opacity: segments.includes(String(index)) ? 1 : 0.04,
      }]} />)}
  </View>;
});

function LcdSymbol({ symbol, size }: { symbol: string; size: number }) {
  return <ThemedText allowFontScaling={false} style={[styles.lcdSymbol, {
    width: size * symbolAdvance, fontSize: size * 0.67, lineHeight: size + 2,
  }]}>{symbol}</ThemedText>;
}

function LcdNumber({ value, target, size }: { value: number; target: string; size: number }) {
  const amount = value.toFixed(2).padStart(target.length, ' ');
  return <View style={styles.lcdRow}>
    {[...amount].map((character, index) => <LcdGlyph key={index} character={character} size={size} />)}
  </View>;
}

function DispenserGrid({ prices, areaKey, animate }: { prices: GridPrices; areaKey?: string; animate: boolean }) {
  const [width, setWidth] = useState(0);
  return <View style={styles.barPrices} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    <DispenserCards key={areaKey} prices={prices} animate={animate} width={width} />
  </View>;
}

function DispenserCards({ prices, animate, width }: {
  prices: GridPrices;
  animate: boolean;
  width: number;
}) {
  const { fontScale } = useWindowDimensions();
  const initialReduceMotion = useReducedMotion();
  const [progress, setProgress] = useState(animate && !initialReduceMotion ? 0 : 1);
  const cards = fuels.map(fuel => {
    const range = prices[fuel.key];
    const low = range?.minPrice ?? range?.maxPrice ?? null;
    const high = range?.minPrice != null && range.maxPrice !== range.minPrice ? range.maxPrice : null;
    return { ...fuel, range, low, high, lowText: low?.toFixed(2) ?? '', highText: high?.toFixed(2) ?? '' };
  });
  const hasPrices = cards.some(({ low }) => low !== null);

  useEffect(() => {
    if (!animate || !hasPrices) return;
    let active = true;
    let frame = 0;
    let start: number | undefined;
    const tick = (time: number) => {
      start ??= time;
      const elapsed = Math.min(1, (time - start) / countDuration);
      setProgress(1 - (1 - elapsed) ** 2);
      if (elapsed < 1) frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      active = false;
      cancelAnimationFrame(frame);
    };
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      if (reduced) {
        stop();
        setProgress(1);
      }
    });
    void AccessibilityInfo.isReduceMotionEnabled().catch(() => initialReduceMotion).then(reduced => {
      if (!active) return;
      if (reduced) setProgress(1);
      else frame = requestAnimationFrame(tick);
    });
    return () => {
      stop();
      subscription?.remove();
    };
  }, [animate, hasPrices, initialReduceMotion]);

  const textWidth = (text: string) => (text.length - 1) * digitAdvance + decimalAdvance;
  const rowWidth = Math.max(...cards.map(({ lowText, highText }) =>
    (lowText ? symbolAdvance + textWidth(lowText) : 0) + (highText ? symbolAdvance + textWidth(highText) : 0)));
  const singleWidth = symbolAdvance + Math.max(...cards.flatMap(({ lowText, highText }) =>
    [textWidth(lowText), textWidth(highText)]));
  const innerWidth = (width - 2 * cardGap) / 3 - 2 * (cardPadding + lcdPadding + 2);
  const scale = Math.max(1, fontScale);
  const stacked = cards.some(({ high }) => high !== null) && innerWidth < rowWidth * minimumInlineDigitSize * scale;
  const digitSize = width > 0
    ? Math.max(1, Math.min((stacked ? 20 : 26) * scale, innerWidth / (stacked ? singleWidth : Math.max(1, rowWidth))))
    : 18;
  const fraction = animate ? progress : 1;

  return <>
    {cards.map(({ key, label, shortLabel, nozzle, range, low, high, lowText, highText }) => {
      const price = range ? formatPrice(range) : 'Not available';
      return <View key={key} style={[styles.price, styles.barPrice]} accessible
        accessibilityLabel={`${label}, ${price}${low === null ? '' : ' per liter'}`}>
        <View aria-hidden style={styles.barLabel}>
          <Image source={nozzle} style={styles.nozzle} accessible={false} />
          <ThemedText type="smallBold" style={styles.barCaption}>{shortLabel}</ThemedText>
        </View>
        <View aria-hidden style={styles.lcd}>
          {low === null ? <LcdSymbol symbol="—" size={digitSize} /> : stacked && high !== null ? [
            { caption: 'Low', value: low, target: lowText },
            { caption: 'High', value: high, target: highText },
          ].map(({ caption, value, target }) => <View key={caption} style={styles.lcdEndpoint}>
            <ThemedText style={styles.lcdLabel}>{caption}</ThemedText>
            <View style={styles.lcdRow}>
              <LcdSymbol symbol="₱" size={digitSize} />
              <LcdNumber value={value * fraction} target={target} size={digitSize} />
            </View>
          </View>) : <View style={styles.lcdRow}>
            <LcdSymbol symbol="₱" size={digitSize} />
            <LcdNumber value={low * fraction} target={lowText} size={digitSize} />
            {high !== null && <>
              <LcdSymbol symbol="–" size={digitSize} />
              <LcdNumber value={high * fraction} target={highText} size={digitSize} />
            </>}
          </View>}
        </View>
      </View>;
    })}
  </>;
}

export function doeSummaryPrices(report: Pick<DoeFuelPriceFeed, 'prices'>): Prices {
  const range = (grade: string) => {
    const rows = report.prices.filter(row => row.fuelGrade === grade);
    return { minPrice: rows.length ? Math.min(...rows.map(row => row.minPricePerLiter)) : null,
      maxPrice: rows.length ? Math.max(...rows.map(row => row.maxPricePerLiter)) : null,
      currency: 'PHP', unit: 'liter' };
  };
  return { diesel: range('DIESEL'), gasoline91: range('RON 91'), gasoline95: range('RON 95') };
}

export function RecentPriceUpdates({ area, updates, error }: { area: string; updates: PricePoint[]; error: boolean }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={styles.history}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={styles.toggle}>
      <ThemedText type="smallBold">Recent local estimate updates {expanded ? '↑' : '↓'}</ThemedText>
    </Pressable>
    {expanded && <>
      <ThemedText type="small" themeColor="textSecondary">{area} · Newest first</ThemedText>
      {updates.length ? updates.map(point => <ThemedView key={point.dataAsOf} type="backgroundElement" style={styles.card}>
        <ThemedText type="smallBold">{asOf(point.dataAsOf)}</ThemedText><PriceGrid prices={point.prices} />
      </ThemedView>) : <ThemedText type="small" themeColor="textSecondary">{error ? 'Recent updates are temporarily unavailable.' : 'No new updates yet.'}</ThemedText>}
    </>}
  </View>;
}
const styles = StyleSheet.create({
  prices: { flexDirection: 'row', marginTop: 8 }, price: { flex: 1, minWidth: 0, gap: 4 },
  barPrices: { flexDirection: 'row', gap: cardGap },
  barPrice: { backgroundColor: colors.inset, borderColor: colors.border, borderWidth: 1,
    borderRadius: 12, paddingHorizontal: cardPadding, paddingVertical: 8, gap: 5 },
  barLabel: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  nozzle: { width: 16, height: 16 },
  barCaption: { color: colors.muted, fontSize: 12, lineHeight: 16 },
  lcd: { flexGrow: 1, minHeight: 34, alignItems: 'center', justifyContent: 'center', gap: 4,
    backgroundColor: '#c6ddff', borderRadius: 5, borderWidth: 1, borderColor: '#9ebce6', borderTopWidth: 2,
    borderTopColor: '#6c8fbe', borderBottomColor: '#e5efff', paddingHorizontal: lcdPadding, paddingVertical: 5 },
  lcdRow: { flexDirection: 'row', alignItems: 'center' },
  lcdEndpoint: { alignItems: 'center', gap: 2 },
  lcdSymbol: { color: lcdInk, fontWeight: '700', textAlign: 'center' },
  lcdLabel: { color: lcdInk, fontSize: 10, lineHeight: 14, fontWeight: '600' },
  segment: { position: 'absolute', borderRadius: 1, backgroundColor: lcdInk },
  priceCaptionCompact: { fontSize: 12, lineHeight: 18 }, priceLabelNarrow: { minHeight: 36 },
  amount: { fontSize: 24, lineHeight: 32, fontWeight: '700', flexGrow: 1, fontVariant: ['tabular-nums'] },
  card: { padding: 20, borderRadius: 14, gap: 12 }, history: { gap: 12 }, toggle: { minHeight: 44, justifyContent: 'center' },
});
