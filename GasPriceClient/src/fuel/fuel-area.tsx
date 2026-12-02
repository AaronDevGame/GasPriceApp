import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { useAuth } from '@/auth/auth-provider';
import { ApiError, errorMessage } from '@/auth/http';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { ThemedText } from '@/components/themed-text';
import { FuelAccent } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { doeLocationLabel, getDoePriceBrowse, type DoePriceBrowseFeed, type DoePriceLocation } from './api';
import { fuelPriceColors as colors } from './fuel-price-colors';
import { localLocation, sameLocation } from './selection';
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
const cityResultLimit = 10;
export const outsidePressEvent = Platform.OS === 'web' ? 'onPointerDown' : 'onTouchStart';
export const keepSearchOpen = { [outsidePressEvent]: (event: { stopPropagation(): void }) => event.stopPropagation() };
type BrowseRequest = { promise: Promise<DoePriceBrowseFeed>; expiresAt: number };
export function browseKey(location?: DoePriceLocation) {
  return location ? JSON.stringify([location.city, location.province]) : '';
}

function locationSearchRank({ city, province }: DoePriceLocation, query: string) {
  const name = (city || province).toLocaleLowerCase();
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (name.includes(query)) return 2;
  if (`${city} ${province}`.toLocaleLowerCase().includes(query)) return 3;
  return Infinity;
}

function useFuelAreaState(pathname: string) {
  const { session, loading: authLoading } = useAuth();
  const theme = useTheme();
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
  const [searchState, setSearchState] = useState<{ source: 'header' | 'map'; pathname: string;
    session: typeof browseSession; query: string; focused: boolean } | null>(null);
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
  const locations = useMemo(() => {
    if (!showCities || !directoryLocations) return [];
    const query = search.trim().toLocaleLowerCase();
    return directoryLocations.map(location => ({
      location,
      rank: query ? locationSearchRank(location, query) : visibleSelection && sameLocation(location, visibleSelection) ? 0 : 1,
    })).filter(result => Number.isFinite(result.rank)).sort((a, b) => a.rank - b.rank ||
      (a.location.city || a.location.province).localeCompare(b.location.city || b.location.province) ||
      a.location.province.localeCompare(b.location.province));
  }, [directoryLocations, search, showCities, visibleSelection]);
  const place = visibleSelection ? doeLocationLabel(visibleSelection) : null;
  const areaTitle = place ?? (authLoading || authenticated && fuel.initialLocationPending ? 'Finding your area…' : 'Choose an area');
  const shortAreaTitle = (visibleSelection?.city || visibleSelection?.province) ?? areaTitle;
  const openCitySearch = (source: 'header' | 'map') => {
    if (citySearchSource === source) {
      closeCitySearch();
      return;
    }
    if (areaDirectory?.error) setDirectory(undefined);
    setSearchState({ source, pathname, session: browseSession, query: '', focused: false });
  };
  const citySearchInput = showCities && <TextInput {...keepSearchOpen}
    autoFocus value={search}
    onChangeText={query => setSearchState(current => current && { ...current, query })}
    placeholder="Search city or province"
    placeholderTextColor={theme.textSecondary} accessibilityLabel="Search city or province"
    underlineColorAndroid="transparent"
    onFocus={() => setSearchState(current => current && { ...current, focused: true })}
    onBlur={() => setSearchState(current => current && { ...current, focused: false })}
    onKeyPress={event => {
      if (event.nativeEvent.key === 'Escape') closeCitySearch();
    }}
    style={[styles.search, web && styles.webSearch, web && activeSearch?.focused && styles.webSearchFocused, { color: theme.text }]} />;
  const citySearchResults = showCities && <View {...keepSearchOpen} style={styles.cityList}>
    {locations.slice(0, cityResultLimit).map(({ location }) => <Pressable key={`${location.city}|${location.province}`}
      accessibilityRole="button" onPress={() => {
        rememberArea(location);
        choose(location, location, undefined, true);
      }}
      style={({ hovered, pressed }) => [styles.cityOption, (hovered || pressed) && styles.cityOptionActive]}>
      <ThemedText>{location.city || location.province}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">{location.city ? location.province : 'Province-level DOE range'}</ThemedText>
    </Pressable>)}
    {!areaDirectory && <ThemedText type="small" themeColor="textSecondary">Loading locations…</ThemedText>}
    {areaDirectory?.error && <ThemedText accessibilityRole="alert">{areaDirectory.error}</ThemedText>}
    {areaDirectory?.locations && locations.length === 0 &&
      <ThemedText type="small" themeColor="textSecondary">No matching location.</ThemedText>}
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
  cityList: { gap: 6, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.panel },
  search: { flex: 1, minWidth: 0, minHeight: 44, borderWidth: 1, borderRadius: pill.frame.borderRadius,
    paddingHorizontal: 16, paddingVertical: 10, borderColor: FuelAccent, backgroundColor: colors.inset },
  webSearch: { outlineWidth: 0 },
  webSearchFocused: { outlineStyle: 'solid', outlineOffset: 1, outlineWidth: 2, outlineColor: FuelAccent },
  cityOption: { paddingHorizontal: 9, paddingVertical: 8, borderRadius: 8 },
  cityOptionActive: { backgroundColor: colors.raised },
});
