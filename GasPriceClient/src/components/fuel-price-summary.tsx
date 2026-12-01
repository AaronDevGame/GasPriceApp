import { useEffect, useState } from 'react';
import { useFonts } from 'expo-font';
import { Image } from 'expo-image';
import { AccessibilityInfo, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Colors } from '@/constants/theme';
import { formatPrice, type Prices, type PricePoint, type DoeFuelPriceFeed } from '@/fuel/api';

function asOf(value: string) {
  return new Date(value).toLocaleDateString('en-PH', {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Manila',
  });
}
const fuels = [
  { key: 'diesel', label: 'Diesel' },
  { key: 'gasoline91', label: 'Gasoline 91' },
  { key: 'gasoline95', label: 'Gasoline 95' },
] as const;

type GridPrices = { [Fuel in keyof Prices]?: Prices[Fuel] | null };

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
const labelGap = 8;
const priceRed = '#D00018';
const separatorMask = '8';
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

export function DashboardFuelCards({ prices, wide, animate }: {
  prices: GridPrices;
  wide: boolean;
  animate: boolean;
}) {
  const [width, setWidth] = useState(0);
  const [fontLoaded] = useFonts(lcdFonts);
  const { fontScale } = useWindowDimensions();
  const initialReduceMotion = useReducedMotion();
  const [progress, setProgress] = useState(animate && !initialReduceMotion ? 0 : 1);
  const cards = fuels.map(fuel => {
    const range = prices[fuel.key];
    const low = range?.minPrice ?? range?.maxPrice ?? null;
    const high = range?.minPrice != null && range.maxPrice !== range.minPrice ? range.maxPrice : null;
    const lowMask = low?.toFixed(2).replace(/\d/g, '8') ?? separatorMask;
    const highMask = high?.toFixed(2).replace(/\d/g, '8') ?? '';
    return { ...fuel, range, low, high, lowMask, highMask };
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

  const rowWidth = Math.max(...cards.map(({ lowMask, highMask }) =>
    fieldAdvance(lowMask, fontLoaded) +
      (highMask ? fieldAdvance(separatorMask, fontLoaded) + fieldAdvance(highMask, fontLoaded) : 0)));
  const scale = Math.max(1, Math.min(fontScale, 1.6));
  const cardGap = wide ? 12 : 6;
  const cardInset = wide ? 12 : 4;
  const glassInset = wide ? 7 : 3;
  const labelWidth = wide ? 90 * scale : undefined;
  const cardWidth = (width - (fuels.length - 1) * cardGap) / fuels.length;
  const labelSpace = labelWidth === undefined ? 0 : labelWidth + labelGap;
  const displayWidth = cardWidth - labelSpace - 2 * (cardInset + glassInset + 2);
  const digitSize = Math.max(1, Math.min((wide ? 38 : 28) * scale, (displayWidth - 3) / rowWidth));
  const fraction = animate ? progress : 1;

  return <View style={[styles.dashboardCards, { gap: cardGap }]}
    onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {cards.map(({ key, label, range, low, high, lowMask, highMask }) => {
      const price = low === null || !range ? 'Not available' : `${formatPrice(range)}, pesos per liter`;
      return <View key={key} accessible accessibilityLabel={`${label}, ${price}`}
        style={[styles.dashboardCard, wide && styles.inlineDashboardCard, { paddingHorizontal: cardInset }]}>
        <ThemedText type="smallBold" numberOfLines={1} allowFontScaling={false}
          style={{ width: labelWidth, fontSize: (wide ? 14 : 11) * scale, lineHeight: (wide ? 20 : 16) * scale }}>{label}</ThemedText>
        <View aria-hidden style={[styles.lcd, wide && styles.inlineLcd, { paddingHorizontal: glassInset }]}>
          <Image source={backlight} contentFit="fill" accessible={false} style={styles.lcdTexture} />
          <View style={styles.digits}>
            {low === null ? <LcdField text="-" mask={separatorMask} size={digitSize} fontLoaded={fontLoaded} /> :
              <LcdField text={(low * fraction).toFixed(2)} mask={lowMask} size={digitSize} fontLoaded={fontLoaded} />}
            {high !== null && <>
              <LcdField text="-" mask={separatorMask} size={digitSize} fontLoaded={fontLoaded} />
              <LcdField text={(high * fraction).toFixed(2)} mask={highMask} size={digitSize} fontLoaded={fontLoaded} />
            </>}
          </View>
        </View>
      </View>;
    })}
  </View>;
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
        <ThemedText type="smallBold">{asOf(point.dataAsOf)}</ThemedText><HistoryGrid prices={point.prices} />
      </ThemedView>) : <ThemedText type="small" themeColor="textSecondary">{error ? 'Recent updates are temporarily unavailable.' : 'No new updates yet.'}</ThemedText>}
    </>}
  </View>;
}
const styles = StyleSheet.create({
  prices: { flexDirection: 'row', marginTop: 8 }, price: { flex: 1, minWidth: 0, gap: 4 },
  dashboardCards: { flexDirection: 'row' },
  dashboardCard: { flex: 1, minWidth: 0, alignItems: 'center', gap: 4, paddingVertical: 8, borderWidth: 1, borderRadius: 12,
    backgroundColor: palette.backgroundElement, borderColor: palette.backgroundSelected },
  inlineDashboardCard: { flexDirection: 'row', gap: labelGap, paddingVertical: 12, borderRadius: 20 },
  lcd: { overflow: 'hidden', backgroundColor: '#FFF4E2', borderRadius: 6, borderColor: '#E6D6C1', borderWidth: 1, paddingVertical: 2 },
  inlineLcd: { marginLeft: 'auto' },
  lcdTexture: { ...StyleSheet.absoluteFill, opacity: 0.06 },
  digits: { flexDirection: 'row', alignItems: 'center' },
  lcdField: { color: priceRed, fontWeight: '700', textAlign: 'right' },
  lcdSegmentFont: { fontFamily: lcdFontFamily, fontWeight: '400', includeFontPadding: false },
  lcdInactive: { position: 'absolute', top: 0, left: 0, opacity: 0.12 },
  priceCaptionCompact: { fontSize: 12, lineHeight: 18 }, priceLabelNarrow: { minHeight: 36 },
  amount: { fontSize: 24, lineHeight: 32, fontWeight: '700', flexGrow: 1, fontVariant: ['tabular-nums'] },
  card: { padding: 20, borderRadius: 14, gap: 12 }, history: { gap: 12 }, toggle: { minHeight: 44, justifyContent: 'center' },
});
