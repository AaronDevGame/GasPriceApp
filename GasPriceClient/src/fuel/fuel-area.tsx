import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { useAuth } from '@/auth/auth-provider';
import { ApiError, errorMessage } from '@/auth/http';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { ThemedText } from '@/components/themed-text';
import { FuelAccent } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { mapCache } from '@/map/cache';
import type { GeographicIndex } from '@/map/types';
import { doeLocationLabel, getDoePriceBrowse, type DoePriceBrowseFeed, type DoePriceLocation } from './api';
import { fuelPriceColors as colors } from './fuel-price-colors';
import { areaName, localLocation, locationForCity } from './selection';
import { useFuelPrices } from './use-fuel-prices';

export const defaultLocation = { city: 'Manila', province: 'Metro Manila' };
const savedAreaKey = 'gaspriceapp.fuel-area';

function readSavedArea(): DoePriceLocation | null {
  if (Platform.OS !== 'web') return null;
  try {
    const area = JSON.parse(localStorage.getItem(savedAreaKey) ?? 'null');
    if (typeof area?.city === 'string' && typeof area?.province === 'string' && area.province.trim()) {
      return { city: area.city, province: area.province };
    }
  } catch {
    // Storage may be unavailable or contain an older value.
  }
  return null;
}
const browseCacheMs = 5 * 60 * 1000;
const locationBatchSize = 32;
export const outsidePressEvent = Platform.OS === 'web' ? 'onPointerDown' : 'onTouchStart';
export const keepSearchOpen = { [outsidePressEvent]: (event: { stopPropagation(): void }) => event.stopPropagation() };
type BrowseRequest = { promise: Promise<DoePriceBrowseFeed>; expiresAt: number };
export function browseKey(location?: DoePriceLocation) {
  return location ? JSON.stringify([location.city, location.province]) : '';
}

type LocationOption = { location: DoePriceLocation; cityId?: string };
function locationKey({ city, province }: DoePriceLocation) {
  const provinceKey = areaName(province);
  const metroManila = ['ncr', 'nationalcapitalregion', 'nationalcapitalregionncr'].includes(provinceKey);
  return JSON.stringify([areaName(city), metroManila ? 'metromanila' : provinceKey]);
}

function searchText(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

function locationSearchRank({ city, province }: DoePriceLocation, query: string) {
  const name = searchText(city);
  const bareName = name.replace(/^city of | city$/g, '');
  const bareQuery = query.replace(/^city of | city$/g, '');
  if (name === query || bareName === bareQuery) return 0;
  if (name.startsWith(query)) return 1;
  if (name.includes(query)) return 2;
  if (`${name} ${searchText(province)}`.includes(query)) return 3;
  return Infinity;
}

function useFuelAreaState(pathname: string) {
  const { session, loading: authLoading } = useAuth();
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const web = Platform.OS === 'web';
  const [visitedFuelPrices, setVisitedFuelPrices] = useState(pathname === '/');
  // Opening News or Weekly Changes directly should not prompt for device location.
  if (!visitedFuelPrices && pathname === '/') setVisitedFuelPrices(true);
  const fuel = useFuelPrices(visitedFuelPrices);
  const identity = session?.state === 'authenticated' ? String(session.playerId ?? 'authenticated') : null;
  const authenticated = identity !== null;
  const browseSession = useMemo(() => ({ identity }), [identity]);
  const browseRequests = useRef(new Map<string, BrowseRequest>());
  const [selection, setSelection] = useState<{ location: DoePriceLocation; focus: DoePriceLocation | null;
    session: typeof browseSession; cityId?: string; fromSearch: boolean } | null>(null);
  const [directory, setDirectory] = useState<{ session: typeof browseSession; locations?: DoePriceLocation[]; error?: string }>();
  const [geography, setGeography] = useState<{ index?: GeographicIndex; failed?: boolean }>();
  const [searchState, setSearchState] = useState<{ source: 'header' | 'map'; pathname: string;
    session: typeof browseSession; query: string; focused: boolean; limit: number } | null>(null);
  const activeSearch = searchState?.pathname === pathname && searchState.session === browseSession ? searchState : null;
  if (searchState && !activeSearch) setSearchState(null);
  const citySearchSource = activeSearch?.source ?? null;
  const search = activeSearch?.query ?? '';
  const showCities = citySearchSource !== null;
  const [savedArea, setSavedArea] = useState(readSavedArea);
  const rememberArea = useCallback((area: DoePriceLocation | null) => {
    if (Platform.OS !== 'web') return;
    setSavedArea(area);
    try {
      if (area) localStorage.setItem(savedAreaKey, JSON.stringify(area));
      else localStorage.removeItem(savedAreaKey);
    } catch {
      // The selection still works for this visit.
    }
  }, []);
  const returnToLocation = useCallback(() => {
    rememberArea(null);
    setSelection(null);
  }, [rememberArea]);
  const rememberedSelection = useMemo(() => savedArea && authenticated
    ? { location: savedArea, focus: savedArea, cityId: undefined } : null, [authenticated, savedArea]);
  const manual = selection?.session === browseSession ? selection : rememberedSelection;
  const localArea = fuel.localItem?.area ?? fuel.resolvedArea;
  const detectedLocation = useMemo(() => localLocation(localArea, fuel.doePrices), [localArea, fuel.doePrices]);
  const deviceLocation = useMemo(() => localLocation(localArea, null), [localArea]);
  const mapLocation = manual ? manual.focus : deviceLocation;
  const visibleSelection = authenticated ? manual?.location ?? detectedLocation ??
    ((!visitedFuelPrices || !fuel.initialLocationPending) ? defaultLocation : null) : null;
  useLayoutEffect(() => {
    const requests = browseRequests.current;
    return () => {
      requests.clear();
      browseRequests.current = new Map();
    };
  }, [browseSession]);
  const browse = useCallback((location?: DoePriceLocation) => {
    const requests = browseRequests.current;
    const key = browseKey(location);
    const cached = requests.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.promise;
    const request: BrowseRequest = {
      promise: getDoePriceBrowse(location).then(result => {
        request.expiresAt = Date.now() + browseCacheMs;
        return result;
      }, failure => {
        if (location && failure instanceof ApiError && failure.status === 404) {
          request.expiresAt = Date.now() + browseCacheMs;
          return { locations: [], selected: null };
        }
        requests.delete(key);
        throw failure;
      }),
      expiresAt: Infinity,
    };
    requests.set(key, request);
    return request.promise;
  }, []);
  useEffect(() => {
    if (!authenticated || !showCities) return;
    let active = true;
    void mapCache.loadIndex().then(index => {
      if (active) setGeography({ index });
    }, () => {
      if (active) setGeography(current => current?.index ? current : { failed: true });
    });
    void browse().then(result => {
      if (active) setDirectory({ session: browseSession, locations: result.locations });
    }, failure => {
      if (active) setDirectory({ session: browseSession, error: errorMessage(failure) });
    });
    return () => { active = false; };
  }, [authenticated, browse, browseSession, showCities]);
  const closeCitySearch = useCallback(() => { setSearchState(null); }, []);
  const choose = useCallback((location: DoePriceLocation, focus: DoePriceLocation | null = location, cityId?: string, fromSearch = false) => {
    setSelection({ location, focus, cityId, session: browseSession, fromSearch });
    closeCitySearch();
  }, [browseSession, closeCitySearch]);
  const areaDirectory = directory?.session === browseSession ? directory : undefined;
  const directoryLocations = areaDirectory?.locations;
  const index = geography?.index ?? mapCache.index;
  const selectedKey = visibleSelection ? locationKey(visibleSelection) : null;
  const directoryOptions = useMemo(() => {
    if (!showCities) return [];
    const options = new Map<string, LocationOption>();
    for (const location of directoryLocations ?? []) options.set(locationKey(location), { location });
    if (index) for (const city of index.cities) {
      const mapped = locationForCity(city);
      const key = locationKey(mapped);
      options.set(key, { location: options.get(key)?.location ?? mapped, cityId: city.id });
    }
    if (visibleSelection && selectedKey && !options.has(selectedKey)) options.set(selectedKey, { location: visibleSelection });
    return [...options.values()].sort(({ location: a }, { location: b }) =>
      (a.city || a.province).localeCompare(b.city || b.province) || a.province.localeCompare(b.province));
  }, [directoryLocations, index, selectedKey, showCities, visibleSelection]);
  const query = searchText(search.trim());
  const locations = useMemo(() => {
    if (!query && !selectedKey) return directoryOptions;
    return directoryOptions.map(option => ({ option,
      rank: query ? locationSearchRank(option.location, query) : locationKey(option.location) === selectedKey ? 0 : 1,
    })).filter(result => Number.isFinite(result.rank)).sort((a, b) => a.rank - b.rank).map(result => result.option);
  }, [directoryOptions, query, selectedKey]);
  const place = visibleSelection ? doeLocationLabel(visibleSelection) : null;
  const areaTitle = place ?? (authLoading || authenticated && fuel.initialLocationPending ? 'Finding your area…' : 'Choose an area');
  const shortAreaTitle = (visibleSelection?.city || visibleSelection?.province) ?? areaTitle;
  const openCitySearch = (source: 'header' | 'map') => {
    if (citySearchSource === source) {
      closeCitySearch();
      return;
    }
    if (areaDirectory?.error) setDirectory(undefined);
    if (geography?.failed) setGeography(undefined);
    setSearchState({ source, pathname, session: browseSession, query: '', focused: false, limit: locationBatchSize });
  };
  const citySearchInput = showCities && <TextInput {...keepSearchOpen}
    autoFocus value={search}
    onChangeText={query => setSearchState(current => current && { ...current, query, limit: locationBatchSize })}
    placeholder="Search city or province"
    placeholderTextColor={theme.textSecondary} accessibilityLabel="Search city or province"
    underlineColorAndroid="transparent"
    onFocus={() => setSearchState(current => current && { ...current, focused: true })}
    onBlur={() => setSearchState(current => current && { ...current, focused: false })}
    onKeyPress={event => {
      if (citySearchSource === 'map' && event.nativeEvent.key === 'Escape') closeCitySearch();
    }}
    style={[styles.search, web && styles.webSearch, web && activeSearch?.focused && styles.webSearchFocused, { color: theme.text }]} />;
  const loadingDirectory = (!index && !geography?.failed) || !areaDirectory;
  const citySearchResults = activeSearch && <View {...keepSearchOpen} style={styles.cityList}>
    <ScrollView key={query} keyboardShouldPersistTaps="handled" nestedScrollEnabled
      contentContainerStyle={styles.cityListContent} style={{ maxHeight: Math.min(height * 0.4, 360) }}
      scrollEventThrottle={32} onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
        // The native picker already sits inside a screen ScrollView. Append rows as the user browses.
        if (activeSearch.limit < locations.length && contentSize.height - contentOffset.y - layoutMeasurement.height < 160) {
          setSearchState(current => current === activeSearch ? { ...current, limit: current.limit + locationBatchSize } : current);
        }
      }}>
      {locations.slice(0, activeSearch.limit).map(({ location, cityId }) => {
        const key = locationKey(location);
        const selected = key === selectedKey;
        return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }}
          onPress={() => {
            rememberArea(location);
            choose(location, location, cityId, true);
          }}
          style={({ hovered, pressed }) => [styles.cityOption, (selected || hovered || pressed) && styles.cityOptionActive]}>
          <View style={styles.cityOptionLabel}>
            <ThemedText>{location.city || location.province}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">{location.city ? location.province : 'Province-level DOE range'}</ThemedText>
          </View>
          {selected && <ThemedText accessible={false} aria-hidden style={styles.checkmark}>✓</ThemedText>}
        </Pressable>;
      })}
      {loadingDirectory && <ThemedText type="small" themeColor="textSecondary">Loading locations…</ThemedText>}
      {!index && geography?.failed && <ThemedText accessibilityRole="alert">
        {areaDirectory?.error ?? 'The full location directory is unavailable.'}
      </ThemedText>}
      {!loadingDirectory && locations.length === 0 &&
        <ThemedText type="small" themeColor="textSecondary">No matching location.</ThemedText>}
    </ScrollView>
  </View>;
  return { fuel, authenticated, browseSession, browseRequests, browse, visibleSelection, detectedLocation,
    deviceLocation, mapLocation, manual, areaTitle, shortAreaTitle, areaDirectory, citySearchSource,
    citySearchInput, citySearchResults, closeCitySearch, openCitySearch, choose, rememberArea, returnToLocation,
    searchedSelection: selection?.session === browseSession && selection.fromSearch ? selection : null };
}

const FuelAreaContext = createContext<ReturnType<typeof useFuelAreaState> | null>(null);

export function FuelAreaProvider({ pathname, children }: { pathname: string; children: ReactNode }) {
  const area = useFuelAreaState(pathname);
  return <FuelAreaContext.Provider value={area}>{children}</FuelAreaContext.Provider>;
}

export function useFuelArea() {
  const area = useContext(FuelAreaContext);
  if (!area) throw new Error('Fuel area must be used inside FuelAreaProvider');
  return area;
}

const styles = StyleSheet.create({
  cityList: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.panel, overflow: 'hidden' },
  cityListContent: { gap: 6, padding: 10 },
  search: { flex: 1, minWidth: 0, minHeight: 44, fontSize: 16, borderWidth: 1, borderRadius: pill.frame.borderRadius,
    paddingHorizontal: 16, paddingVertical: 10, borderColor: FuelAccent, backgroundColor: colors.inset },
  webSearch: { outlineWidth: 0 },
  webSearchFocused: { outlineStyle: 'solid', outlineOffset: 1, outlineWidth: 2, outlineColor: FuelAccent },
  cityOption: { paddingHorizontal: 9, paddingVertical: 8, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  cityOptionLabel: { flex: 1 },
  cityOptionActive: { backgroundColor: colors.raised },
  checkmark: { color: FuelAccent },
});
