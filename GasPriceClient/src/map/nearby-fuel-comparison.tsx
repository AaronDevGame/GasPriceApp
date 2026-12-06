import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';

import { RoadsideArt } from '@/components/roadside-art';
import { ThemedText } from '@/components/themed-text';
import { companyFuelGrades } from '@/fuel/company-prices';
import { fuelPriceColors as colors } from '@/fuel/fuel-price-colors';
import { routingConfigured } from './driving-route';
import { inBox } from './geometry';
import { findNearbyStations, loadNearbyPrices, type NearbyStation } from './nearby-fuel';
import { lookupForSource, type StationPriceSource } from './station-prices';
import type { StationMarker } from './stations';
import type { GeographicIndex, Point } from './types';

const limits = [5, 10, 20] as const;
const pageSize = 6;
type Limit = (typeof limits)[number];
type Search = { origin: Point; fromMap: boolean; limit: Limit; stations: NearbyStation[]; loading: boolean; pricesLoading: boolean; error?: string };

export default function NearbyFuelComparison({ index, userPoint, getMapCenter, currentSource, openStation }: {
  index: GeographicIndex; userPoint: Point | null; getMapCenter(): Point | null;
  currentSource?: StationPriceSource;
  openStation(station: StationMarker, source?: StationPriceSource): void;
}) {
  const [limit, setLimit] = useState<Limit>(10);
  const [showLimits, setShowLimits] = useState(false);
  const [grade, setGrade] = useState<(typeof companyFuelGrades)[number]['value']>('RON 91');
  const [sort, setSort] = useState<'price' | 'distance'>('price');
  const [page, setPage] = useState(pageSize);
  const [search, setSearch] = useState<Search | null>(null);
  const [sources, setSources] = useState<ReadonlyMap<string, StationPriceSource>>(new Map());
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const hasLocation = !!userPoint;

  const runSearch = async (nextLimit: Limit, reuseOrigin = false) => {
    const origin = reuseOrigin && search ? search.origin : userPoint ?? getMapCenter();
    const fromMap = reuseOrigin && search ? search.fromMap : !userPoint;
    if (!origin || !inBox(origin, index.bbox)) {
      setSearch(null);
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setPage(pageSize);
    setSources(new Map());
    setSearch({ origin, fromMap, limit: nextLimit, stations: [], loading: true, pricesLoading: false });
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 25000);
    try {
      const stations = await findNearbyStations(index, origin, nextLimit * 1000, signal);
      if (signal.aborted) {
        if (timedOut) throw new Error('Comparison timed out');
        return;
      }
      clearTimeout(timeout);
      const cities = [...new Map(stations.flatMap(({ city }) => city ? [[city.id, city] as const] : [])).values()];
      setSearch({ origin, fromMap, limit: nextLimit, stations, loading: false, pricesLoading: !!cities.length });
      const incomplete = await loadNearbyPrices(cities, signal, source => {
        setSources(previous => new Map(previous).set(source.cityId, source));
      });
      if (!signal.aborted) setSearch(previous => previous && {
        ...previous, pricesLoading: false,
        error: incomplete ? 'Some city prices could not load. Search again to retry.' : undefined,
      });
    } catch {
      if (request.current === controller && (!signal.aborted || timedOut)) {
        setSearch({ origin, fromMap, limit: nextLimit, stations: [], loading: false, pricesLoading: false,
          error: 'Could not load nearby driving distances. Search again to retry.' });
      }
    } finally {
      clearTimeout(timeout);
    }
  };

  const changeLimit = (next: Limit) => {
    setLimit(next);
    setShowLimits(false);
    setPage(pageSize);
    if (search && (next > search.limit || search.loading || (!search.stations.length && search.error))) {
      void runSearch(next, true);
    }
  };

  const rows = (search?.stations ?? []).filter(row => row.distanceMeters <= limit * 1000).map(row => {
    const id = row.city?.id;
    const source = id && currentSource?.cityId === id ? currentSource : id ? sources.get(id) : undefined;
    const price = source && lookupForSource(source)(row.station.name)?.rows.find(value => value.range?.fuelGrade === grade);
    return { ...row, source, price };
  }).sort((a, b) => {
    if (sort === 'price') {
      const aPrice = a.price?.range?.minPricePerLiter ?? Infinity;
      const bPrice = b.price?.range?.minPricePerLiter ?? Infinity;
      if (aPrice !== bPrice) return aPrice - bPrice;
    }
    return a.distanceMeters - b.distanceMeters;
  });

  return <View style={styles.panel}>
    {!search && <RoadsideArt scene="compare" />}
    <ThemedText type="subtitle" accessibilityRole="header">Compare fuel prices</ThemedText>
    {routingConfigured ? <>
      <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showLimits }} style={styles.button}
          onPress={() => setShowLimits(show => !show)}>
          <ThemedText type="smallBold">Within {limit} km drive</ThemedText>
        </Pressable>
        <ThemedText type="small" themeColor="textSecondary">
          {(search?.fromMap ?? !hasLocation) ? 'From map center' : 'From your location'}
        </ThemedText>
        <Pressable accessibilityRole="button" style={[styles.button, styles.selected]} onPress={() => void runSearch(limit)}>
          <ThemedText type="smallBold" style={styles.selectedText}>{hasLocation ? 'Find nearby stations' : 'Search this area'}</ThemedText>
        </Pressable>
      </View>
      {showLimits && <View style={styles.controls}>
        {limits.map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: limit === value }}
          style={[styles.button, limit === value && styles.selected]} onPress={() => changeLimit(value)}>
          <ThemedText type="smallBold" style={limit === value && styles.selectedText}>{value} km</ThemedText>
        </Pressable>)}
      </View>}
      {!search && <ThemedText type="small" themeColor="textSecondary">
        Your starting point is sent to Geoapify to calculate driving distances.
      </ThemedText>}
      {search?.loading && <View style={styles.controls} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" /><ThemedText type="small">Finding stations by driving distance…</ThemedText>
      </View>}
      {!!rows.length && <>
        <View style={styles.controls}>
          {companyFuelGrades.map(option => <Pressable key={option.value} accessibilityRole="button"
            accessibilityState={{ selected: grade === option.value }} style={[styles.button, grade === option.value && styles.selected]}
            onPress={() => { setGrade(option.value); setPage(pageSize); }}>
            <ThemedText type="smallBold" style={grade === option.value && styles.selectedText}>{option.label}</ThemedText>
          </Pressable>)}
        </View>
        <View style={styles.controls}>
          {([{ value: 'price', label: 'Lowest city price range' }, { value: 'distance', label: 'Shortest drive' }] as const).map(option =>
            <Pressable key={option.value} accessibilityRole="button" accessibilityState={{ selected: sort === option.value }}
              style={[styles.button, sort === option.value && styles.selected]}
              onPress={() => { setSort(option.value); setPage(pageSize); }}>
              <ThemedText type="smallBold" style={sort === option.value && styles.selectedText}>{option.label}</ThemedText>
            </Pressable>)}
        </View>
        {sort === 'price' && <ThemedText type="small" themeColor="textSecondary">
          Sorted by the low end of each city and brand range.
        </ThemedText>}
        {rows.slice(0, page).map(({ station, city, price, source, distanceMeters, durationSeconds }) =>
          <Pressable key={station.id} accessibilityRole="button" style={styles.row} onPress={() => openStation(station, source)}>
            <View style={styles.station}>
              <ThemedText type="smallBold">{station.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {city ? `${city.name} · ` : ''}{(distanceMeters / 1000).toFixed(1)} km drive · Est. {durationSeconds < 60 ? '<1' : Math.ceil(durationSeconds / 60)} min
              </ThemedText>
            </View>
            <View style={styles.price}>
              <ThemedText type="smallBold">{price ? `₱${price.price}/L` : search?.pricesLoading ? 'Checking prices…' : 'Price unavailable'}</ThemedText>
              {price && <ThemedText type="small" themeColor="textSecondary">{source?.label}</ThemedText>}
            </View>
          </Pressable>)}
        {rows.length > page && <Pressable accessibilityRole="button" style={styles.button} onPress={() => setPage(value => value + pageSize)}>
          <ThemedText type="smallBold">Show more stations</ThemedText>
        </Pressable>}
      </>}
      {search && !search.loading && !search.error && !rows.length && <ThemedText type="small" accessibilityLiveRegion="polite">
        No mapped stations found within a {limit} km drive.
      </ThemedText>}
      {search && !search.loading && !search.error && rows.length < 3 && limit < 20 &&
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => changeLimit(20)}>
          <ThemedText type="smallBold">Expand to 20 km</ThemedText>
        </Pressable>}
      {search?.error && <ThemedText type="small" accessibilityLiveRegion="polite">{search.error}</ThemedText>}
      {search && !search.loading && <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://www.geoapify.com/')}>
        <ThemedText type="small" themeColor="textSecondary">Driving distances by Geoapify · © OpenStreetMap contributors</ThemedText>
      </Pressable>}
    </> : <ThemedText type="small" themeColor="textSecondary">Driving comparison is unavailable in this build.</ThemedText>}
  </View>;
}
const styles = StyleSheet.create({
  panel: { position: 'relative', overflow: 'hidden', gap: 9, padding: 14, borderRadius: 12, backgroundColor: colors.panel },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  button: { alignSelf: 'flex-start', minHeight: 42, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 20,
    borderWidth: 1, borderColor: colors.border },
  selected: { backgroundColor: colors.accent, borderColor: colors.accent },
  selectedText: { color: '#17243c' },
  row: { flexDirection: 'row', gap: 12, justifyContent: 'space-between', alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, paddingVertical: 8 },
  station: { flex: 1 },
  price: { alignItems: 'flex-end' },
});
