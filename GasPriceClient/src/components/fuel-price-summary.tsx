import { useEffect, useState } from 'react';
import { useFonts } from 'expo-font';
import { Image } from 'expo-image';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { formatPrice, type Prices, type PricePoint, type DoeFuelPriceFeed } from '@/fuel/api';

function asOf(value: string) {
  return new Date(value).toLocaleDateString('en-PH', {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Manila',
  });
}
const fuels = [
  { key: 'diesel', label: 'Diesel', octane: null, stripe: '#BA9A42' },
  { key: 'gasoline91', label: 'Gasoline 91', octane: '91', stripe: '#337850' },
  { key: 'gasoline95', label: 'Gasoline 95', octane: '95', stripe: '#A93D33' },
] as const;

type GridPrices = { [Fuel in keyof Prices]?: Prices[Fuel] | null };

export function PriceGrid({ prices, compactBar = false, areaKey, animate = false, reflectionOffset }: {
  prices: GridPrices;
  compactBar?: boolean;
  areaKey?: string;
  animate?: boolean;
  reflectionOffset?: SharedValue<number>;
}) {
  return compactBar
    ? <DispenserGrid prices={prices} areaKey={areaKey} animate={animate} reflectionOffset={reflectionOffset} />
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

const lcdInk = '#282828';
const lcdFontFamily = 'GasUpLCD';
const lcdFonts = { [lcdFontFamily]: require('../../assets/fonts/gasup-lcd.ttf') };
const backlight = require('../../assets/images/fuel-lcd-backlight-worn.png');
const panelInset = 5;
const railGap = 5;
const glassInset = 7;
const dashAdvance = 0.82;
const countDuration = 900;

const reflectionGradient = 'linear-gradient(180deg, transparent 29%, rgba(77, 81, 85, 0.06) 38%, rgba(255, 255, 255, 0.20) 43%, rgba(255, 255, 255, 0.09) 52%, transparent 65%)';

function LcdGlass({ width, offset }: { width: number; offset?: SharedValue<number> }) {
  const reflection = useAnimatedStyle(() => {
    const scroll = Math.max(0, offset?.value ?? 0);
    // The reflection moves fastest near the top and settles into a shallow angle further down.
    const progress = scroll / (scroll + 220);
    return {
      transform: [
        { translateX: width * (progress - 0.5) * 0.34 },
        { translateY: -4 + 20 * progress },
        { rotate: `${-14 + progress * 22}deg` },
      ],
    };
  });
  return <View aria-hidden style={styles.lcdGlass}>
    <Animated.View style={[styles.lcdReflection, reflection]} />
    <View style={styles.lcdGlassEdge} />
  </View>;
}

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

function DispenserGrid({ prices, areaKey, animate, reflectionOffset }: {
  prices: GridPrices; areaKey?: string; animate: boolean; reflectionOffset?: SharedValue<number>;
}) {
  const [width, setWidth] = useState(0);
  const [fontLoaded] = useFonts(lcdFonts);
  const initialReduceMotion = useReducedMotion();
  const [reduceMotion, setReduceMotion] = useState(initialReduceMotion);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduceMotion(value); },
      () => { /* Keep the startup preference if the accessibility query fails. */ });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { active = false; subscription?.remove(); };
  }, []);
  return <View style={styles.barPrices} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    <DispenserCards key={areaKey} prices={prices} animate={animate} width={width} fontLoaded={fontLoaded}
      reflectionOffset={reduceMotion ? undefined : reflectionOffset} />
  </View>;
}

function DispenserCards({ prices, animate, width, fontLoaded, reflectionOffset }: {
  prices: GridPrices;
  animate: boolean;
  width: number;
  fontLoaded: boolean;
  reflectionOffset?: SharedValue<number>;
}) {
  const { fontScale } = useWindowDimensions();
  const initialReduceMotion = useReducedMotion();
  const [progress, setProgress] = useState(animate && !initialReduceMotion ? 0 : 1);
  const cards = [fuels[1], fuels[2], fuels[0]].map(fuel => {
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
  const scale = Math.max(1, Math.min(fontScale, 1.6));
  const compact = width < 355;
  const railWidth = (compact ? 92 : 110) * scale;
  const glassWidth = width - 2 * (panelInset + 1) - railGap - railWidth;
  const digitSize = Math.max(1, Math.min(38 * scale, (glassWidth - 2 * (glassInset + 1) - 3) / Math.max(1, rowWidth)));
  const rowHeight = Math.ceil(Math.max(36 * scale, digitSize + 6));
  const fraction = animate ? progress : 1;

  return <>
    <View aria-hidden style={{ width: railWidth }}>
      {cards.map(({ key, octane, stripe }) => <View key={key} style={[styles.plate, { height: rowHeight, borderLeftColor: stripe }]}>
        <ThemedText allowFontScaling={false} style={[styles.fuelType, { fontSize: (compact ? 9 : 11) * scale }]}>
          {octane ? 'Gasoline' : 'Diesel'}
        </ThemedText>
        {octane && <View style={[styles.decal, { width: 30 * scale, height: 30 * scale }]}>
          <ThemedText allowFontScaling={false} style={[styles.ron, { backgroundColor: stripe, fontSize: 7 * scale, lineHeight: 9 * scale }]}>RON</ThemedText>
          <ThemedText allowFontScaling={false} style={[styles.octane, { fontSize: 19 * scale, lineHeight: 19 * scale }]}>{octane}</ThemedText>
        </View>}
      </View>)}
    </View>
    <View style={styles.lcd}>
      <Image source={backlight} contentFit="fill" accessible={false} style={StyleSheet.absoluteFill} />
      {cards.map(({ key, label, range, low, high, lowText, highText }) => {
        const price = range ? formatPrice(range).replaceAll('₱', '') : 'Not available';
        return <View key={key} accessible accessibilityLabel={`${label}, ${price}${low === null ? '' : ' pesos per liter'}`}
          style={[styles.lcdRow, { height: rowHeight }]}>
          <View aria-hidden style={styles.digits}>
            {low === null ? <LcdSymbol symbol="—" size={digitSize} fontLoaded={fontLoaded} /> :
              <LcdNumber value={low * fraction} target={lowText} size={digitSize} fontLoaded={fontLoaded} />}
            {high !== null && <>
              <LcdSymbol symbol="–" size={digitSize} fontLoaded={fontLoaded} />
              <LcdNumber value={high * fraction} target={highText} size={digitSize} fontLoaded={fontLoaded} />
            </>}
          </View>
        </View>;
      })}
      <LcdGlass width={Math.max(0, glassWidth)} offset={reflectionOffset} />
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
  barPrices: { flexDirection: 'row', gap: railGap, padding: panelInset, alignSelf: 'flex-end',
    width: '100%', maxWidth: 405, backgroundColor: '#363837', borderWidth: 1, borderColor: '#5F605D', borderRadius: 4 },
  plate: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 3,
    backgroundColor: '#D4D2C9', borderLeftWidth: 3, borderBottomColor: '#60615B', borderBottomWidth: StyleSheet.hairlineWidth },
  fuelType: { color: '#242622', fontWeight: '700', textTransform: 'uppercase' },
  decal: { backgroundColor: '#E8CA66', borderColor: '#444437', borderWidth: 1, justifyContent: 'center' },
  ron: { color: '#FFFDF3', textAlign: 'center', fontWeight: '700', includeFontPadding: false },
  octane: { color: '#22241F', textAlign: 'center', fontWeight: '900', includeFontPadding: false },
  lcd: { flex: 1, minWidth: 0, justifyContent: 'center', overflow: 'hidden', backgroundColor: '#dedede',
    borderRadius: 2, borderColor: '#787878', borderLeftWidth: 1, borderRightWidth: 1, paddingHorizontal: glassInset },
  lcdGlass: { ...StyleSheet.absoluteFill, overflow: 'hidden', pointerEvents: 'none' },
  lcdReflection: { position: 'absolute', width: '170%', height: '170%', left: '-35%', top: '-35%',
    ...(Platform.OS === 'web' ? { backgroundImage: reflectionGradient } : { experimental_backgroundImage: reflectionGradient }) },
  lcdGlassEdge: { position: 'absolute', top: 0, left: 0, right: 0, height: 1, backgroundColor: 'rgba(255, 255, 255, 0.72)' },
  lcdRow: { justifyContent: 'center', alignItems: 'flex-end' },
  digits: { flexDirection: 'row', alignItems: 'center' },
  lcdSymbol: { color: lcdInk, fontWeight: '700', textAlign: 'center' },
  lcdNumber: { color: lcdInk, fontWeight: '700', textAlign: 'right' },
  lcdSegmentFont: { fontFamily: lcdFontFamily, fontWeight: '400', includeFontPadding: false },
  lcdInactive: { position: 'absolute', top: 0, left: 0, opacity: 0.16 },
  priceCaptionCompact: { fontSize: 12, lineHeight: 18 }, priceLabelNarrow: { minHeight: 36 },
  amount: { fontSize: 24, lineHeight: 32, fontWeight: '700', flexGrow: 1, fontVariant: ['tabular-nums'] },
  card: { padding: 20, borderRadius: 14, gap: 12 }, history: { gap: 12 }, toggle: { minHeight: 44, justifyContent: 'center' },
});
