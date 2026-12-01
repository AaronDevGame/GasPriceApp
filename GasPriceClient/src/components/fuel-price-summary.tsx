import { useEffect, useState } from 'react';
import { useFonts } from 'expo-font';
import { Image } from 'expo-image';
import { AccessibilityInfo, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Colors, FuelAccent } from '@/constants/theme';
import { formatPrice, type Prices, type PricePoint, type DoeFuelPriceFeed } from '@/fuel/api';

function asOf(value: string) {
  return new Date(value).toLocaleDateString('en-PH', {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Manila',
  });
}
const diesel = { key: 'diesel', label: 'Diesel', octane: null } as const;
const gasoline91 = { key: 'gasoline91', label: 'Gasoline 91', octane: '91' } as const;
const fuels = [diesel, gasoline91, { key: 'gasoline95', label: 'Gasoline 95' }] as const;
const dashboardFuels = [gasoline91, diesel] as const;

type GridPrices = { [Fuel in keyof Prices]?: Prices[Fuel] | null };

export function PriceGrid({ prices, compactBar = false, areaKey, animate = false }: {
  prices: GridPrices;
  compactBar?: boolean;
  areaKey?: string;
  animate?: boolean;
}) {
  return compactBar
    ? <DispenserGrid prices={prices} areaKey={areaKey} animate={animate} />
    : <HistoryGrid prices={prices} />;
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

const palette = Colors.dark;
const lcdFontFamily = 'GasUpLCD';
const lcdFonts = { [lcdFontFamily]: require('../../assets/fonts/gasup-lcd.ttf') };
const backlight = require('../../assets/images/fuel-lcd-backlight-worn.png');
const panelInset = 5;
const railGap = 5;
const glassInset = 7;
const countDuration = 900;

function fieldAdvance(mask: string, fontLoaded: boolean) {
  // The LCD font uses a full digit cell for the hyphen and a narrower decimal point.
  const decimal = mask.includes('.');
  return fontLoaded ? (mask.length - Number(decimal)) * 0.53 + (decimal ? 0.22 : 0) : mask.length * 0.64;
}

function LcdField({ text, mask, size, fontLoaded }: {
  text: string; mask: string; size: number; fontLoaded: boolean;
}) {
  const fieldStyle = [styles.lcdField, fontLoaded && styles.lcdSegmentFont, {
    width: Math.ceil(fieldAdvance(mask, fontLoaded) * size), fontSize: size, lineHeight: size + 2,
  }];
  return <View>
    {fontLoaded && <ThemedText aria-hidden selectable={false} allowFontScaling={false}
      style={[fieldStyle, styles.lcdInactive]}>{mask}</ThemedText>}
    <ThemedText type="code" allowFontScaling={false} style={fieldStyle}>{text}</ThemedText>
  </View>;
}

function DispenserGrid({ prices, areaKey, animate }: {
  prices: GridPrices; areaKey?: string; animate: boolean;
}) {
  const [width, setWidth] = useState(0);
  const [fontLoaded] = useFonts(lcdFonts);
  return <View style={styles.barPrices} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    <DispenserCards key={areaKey} prices={prices} animate={animate} width={width} fontLoaded={fontLoaded} />
  </View>;
}

function DispenserCards({ prices, animate, width, fontLoaded }: {
  prices: GridPrices;
  animate: boolean;
  width: number;
  fontLoaded: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  const initialReduceMotion = useReducedMotion();
  const [progress, setProgress] = useState(animate && !initialReduceMotion ? 0 : 1);
  const cards = dashboardFuels.map(fuel => {
    const range = prices[fuel.key];
    const low = range?.minPrice ?? range?.maxPrice ?? null;
    const high = range?.minPrice != null && range.maxPrice !== range.minPrice ? range.maxPrice : null;
    return { ...fuel, range, low, high };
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

  const wholeDigits = Math.max(3, ...cards.flatMap(({ low, high }) =>
    [low, high].map(value => value?.toFixed(2).split('.')[0].length ?? 0)));
  const amountMask = `${'8'.repeat(wholeDigits)}.88`;
  const amountAdvance = fieldAdvance(amountMask, fontLoaded);
  const separatorMask = '8';
  const rowWidth = cards.some(({ high }) => high !== null)
    ? 2 * amountAdvance + fieldAdvance(separatorMask, fontLoaded)
    : amountAdvance;
  const scale = Math.max(1, Math.min(fontScale, 1.6));
  const compact = width < 355;
  const railWidth = (compact ? 92 : 110) * scale;
  const glassWidth = width - 2 * panelInset - railGap - railWidth;
  const digitSize = Math.max(1, Math.min(38 * scale, (glassWidth - 2 * (glassInset + 1) - 3) / Math.max(1, rowWidth)));
  const rowHeight = Math.ceil(Math.max(36 * scale, digitSize + 6));
  const fraction = animate ? progress : 1;

  return <>
    <View aria-hidden style={{ width: railWidth }}>
      {cards.map(({ key, octane }) => <View key={key} style={[styles.plate, { height: rowHeight }]}>
        <ThemedText allowFontScaling={false} style={[styles.fuelType, { fontSize: (compact ? 9 : 11) * scale }]}>
          {octane ? 'Gasoline' : 'Diesel'}
        </ThemedText>
        {octane && <ThemedText allowFontScaling={false}
          style={[styles.octane, { fontSize: 10 * scale, lineHeight: 16 * scale }]}>{octane}</ThemedText>}
      </View>)}
    </View>
    <View style={styles.lcd}>
      <Image source={backlight} contentFit="fill" accessible={false} style={styles.lcdTexture} />
      {cards.map(({ key, label, range, low, high }) => {
        const price = range ? formatPrice(range).replaceAll('₱', '') : 'Not available';
        return <View key={key} accessible accessibilityLabel={`${label}, ${price}${low === null ? '' : ' pesos per liter'}`}
          style={[styles.lcdRow, { height: rowHeight }]}>
          <View aria-hidden style={styles.digits}>
            {low === null ? <LcdField text="-" mask={separatorMask} size={digitSize} fontLoaded={fontLoaded} /> :
              <LcdField text={(low * fraction).toFixed(2)} mask={amountMask} size={digitSize} fontLoaded={fontLoaded} />}
            {high !== null && <>
              <LcdField text="-" mask={separatorMask} size={digitSize} fontLoaded={fontLoaded} />
              <LcdField text={(high * fraction).toFixed(2)} mask={amountMask} size={digitSize} fontLoaded={fontLoaded} />
            </>}
          </View>
        </View>;
      })}
    </View>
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
  barPrices: { flexDirection: 'row', gap: railGap, padding: panelInset, width: '100%', backgroundColor: palette.backgroundElement },
  plate: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6,
    backgroundColor: palette.backgroundElement, borderBottomColor: palette.backgroundSelected, borderBottomWidth: StyleSheet.hairlineWidth },
  fuelType: { color: palette.text, fontWeight: '700', textTransform: 'uppercase' },
  octane: { color: FuelAccent, fontWeight: '700', paddingHorizontal: 4, borderRadius: 4, backgroundColor: palette.background },
  lcd: { flex: 1, minWidth: 0, justifyContent: 'center', overflow: 'hidden', backgroundColor: palette.background,
    borderRadius: 5, borderColor: palette.backgroundSelected, borderWidth: 1, paddingHorizontal: glassInset },
  lcdTexture: { ...StyleSheet.absoluteFill, opacity: 0.06 },
  lcdRow: { justifyContent: 'center', alignItems: 'flex-end' },
  digits: { flexDirection: 'row', alignItems: 'center' },
  lcdField: { color: FuelAccent, fontWeight: '700', textAlign: 'right' },
  lcdSegmentFont: { fontFamily: lcdFontFamily, fontWeight: '400', includeFontPadding: false },
  lcdInactive: { position: 'absolute', top: 0, left: 0, opacity: 0.12 },
  priceCaptionCompact: { fontSize: 12, lineHeight: 18 }, priceLabelNarrow: { minHeight: 36 },
  amount: { fontSize: 24, lineHeight: 32, fontWeight: '700', flexGrow: 1, fontVariant: ['tabular-nums'] },
  card: { padding: 20, borderRadius: 14, gap: 12 }, history: { gap: 12 }, toggle: { minHeight: 44, justifyContent: 'center' },
});
