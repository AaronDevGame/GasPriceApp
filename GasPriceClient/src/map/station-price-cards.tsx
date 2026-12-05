import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { StationLogo } from '@/components/station-brand';
import { stationMapBrand } from '@/fuel/station-brands';
import { Colors, FuelAccent } from '@/constants/theme';
import { fuelNozzles } from '@/fuel/nozzles';
import { fuelPriceColors as colors } from '@/fuel/fuel-price-colors';

import { drivingRouteSummary, type DrivingRoute } from './driving-route';
import { project } from './geometry';
import { mapLabelFontWeight, mapLabelFuelColors } from './labels';
import { cityCardInset } from './mobile-city-labels';
import { placeStationCards } from './station-card-layout';
import { currentStationReports, fuelGrades, type PublishedStationPrice } from './station-report-api';
import { StationReportForm } from './station-report-form';
import { isSelectedStation, stationDirections, type Station, type StationMarker } from './stations';
import { stationCard, stationCardContentKey, stationCompanyPrice, stationPricesUnavailable, type StationCard, type StationPricing } from './station-prices';
import type { Point, Viewport } from './types';

type StationPriceRows = NonNullable<ReturnType<StationPricing['lookup']>>['rows'];

const stationObservation = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

function PublishedPrices({ prices }: { prices: PublishedStationPrice[] }) {
  return fuelGrades.map(({ fuelGrade, label, fuel }) => {
    const price = prices.find(row => row.fuelGrade === fuelGrade);
    if (!price) return null;
    return <View key={fuelGrade}>
      <PriceRows rows={[{ label, fuel, price: `₱${price.pricePerLiter.toFixed(2)}/L`, range: undefined }]} />
      <Text style={styles.source}>
        {price.source === 'admin' ? 'Admin report' : 'Community report'} · {stationObservation.format(new Date(price.observedAt))} PHT
      </Text>
    </View>;
  });
}

function PriceRows({ rows }: { rows: StationPriceRows }) {
  return rows.map(({ label, price, fuel, range }) => <View key={label} style={styles.row}>
    <View style={styles.fuelLabel}>
      <Image source={fuelNozzles[fuel]} style={styles.nozzle} contentFit="contain" accessible={false} />
      <Text maxFontSizeMultiplier={1.1} style={[styles.grade, styles[fuel]]}>{label}</Text>
    </View>
    <Text maxFontSizeMultiplier={1.1} style={[styles.amount, styles.detailsAmount]}>{range ? `₱${price}` : price}</Text>
  </View>);
}

function StationHeading({ station: { id, name }, compact = false, header = false }: { station: Station; compact?: boolean; header?: boolean }) {
  const brand = stationMapBrand(name, id);
  return <View style={styles.stationHeading}>
    {brand?.logo && <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <StationLogo {...brand} size={compact ? 14 : 22} />
    </View>}
    <Text accessibilityRole={header ? 'header' : undefined} maxFontSizeMultiplier={compact ? 1 : undefined}
      style={compact ? styles.company : styles.detailsTitle}>{name}</Text>
  </View>;
}

function StationCardContents({ card }: { card: StationCard }) {
  const { status, rows } = card;
  return <>
    {(card.station.members ?? [card.station]).map(station => <StationHeading key={station.id} station={station} compact />)}
    {status && <Text maxFontSizeMultiplier={1} style={styles.source}>{status}</Text>}
    {!!rows.length && <View style={styles.cardPrices}>{rows.map(({ label, price, fuel }) => <View key={label} style={styles.cardPrice}>
      <Text maxFontSizeMultiplier={1.1} style={[styles.grade, styles[fuel]]}>{label}</Text>
      <Text maxFontSizeMultiplier={1.1} style={styles.amount}>{price}</Text>
    </View>)}</View>}
  </>;
}

export function StationPriceCards({ viewport, stations, cardStations, userPoint, pricing }: {
  viewport: Viewport; stations: readonly StationMarker[]; cardStations: readonly StationMarker[]; userPoint?: Point | null;
  pricing: StationPricing;
}) {
  const { open, selection } = pricing;
  const maxWidth = Math.max(0, viewport.width - 2 * cityCardInset);
  const cards = useMemo(() => cardStations.map(station => stationCard(station, pricing)), [cardStations, pricing]);
  const [measurements, setMeasurements] = useState<ReadonlyMap<string, { key: string; width: number; height: number }>>(new Map());
  const sizes = new Map<string, { width: number; height: number }>();
  const pending = cards.flatMap(card => {
    const key = `${maxWidth}:${stationCardContentKey(card)}`;
    const measured = measurements.get(card.station.id);
    if (measured?.key !== key) return [{ card, key }];
    sizes.set(card.station.id, measured);
    return [];
  });
  const positions = placeStationCards(cards, stations, viewport, sizes, point => project(point, viewport),
    userPoint && project(userPoint, viewport), undefined, selection);

  return <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
    {!!pending.length && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.measurements]}>
      {pending.map(({ card, key }) => <View key={card.station.id + key}
        style={[styles.card, styles.measureCard, { maxWidth }]}
        onLayout={({ nativeEvent: { layout: { width, height } } }) => {
          setMeasurements(old => new Map(old).set(card.station.id, { key, width: Math.ceil(width), height: Math.ceil(height) }));
        }}>
        <StationCardContents card={card} />
      </View>)}
    </View>}
    {cards.map(card => {
      const { station } = card;
      const position = positions.get(station.id);
      if (!position?.visible) return null;
      const { x, y, width, height } = position;
      const selected = isSelectedStation(station, selection);
      const style = [styles.card, selected && styles.selectedCard];
      return <View key={station.id} pointerEvents="box-none" style={[
        styles.cardPosition, { left: x - width / 2, top: y - height / 2, width, height }, selected && styles.selectedPosition,
      ]}>
        <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={() => open(station)} style={style}>
          <StationCardContents card={card} />
        </Pressable>
      </View>;
    })}
  </View>;
}

export type StationDirectionsState = { stationId: string } & (
  { route: DrivingRoute; message?: never; loading?: never } |
  { route?: never; message: string; loading?: boolean }
);

export function StationPriceDetails({ station, source, priceFor, lookup, directions, getDirections, close }:
  Pick<StationPricing, 'source' | 'priceFor' | 'lookup'> & {
    station: StationMarker; directions: StationDirectionsState | null;
    getDirections(station: Station): void; close(): void;
  }) {
  const [navigationError, setNavigationError] = useState('');
  const [reportStation, setReportStation] = useState<Station>();
  const [published, setPublished] = useState<PublishedStationPrice[]>([]);
  const members = useMemo(() => station.members ?? [{
    ...station, id: station.id.replace(/^group:/, ''),
  }], [station]);

  useEffect(() => {
    let active = true;
    const ids = members.map(member => member.id);
    void (async () => {
      const prices: PublishedStationPrice[] = [];
      for (let offset = 0; active && offset < ids.length; offset += 30) {
        prices.push(...await currentStationReports(ids.slice(offset, offset + 30)));
      }
      if (active) setPublished(prices);
    })().catch(() => {
      // Existing DOE and estimate rows are still available if station reports cannot be loaded.
    });
    return () => { active = false; };
  }, [members]);
  const openNavigation = (url: string, provider: string) => {
    setNavigationError('');
    void Linking.openURL(url).catch(() => setNavigationError(`Could not open ${provider}.`));
  };

  return <View style={styles.details}>
    <View style={styles.detailsHeader}>
      {station.count > 1
        ? <Text accessibilityRole="header" style={styles.detailsTitle}>{station.count} fuel stations</Text>
        : <StationHeading station={station} header />}
      <Pressable accessibilityRole="button" accessibilityLabel="Close station details" onPress={close} style={styles.action}>
        <Text style={styles.link}>Close</Text>
      </Pressable>
    </View>
    <ScrollView nestedScrollEnabled style={styles.detailsScroll} contentContainerStyle={styles.detailsContent}>
      {members.map(member => {
        const price = stationCompanyPrice(member, { source, priceFor, lookup });
        const { source: memberSource, company } = price;
        const trip = directions?.stationId === member.id ? directions : null;
        const reports = published.filter(row => row.stationId === member.id);
        return <View key={member.id} style={styles.detailsStation}>
          {station.count > 1 && <StationHeading station={member} />}
          {!!reports.length && <PublishedPrices prices={reports} />}
          {company && memberSource ? <>
            <Text style={styles.grade}>{memberSource.label} · ₱/L</Text>
            <PriceRows rows={company.rows} />
          </> : !reports.length && <Text style={styles.grade}>{stationPricesUnavailable}</Text>}
          <Pressable accessibilityRole="button" accessibilityLabel={`Submit price for ${member.name}`}
            onPress={() => setReportStation(member)} style={styles.submitPrice}>
            <Text style={styles.link}>+ Submit price</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Get directions to ${member.name}`}
            accessibilityState={{ disabled: trip?.loading }} disabled={trip?.loading}
            onPress={() => getDirections(member)} style={[styles.directionButton, trip?.loading && styles.loadingButton]}>
            <Text accessible={false} style={styles.directionLabel}>➤</Text>
            <Text style={styles.directionLabel}>Get directions</Text>
          </Pressable>
          {trip && <Text style={trip.route ? styles.trip : styles.grade} accessibilityLiveRegion="polite"
            accessibilityRole={trip.message && !trip.loading ? 'alert' : undefined}>
            {trip.route ? drivingRouteSummary(trip.route) : trip.message}
          </Text>}
          <View style={styles.navigation}>
            {[
              { name: 'Google Maps', url: stationDirections(member) },
              { name: 'Waze', url: `https://waze.com/ul?ll=${member.lat}%2C${member.lng}&navigate=yes&utm_source=GasPriceApp` },
              ...(Platform.OS === 'ios' ? [
                { name: 'Apple Maps', url: `https://maps.apple.com/directions?destination=${member.lat}%2C${member.lng}&mode=driving` },
              ] : []),
            ].map(({ name, url }) => <Pressable key={name} accessibilityRole="link"
              accessibilityLabel={`Open ${member.name} in ${name}`}
              onPress={() => openNavigation(url, name)} style={styles.provider}>
              <Text style={styles.link}>{name}</Text>
              <Text accessible={false} style={styles.link}>↗</Text>
            </Pressable>)}
          </View>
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
    {reportStation && <StationReportForm station={reportStation} close={() => setReportStation(undefined)} />}
    {!!navigationError && <Text accessibilityRole="alert" style={styles.navigationError}>{navigationError}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  cardPosition: { position: 'absolute' },
  selectedPosition: { zIndex: 1 },
  selectedCard: { borderColor: FuelAccent },
  measurements: { opacity: 0 },
  measureCard: { position: 'absolute', alignSelf: 'flex-start' },
  card: { borderWidth: 1, borderColor: '#65778E', borderRadius: 9,
    backgroundColor: Colors.dark.background, paddingHorizontal: 6, paddingVertical: 4 },
  stationHeading: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  company: { flexShrink: 1, color: '#F0F4FA', fontSize: 11, lineHeight: 14, fontWeight: mapLabelFontWeight.name },
  source: { color: '#B3C0D0', fontSize: 10, lineHeight: 12 },
  gasoline: { color: mapLabelFuelColors.gasoline },
  gasoline95: { color: '#FFA2A2' },
  diesel: { color: mapLabelFuelColors.diesel },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4, alignItems: 'center' },
  cardPrices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 8, rowGap: 2 },
  cardPrice: { alignItems: 'center' },
  fuelLabel: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  nozzle: { width: 13, height: 13 },
  grade: { color: '#C6D2E1', fontSize: 11, lineHeight: 14 },
  amount: { color: '#F0F4FA', fontSize: 11, lineHeight: 14, fontWeight: mapLabelFontWeight.price, fontVariant: ['tabular-nums'] },
  detailsAmount: { color: '#FFFFFF', fontWeight: '600' },
  details: { position: 'absolute', bottom: 28, left: 12, right: 12, maxWidth: 290, zIndex: 15,
    backgroundColor: Colors.dark.background, borderColor: FuelAccent, borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  detailsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    paddingLeft: 12, paddingRight: 6, backgroundColor: Colors.dark.backgroundElement },
  detailsTitle: { color: '#F0F4FA', fontSize: 15, fontWeight: '700', flexShrink: 1 },
  detailsScroll: { maxHeight: 210 },
  // Leave room for scrollbars that overlay the scroll view on some platforms.
  detailsContent: { paddingStart: 12, paddingEnd: 15, paddingBottom: 8, gap: 5 },
  detailsStation: { gap: 3, paddingTop: 7, borderTopWidth: 1, borderColor: colors.border },
  action: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  submitPrice: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingRight: 10 },
  directionButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    minHeight: 44, borderRadius: 8, marginTop: 5, backgroundColor: colors.accent, gap: 7 },
  loadingButton: { opacity: 0.65 },
  directionLabel: { color: '#102847', fontSize: 13, fontWeight: '700' },
  navigation: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, paddingVertical: 3 },
  provider: { flexDirection: 'row', alignItems: 'center', minHeight: 36, paddingHorizontal: 6,
    gap: 4, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.raised },
  navigationError: { color: '#FFB6A9', fontSize: 11, paddingHorizontal: 10, paddingBottom: 5 },
  link: { color: colors.accent, fontWeight: '600', fontSize: 12 },
  trip: { color: '#F0F4FA', fontWeight: '600', fontSize: 13 },
  credits: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 },
});
