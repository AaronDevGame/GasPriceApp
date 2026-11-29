import { useMemo } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { drivingRouteSummary, type DrivingRoute } from './driving-route';
import { project } from './geometry';
import { placeStationCards } from './station-card-layout';
import { stationDirections, type Station, type StationMarker } from './stations';
import { stationCard, stationPricesUnavailable, type StationPricing } from './station-prices';
import type { Point, Viewport } from './types';

type StationPriceRows = NonNullable<ReturnType<StationPricing['lookup']>>['rows'];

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
  const cards = useMemo(() => stations.map(station => stationCard(station, { source, lookup, open })),
    [stations, source, lookup, open]);
  const positions = placeStationCards(cards, viewport, point => project(point, viewport),
    userPoint && project(userPoint, viewport), locationControlWidth, hasZoomControl);

  return <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
    {cards.map(({ station, names, rows, status, interactive }) => {
      const position = positions.get(station.id);
      if (!position) return null;
      const { x, y, width, height } = position;
      const style = [styles.card, { width, height, transform: [{ translateX: x - width / 2 }, { translateY: y - height / 2 }] }];
      const contents = <>
        {names.map((name, index) => <Text key={index} numberOfLines={1} maxFontSizeMultiplier={1}
          style={styles.company}>{name}</Text>)}
        <Text numberOfLines={1} maxFontSizeMultiplier={1} style={styles.source}>{status}</Text>
        {rows && <PriceRows rows={rows} />}
      </>;
      return interactive
        ? <Pressable key={station.id} accessibilityRole="button" onPress={() => open(station)} style={style}>
          {contents}
        </Pressable>
        : <View key={station.id} pointerEvents="none" style={style}>{contents}</View>;
    })}
  </View>;
}

export type StationDirectionsState = { stationId: string } & (
  { route: DrivingRoute; message?: never; loading?: never } |
  { route?: never; message: string; loading?: boolean }
);

export function StationPriceDetails({ station, source, lookup, directions, getDirections, close }:
  Pick<StationPricing, 'source' | 'lookup'> & {
    station: StationMarker; directions: StationDirectionsState | null;
    getDirections(station: Station): void; close(): void;
  }) {
  return <View style={styles.details}>
    <View style={styles.detailsHeader}>
      <Text accessibilityRole="header" style={styles.detailsTitle}>
        {station.count > 1 ? `${station.count} fuel stations` : station.name}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Close station details" onPress={close} style={styles.action}>
        <Text style={styles.link}>Close</Text>
      </Pressable>
    </View>
    <ScrollView nestedScrollEnabled style={styles.detailsScroll} contentContainerStyle={styles.detailsContent}>
      {(station.members ?? [station]).map(member => {
        const company = lookup(member.name);
        const trip = directions?.stationId === member.id ? directions : null;
        return <View key={member.id} style={styles.detailsStation}>
          {station.count > 1 && <Text style={styles.detailsTitle}>{member.name}</Text>}
          {company && source ? <>
            <Text style={styles.grade}>{source.label} · {company.name} · ₱/L</Text>
            <PriceRows rows={company.rows} />
          </> : <Text style={styles.grade}>{stationPricesUnavailable}</Text>}
          <Pressable accessibilityRole="button" accessibilityLabel={`Get directions to ${member.name}`}
            accessibilityState={{ disabled: trip?.loading }} disabled={trip?.loading}
            onPress={() => getDirections(member)} style={styles.action}>
            <Text style={styles.link}>Get directions</Text>
          </Pressable>
          {trip && <Text style={trip.route ? styles.trip : styles.grade} accessibilityLiveRegion="polite"
            accessibilityRole={trip.message && !trip.loading ? 'alert' : undefined}>
            {trip.route ? drivingRouteSummary(trip.route) : trip.message}
          </Text>}
          <Pressable accessibilityRole="link" accessibilityLabel={`Open ${member.name} in Google Maps`}
            onPress={() => void Linking.openURL(stationDirections(member))} style={styles.action}>
            <Text style={styles.link}>Open in Google Maps</Text>
          </Pressable>
          {trip?.route && <View style={styles.credits}>
            <Text accessibilityRole="link" style={styles.grade} onPress={() => void Linking.openURL('https://www.geoapify.com/')}>
              Powered by Geoapify
            </Text>
            <Text accessibilityRole="link" style={styles.grade} onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}>
              © OpenStreetMap contributors
            </Text>
          </View>}
        </View>;
      })}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  card: { position: 'absolute', left: 0, top: 0, borderWidth: 1, borderColor: '#8395AA', borderRadius: 7,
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
  // Leave room for scrollbars that overlay the scroll view on some platforms.
  detailsContent: { paddingStart: 12, paddingEnd: 20, gap: 10 },
  detailsStation: { gap: 3, paddingVertical: 4, borderTopWidth: 1, borderColor: '#465568' },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { color: '#8FC2FF', fontWeight: '600', fontSize: 13 },
  trip: { color: '#F0F4FA', fontWeight: '600', fontSize: 13 },
  credits: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 },
});
