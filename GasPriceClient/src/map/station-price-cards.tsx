import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { project } from './geometry';
import type { LabelRectangle } from './labels';
import { cityLabelControls } from './mobile-city-labels';
import { stationDirections, type StationMarker } from './stations';
import { stationPin } from './station-pin';
import type { StationPricing } from './station-prices';
import type { Point, Viewport } from './types';

type StationPriceRows = NonNullable<ReturnType<StationPricing['lookup']>>['rows'];
const cardSize = { width: 132, height: 84 };

function PriceRows({ rows }: { rows: StationPriceRows }) {
  return rows.map(({ label, price }) => <View key={label} style={styles.row}>
    <Text maxFontSizeMultiplier={1.1} style={styles.grade}>{label}</Text>
    <Text maxFontSizeMultiplier={1.1} style={styles.amount}>{price}</Text>
  </View>);
}

export function StationPriceCards({ viewport, stations, userPoint, locationControlWidth, hasZoomControl, pricing }: {
  viewport: Viewport; stations: readonly StationMarker[]; userPoint?: Point | null;
  locationControlWidth: number; hasZoomControl: boolean; pricing: StationPricing;
}) {
  const { source, lookup, open } = pricing;
  if (!source) return null;
  const { width, height } = viewport;
  const obstacles: LabelRectangle[] = cityLabelControls(viewport, locationControlWidth, hasZoomControl);
  if (userPoint) {
    const [x, y] = project(userPoint, viewport);
    obstacles.push({ x, y, width: 16, height: 16 });
  }
  const positions = stations.map(station => ({ station, point: project([station.lng, station.lat], viewport) }));
  const pinHeight = stationPin.height;
  for (const { point: [x, y] } of positions) {
    obstacles.push({ x, y: y - stationPin.anchor.y + pinHeight / 2, width: stationPin.width, height: pinHeight });
  }
  const { width: w, height: h } = cardSize;
  const clear = (x: number, y: number) => x - w / 2 >= 4 && y - h / 2 >= 4 &&
    x + w / 2 <= width - 4 && y + h / 2 <= height - 4 &&
    obstacles.every(obstacle => Math.abs(x - obstacle.x) >= (w + obstacle.width) / 2 + 4 ||
      Math.abs(y - obstacle.y) >= (h + obstacle.height) / 2 + 4);

  return <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
    {positions.map(({ station, point: [x, y] }) => {
      const company = station.count === 1 ? lookup(station.name) : undefined;
      if (!company) return null;
      const side = stationPin.width / 2 + w / 2 + 4;
      const candidates = [[x, y - stationPin.anchor.y - h / 2 - 4], [x, y + h / 2 + 6],
        [x + side, y - 16], [x - side, y - 16]];
      const position = candidates.find(([cx, cy]) => clear(cx, cy));
      if (!position) return null;
      const [cx, cy] = position;
      obstacles.push({ x: cx, y: cy, ...cardSize });
      return <Pressable key={station.id} accessibilityRole="button" onPress={() => open(station)}
        accessibilityLabel={`${station.name}, ${source.label}, pesos per liter. ${company.rows.map(row => `${row.label} ${row.price}`).join(', ')}`}
        style={[styles.card, cardSize, { left: cx - w / 2, top: cy - h / 2 }]}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.company}>{company.name}</Text>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.source}>{source.label} · ₱/L</Text>
        <PriceRows rows={company.rows} />
      </Pressable>;
    })}
  </View>;
}

export function StationPriceDetails({ station, pricing, close }: { station: StationMarker; pricing: StationPricing; close(): void }) {
  return <View style={styles.details}>
    <View style={styles.detailsHeader}>
      <Text accessibilityRole="header" style={styles.detailsTitle}>
        {station.count > 1 ? `${station.count} fuel stations` : station.name}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Close station prices" onPress={close} style={styles.action}>
        <Text style={styles.link}>Close</Text>
      </Pressable>
    </View>
    <ScrollView nestedScrollEnabled style={styles.detailsScroll} contentContainerStyle={styles.detailsContent}>
      {(station.members ?? [station]).map(member => {
        const company = pricing.lookup(member.name);
        return <View key={member.id} style={styles.detailsStation}>
          {station.count > 1 && <Text style={styles.detailsTitle}>{member.name}</Text>}
          {company && pricing.source ? <>
            <Text style={styles.grade}>{pricing.source.label} · {company.name} · ₱/L</Text>
            <PriceRows rows={company.rows} />
          </> : <Text style={styles.grade}>Company prices unavailable</Text>}
          <Pressable accessibilityRole="link" accessibilityLabel={`Get directions to ${member.name}`}
            onPress={() => void Linking.openURL(stationDirections(member))} style={styles.action}>
            <Text style={styles.link}>Get directions</Text>
          </Pressable>
        </View>;
      })}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  card: { position: 'absolute', borderWidth: 1, borderColor: '#8395AA', borderRadius: 7,
    backgroundColor: '#1A2029', paddingHorizontal: 6, paddingVertical: 4 },
  company: { color: '#F0F4FA', fontSize: 11, lineHeight: 14, fontWeight: '700' },
  source: { color: '#B3C0D0', fontSize: 10, lineHeight: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 4, alignItems: 'baseline' },
  grade: { color: '#C6D2E1', fontSize: 11, lineHeight: 14 },
  amount: { color: '#F0F4FA', fontSize: 11, lineHeight: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  details: { position: 'absolute', bottom: 28, left: 12, right: 12, maxWidth: 380, zIndex: 15,
    backgroundColor: '#1A2029', borderColor: '#8395AA', borderWidth: 1, borderRadius: 10 },
  detailsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12 },
  detailsTitle: { color: '#F0F4FA', fontSize: 14, fontWeight: '700', flexShrink: 1 },
  detailsScroll: { maxHeight: 210 },
  detailsContent: { paddingHorizontal: 12, gap: 10 },
  detailsStation: { gap: 3, paddingVertical: 4, borderTopWidth: 1, borderColor: '#465568' },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { color: '#8FC2FF', fontWeight: '600', fontSize: 13 },
});
