import { useState } from 'react';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';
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

export function PriceGrid({ prices, compactBar = false }: {
  prices: { [Fuel in keyof Prices]?: Prices[Fuel] | null };
  compactBar?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const compact = width < 360;
  const gap = compactBar ? 6 : compact ? 8 : 12;
  const columnWidth = (width - 2 * gap) / 3 - (compactBar ? 14 : 0);
  const amountSize = compactBar ? (compact ? 17 : 24) : width < 280 ? 16 : compact ? 20 : 24;
  return <View style={[styles.prices, compactBar && styles.barPrices, { gap }]} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {fuels.map(({ key, label, shortLabel, nozzle }) => {
      const range = prices[key];
      const price = range ? formatPrice(range) : 'Not available';
      const formatted = compactBar ? (price === 'Not available' ? '—' : price.replace('–₱', '–')) : price;
      const isRange = formatted.includes('–');
      // Reserve up to 0.65 em per character for the tabular price text.
      const fontSize = isRange && columnWidth > 0
        ? Math.min(amountSize, Math.floor(columnWidth / (formatted.length * 0.65)))
        : amountSize;
      return <View key={key} style={[styles.price, compactBar && styles.barPrice]}
        accessible={compactBar || undefined}
        accessibilityLabel={compactBar ? `${label}, ${price}${price === 'Not available' ? '' : ' per liter'}` : undefined}>
        {compactBar ? <View style={styles.barLabel}>
          <Image source={nozzle} style={styles.nozzle} accessible={false} />
          <ThemedText type="smallBold" style={styles.barCaption}>{shortLabel}</ThemedText>
        </View> : <ThemedText type="small" themeColor="textSecondary"
          style={[compact && styles.priceCaptionCompact, width < 280 && styles.priceLabelNarrow]}>{label}</ThemedText>}
        <ThemedText numberOfLines={isRange ? 1 : undefined} adjustsFontSizeToFit={isRange}
          style={[styles.amount, { fontSize, lineHeight: fontSize + (compactBar ? 4 : 8) }]}>{formatted}</ThemedText>
        {!compactBar && <ThemedText type="small" themeColor="textSecondary" style={compact && styles.priceCaptionCompact}>per liter</ThemedText>}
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
        <ThemedText type="smallBold">{asOf(point.dataAsOf)}</ThemedText><PriceGrid prices={point.prices} />
      </ThemedView>) : <ThemedText type="small" themeColor="textSecondary">{error ? 'Recent updates are temporarily unavailable.' : 'No new updates yet.'}</ThemedText>}
    </>}
  </View>;
}
const styles = StyleSheet.create({
  prices: { flexDirection: 'row', marginTop: 8 }, price: { flex: 1, minWidth: 0, gap: 4 },
  barPrices: { marginTop: 0 },
  barPrice: { backgroundColor: colors.inset, borderColor: colors.border, borderWidth: 1,
    borderRadius: 12, paddingHorizontal: 6, paddingVertical: 8, gap: 5 },
  barLabel: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  nozzle: { width: 16, height: 16 },
  barCaption: { color: colors.muted, fontSize: 12, lineHeight: 16 },
  priceCaptionCompact: { fontSize: 12, lineHeight: 18 }, priceLabelNarrow: { minHeight: 36 },
  amount: { fontSize: 24, lineHeight: 32, fontWeight: '700', flexGrow: 1, fontVariant: ['tabular-nums'] },
  card: { padding: 20, borderRadius: 14, gap: 12 }, history: { gap: 12 }, toggle: { minHeight: 44, justifyContent: 'center' },
});
