import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { formatPrice, type Prices, type PricePoint } from '@/fuel/api';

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
  priceCaptionCompact: { fontSize: 12, lineHeight: 18 }, priceLabelNarrow: { minHeight: 36 },
  amount: { fontSize: 24, lineHeight: 32, fontWeight: '700', flexGrow: 1, fontVariant: ['tabular-nums'] },
  card: { padding: 20, borderRadius: 14, gap: 12 }, history: { gap: 12 }, toggle: { minHeight: 44, justifyContent: 'center' },
});
