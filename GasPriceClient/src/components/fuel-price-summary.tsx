import { useEffect, useState } from 'react';
import { useFonts } from 'expo-font';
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
  { key: 'gasoline95', label: 'Gasoline 95', shortLabel: 'RON 95', nozzle: fuelNozzles.gasoline95 },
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

const lcdInk = '#1d280e';
const lcdFontFamily = 'GasUpLCD';
const lcdFonts = { [lcdFontFamily]: require('../../assets/fonts/gasup-lcd.ttf') };
const lcdBacklights = {
  diesel: require('../../assets/images/fuel-lcd-backlight.png'),
  gasoline91: require('../../assets/images/fuel-lcd-backlight-worn.png'),
  gasoline95: require('../../assets/images/fuel-lcd-backlight-cracked.png'),
};
const cardGap = 6;
const cardPadding = 6;
const lcdPadding = 3;
const dashAdvance = 0.82;
const countDuration = 900;
const minimumInlineDigitSize = 16.5;

function LcdSymbol({ symbol, size, fontLoaded }: { symbol: string; size: number; fontLoaded: boolean }) {
  return <ThemedText allowFontScaling={false} style={[styles.lcdSymbol, fontLoaded && styles.lcdSegmentFont, {
    width: size * dashAdvance, fontSize: fontLoaded ? size : size * 0.75, lineHeight: size + 2,
  }]}>{symbol}</ThemedText>;
}

function numberAdvance(amount: string, fontLoaded: boolean) {
  if (!amount) return 0;
  // The custom font reserves 530 units for digits and 220 for the decimal point.
  return fontLoaded ? (amount.length - 1) * 0.53 + 0.22 : amount.length * 0.64;
}

function LcdNumber({ value, target, size, fontLoaded }: {
  value: number; target: string; size: number; fontLoaded: boolean;
}) {
  const numberStyle = [styles.lcdNumber,
    fontLoaded && styles.lcdSegmentFont,
    { width: Math.ceil(numberAdvance(target, fontLoaded) * size), fontSize: size, lineHeight: size + 2 },
  ];
  return <View>
    {fontLoaded && <ThemedText aria-hidden selectable={false} allowFontScaling={false}
      style={[numberStyle, styles.lcdInactive]}>{target.replace(/\d/g, '8')}</ThemedText>}
    <ThemedText type="code" allowFontScaling={false} style={numberStyle}>{value.toFixed(2)}</ThemedText>
  </View>;
}

function DispenserGrid({ prices, areaKey, animate }: { prices: GridPrices; areaKey?: string; animate: boolean }) {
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

  const rowWidth = Math.max(...cards.map(({ lowText, highText }) =>
    numberAdvance(lowText, fontLoaded) + (highText ? dashAdvance + numberAdvance(highText, fontLoaded) : 0)));
  const singleWidth = Math.max(...cards.flatMap(({ lowText, highText }) =>
    [numberAdvance(lowText, fontLoaded), numberAdvance(highText, fontLoaded)]));
  const innerWidth = (width - 2 * cardGap) / 3 - 2 * (cardPadding + lcdPadding + 2);
  const scale = Math.max(1, fontScale);
  const stacked = cards.some(({ high }) => high !== null) && innerWidth < rowWidth * minimumInlineDigitSize * scale;
  const digitSize = width > 0
    ? Math.max(1, Math.min((stacked ? 27 : 34) * scale, innerWidth / Math.max(1, stacked ? singleWidth : rowWidth)))
    : 18;
  const fraction = animate ? progress : 1;

  return <>
    {cards.map(({ key, label, shortLabel, nozzle, range, low, high, lowText, highText }) => {
      const price = range ? formatPrice(range).replaceAll('₱', '') : 'Not available';
      return <View key={key} style={[styles.price, styles.barPrice]} accessible
        accessibilityLabel={`${label}, ${price}${low === null ? '' : ' pesos per liter'}`}>
        <View aria-hidden style={styles.barLabel}>
          <Image source={nozzle} style={styles.nozzle} accessible={false} />
          <ThemedText type="smallBold" style={styles.barCaption}>{shortLabel}</ThemedText>
        </View>
        <View aria-hidden style={styles.lcd}>
          <Image source={lcdBacklights[key]} contentFit="fill" accessible={false} style={StyleSheet.absoluteFill} />
          {low === null ? <LcdSymbol symbol="—" size={digitSize} fontLoaded={fontLoaded} /> : stacked && high !== null ? [
            { caption: 'Low', value: low, target: lowText },
            { caption: 'High', value: high, target: highText },
          ].map(({ caption, value, target }) => <View key={caption} style={styles.lcdEndpoint}>
            <ThemedText style={styles.lcdLabel}>{caption}</ThemedText>
            <LcdNumber value={value * fraction} target={target} size={digitSize} fontLoaded={fontLoaded} />
          </View>) : <View style={styles.lcdRow}>
            <LcdNumber value={low * fraction} target={lowText} size={digitSize} fontLoaded={fontLoaded} />
            {high !== null && <>
              <LcdSymbol symbol="–" size={digitSize} fontLoaded={fontLoaded} />
              <LcdNumber value={high * fraction} target={highText} size={digitSize} fontLoaded={fontLoaded} />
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
  lcd: { flexGrow: 1, minHeight: 34, alignItems: 'center', justifyContent: 'center', gap: 4, overflow: 'hidden',
    backgroundColor: '#a3bb48', borderRadius: 5, borderWidth: 1, borderColor: '#64762e', borderTopWidth: 2,
    borderTopColor: '#3b491c', borderBottomColor: '#abb95e', paddingHorizontal: lcdPadding, paddingVertical: 5 },
  lcdRow: { flexDirection: 'row', alignItems: 'center' },
  lcdEndpoint: { alignItems: 'center', gap: 2 },
  lcdSymbol: { color: lcdInk, fontWeight: '700', textAlign: 'center' },
  lcdNumber: { color: lcdInk, fontWeight: '700', textAlign: 'right' },
  lcdSegmentFont: { fontFamily: lcdFontFamily, fontWeight: '400', includeFontPadding: false },
  lcdInactive: { position: 'absolute', top: 0, left: 0, opacity: 0.16 },
  lcdLabel: { color: lcdInk, fontSize: 10, lineHeight: 14, fontWeight: '600' },
  priceCaptionCompact: { fontSize: 12, lineHeight: 18 }, priceLabelNarrow: { minHeight: 36 },
  amount: { fontSize: 24, lineHeight: 32, fontWeight: '700', flexGrow: 1, fontVariant: ['tabular-nums'] },
  card: { padding: 20, borderRadius: 14, gap: 12 }, history: { gap: 12 }, toggle: { minHeight: 44, justifyContent: 'center' },
});
