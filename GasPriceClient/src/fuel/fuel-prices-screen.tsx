import { AppIcon } from '@/components/app-icon';
import { FuelAdviceNotices } from '@/components/fuel-advice-notices';
import { GasUpBrand } from '@/components/gasup-brand';
import { MobileHeader } from '@/components/mobile-header';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/auth-provider';
import { ApiError, errorMessage } from '@/auth/http';
import { ThemedText } from '@/components/themed-text';
import { RefreshableScrollView } from '@/components/refreshable-scroll-view';
import { AppFooter } from '@/components/app-footer';
import { ThemedView } from '@/components/themed-view';
import { doeCoverageLabel, doeLocationLabel, getDoePriceBrowse, type DoePreviousPrice, type DoePriceBrowseFeed, type DoePriceLocation } from '@/fuel/api';
import { useTheme } from '@/hooks/use-theme';
import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';
import { DesktopFuelAreaSlot } from '@/fuel/desktop-fuel-area-slot';
import { useFuelPrices } from '@/fuel/use-fuel-prices';
import { useHeaderComparison } from '@/fuel/header-prices';
import { RecentPriceUpdates } from '@/components/recent-price-updates';
import { DashboardAction } from '@/components/dashboard-action';
import { FuelNewsHeadline } from '@/components/fuel-news-headline';
import { Fonts, FuelAccent, WebHeaderAccent, WebHeaderBackground, WebHeaderMutedText, WebHeaderShadow, WebHeaderText } from '@/constants/theme';
import { useLatestNews } from '@/news/use-latest-news';
import { localLocation, mapAreaForLocation, sameLocation } from '@/fuel/selection';
import { mapCache } from '@/map/cache';
import FuelMap, { type FuelMapHandle } from '@/map/fuel-map';
import { containsFeature } from '@/map/geometry';
import { cityPriceLabel, reportDate } from '@/map/labels';
import { cityStations, type StationMarker } from '@/map/stations';
import type { CompanyPrice, Point } from '@/map/types';
import { companyKey, estimateCompanyPrices, latestConfirmedAdjustment, mapCompanyChange } from '@/fuel/weekly-adjustment-estimate';
import { companyFuelGrades as grades, companyPriceLabel, describeDoePriceChange } from '@/fuel/company-prices';
import { nearestStationsByCompany, type StationPriceSource } from '@/map/station-prices';
import { dispenserColors, fuelPriceColors as colors } from '@/fuel/fuel-price-colors';

const scrollPadding = 20;
const fuelPanelRadius = 18;
const newsCornerTransitionDistance = 2 * fuelPanelRadius;
const headlineDate = new Intl.DateTimeFormat('en-PH', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila',
});
const compactPrice = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
const defaultLocation = { city: 'Manila', province: 'Metro Manila' };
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
const outsidePressEvent = Platform.OS === 'web' ? 'onPointerDown' : 'onTouchStart';
const keepSearchOpen = { [outsidePressEvent]: (event: { stopPropagation(): void }) => event.stopPropagation() };
type BrowseRequest = { promise: Promise<DoePriceBrowseFeed>; expiresAt: number };
type CompanyReport = { report?: DoePriceBrowseFeed['selected']; error?: string };

function browseKey(location?: DoePriceLocation) {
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

type TablePrice = CompanyPrice & { changePerLiter?: number; previousPrice?: DoePreviousPrice };
type PriceRange = Pick<TablePrice, 'minPricePerLiter' | 'maxPricePerLiter' | 'changePerLiter' | 'previousPrice'>;

function companyRows(prices: TablePrice[]) {
  const companies = new Map<string, { name: string; prices: Map<string, PriceRange>; lowest: number }>();
  for (const price of prices) {
    if (!grades.some(grade => grade.value === price.fuelGrade)) continue;
    const company = companies.get(price.oilCompany) ?? {
      name: price.oilCompany, prices: new Map<string, PriceRange>(), lowest: Infinity,
    };
    const previous = company.prices.get(price.fuelGrade) ?? price;
    company.prices.set(price.fuelGrade, {
      minPricePerLiter: Math.min(previous.minPricePerLiter, price.minPricePerLiter),
      maxPricePerLiter: Math.max(previous.maxPricePerLiter, price.maxPricePerLiter),
      changePerLiter: price.changePerLiter,
      previousPrice: price.previousPrice,
    });
    company.lowest = Math.min(company.lowest, price.minPricePerLiter);
    companies.set(company.name, company);
  }
  return [...companies.values()].sort((a, b) => a.lowest - b.lowest || a.name.localeCompare(b.name));
}

type FadeStyle = ComponentProps<typeof Animated.View>['style'];
const webChangeStyles = StyleSheet.create({
  advicePositive: { color: '#236348' },
  priceIncrease: { color: '#A42D39' },
  textSecondary: { color: WebHeaderMutedText },
});

function PriceChangeDetails({ company, grade, price, previous, fade, reduceMotion, lineHeight, web }: {
  company: string;
  grade: string;
  price: PriceRange;
  previous: DoePreviousPrice;
  fade: { change: Record<ReturnType<typeof describeDoePriceChange>['themeColor'], FadeStyle>; previous: FadeStyle };
  reduceMotion: boolean;
  lineHeight: number;
  web: boolean;
}) {
  const change = describeDoePriceChange(price, previous);
  const prior = companyPriceLabel(previous);
  return <View accessible accessibilityLabel={`${company}, ${grade}, ${change.description}. Previous DOE price ₱${prior} per liter.`}
    style={[styles.changeDetails, !reduceMotion && { minHeight: 2 * lineHeight }]}>
    <Animated.View aria-hidden style={reduceMotion ? undefined : fade.change[change.themeColor]}>
      <ThemedText type="small" themeColor={change.themeColor}
        style={[styles.price, web && webChangeStyles[change.themeColor]]}>{change.label}</ThemedText>
    </Animated.View>
    <Animated.View aria-hidden style={reduceMotion ? undefined : [styles.previousPrice, fade.previous]}>
      <ThemedText type="small" themeColor="textSecondary"
        style={[styles.price, web && styles.webMutedText]}>{`◷ ₱${prior}`}</ThemedText>
    </Animated.View>
  </View>;
}

export default function FuelPricesScreen() {
  const focused = useIsFocused();
  const fuel = useFuelPrices();
  const { comparison, setComparison } = useHeaderComparison();
  const news = useLatestNews({ refreshOnForeground: false });
  const map = useRef<FuelMapHandle>(null);
  const scroll = useRef<ScrollView>(null);
  const scrollHeight = useRef(0);
  const scrollOffset = useRef(0);
  const stickyHeight = useRef(0);
  const mapLayout = useRef<{ y: number; height: number }>(null);
  const [topHeight, setTopHeight] = useState(0);
  const [areaAnchored, setAreaAnchored] = useState(false);
  const newsRadius = useSharedValue(0);
  const previousNewsRadius = useRef(0);
  const [pastMap, setPastMap] = useState(false);
  const [comparisonY, setComparisonY] = useState<number | null>(null);
  const [mapRefreshing, setMapRefreshing] = useState(false);
  const { session, loading: authLoading, error: authError, restore } = useAuth();
  const theme = useTheme();
  const { fontScale, height, width } = useWindowDimensions();
  const web = Platform.OS === 'web';
  const wide = width >= 900;
  const desktop = web && wide;
  const compactLocationActions = width < 480;
  const gutters = wide ? styles.wideGutters : styles.gutters;
  const identity = session?.state === 'authenticated' ? String(session.playerId ?? 'authenticated') : null;
  const authenticated = identity !== null;
  const browseSession = useMemo(() => ({ identity }), [identity]);
  const browseRequests = useRef(new Map<string, BrowseRequest>());
  const [selection, setSelection] = useState<{ location: DoePriceLocation; focus: DoePriceLocation | null;
    session: typeof browseSession; cityId?: string } | null>(null);
  const [directory, setDirectory] = useState<{ session: typeof browseSession; locations?: DoePriceLocation[]; error?: string }>();
  const [details, setDetails] = useState<{ session: typeof browseSession; entries: Record<string, CompanyReport> }>();
  const [reportRetry, setReportRetry] = useState(0);
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [citySearchSource, setCitySearchSource] = useState<'header' | 'map' | null>(null);
  const showCities = citySearchSource !== null;
  const [savedArea, setSavedArea] = useState(readSavedArea);
  const [refreshing, setRefreshing] = useState(false);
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
  const returnToLocation = () => {
    rememberArea(null);
    setSelection(null);
  };
  const requestCityLocation = () => {
    void fuel.useLocation(() => {
      map.current?.clearSelection();
      returnToLocation();
    });
  };
  const [, updateMapPrices] = useState(0);
  const rememberedSelection = useMemo(() => savedArea && authenticated
    ? { location: savedArea, focus: savedArea, cityId: undefined } : null, [authenticated, savedArea]);
  const manual = selection?.session === browseSession ? selection : rememberedSelection;
  const localArea = fuel.localItem?.area ?? fuel.resolvedArea;
  const detectedLocation = useMemo(() => localLocation(localArea, fuel.doePrices), [localArea, fuel.doePrices]);
  const deviceLocation = useMemo(() => localLocation(localArea, null), [localArea]);
  const mapLocation = manual ? manual.focus : deviceLocation;
  const visibleSelection = authenticated ? manual?.location ?? detectedLocation ??
    (!fuel.initialLocationPending ? defaultLocation : null) : null;
  const showingLocal = visibleSelection && detectedLocation && sameLocation(visibleSelection, detectedLocation);
  const showLocal = showingLocal ? fuel.localItem : null;
  const index = mapCache.index;
  const selectedCity = useMemo(() => {
    if (!index || !visibleSelection?.city) return undefined;
    const id = visibleSelection === defaultLocation ? index.defaultCityId : manual?.cityId;
    return id ? index.cities.find(city => city.id === id) : mapAreaForLocation(index, visibleSelection)?.members[0];
  }, [index, manual?.cityId, visibleSelection]);
  const cachedPrices = selectedCity ? mapCache.price(selectedCity.id) : undefined;
  const mapPrices = cachedPrices?.status !== 'unavailable' ? cachedPrices : undefined;
  useEffect(() => mapCache.subscribe(() => updateMapPrices(value => value + 1)), []);
  useEffect(() => {
    if (!cachedPrices) return;
    const timer = setTimeout(() => updateMapPrices(value => value + 1),
      Math.max(1, Date.parse(cachedPrices.expiresAtUtc) - Date.now()));
    return () => clearTimeout(timer);
  }, [cachedPrices]);
  useEffect(() => {
    if (focused && authenticated && selectedCity && !cachedPrices) {
      void mapCache.loadPrices([selectedCity]).catch(() => { /* The DOE report remains available as a fallback. */ });
    }
  }, [focused, authenticated, selectedCity, cachedPrices]);

  useEffect(() => {
    const requests = new Map<string, BrowseRequest>();
    browseRequests.current = requests;
    return () => { requests.clear(); };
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
  const reportKey = visibleSelection ? browseKey(visibleSelection) : '';
  const activeDetails = details?.session === browseSession ? details.entries[reportKey] : undefined;
  const saveDetails = useCallback((key: string, report: CompanyReport | undefined) => {
    setDetails(current => {
      const entries = current?.session === browseSession ? { ...current.entries } : {};
      if (report) entries[key] = report;
      else delete entries[key];
      return { session: browseSession, entries };
    });
  }, [browseSession]);
  useEffect(() => {
    if (!visibleSelection) return;
    let active = true;
    const requests = browseRequests.current;
    const pending = browse(visibleSelection);
    // A response for a previously selected area can still populate that area's cache.
    void pending.then(result => {
      if (requests.get(reportKey)?.promise === pending) saveDetails(reportKey, { report: result.selected });
    }, failure => {
      if (active) saveDetails(reportKey, { error: errorMessage(failure) });
    });
    return () => { active = false; };
  }, [browse, reportKey, reportRetry, saveDetails, visibleSelection]);
  const closeCitySearch = useCallback(() => {
    setCitySearchSource(null);
    setSearch('');
    setSearchFocused(false);
  }, []);
  const choose = useCallback((location: DoePriceLocation, focus: DoePriceLocation | null = location, cityId?: string) => {
    setSelection({ location, focus, cityId, session: browseSession });
    closeCitySearch();
  }, [browseSession, closeCitySearch]);
  const chooseOnMap = useCallback((location: DoePriceLocation, cityId?: string) => {
    rememberArea(location);
    choose(location, mapLocation, cityId);
  }, [choose, mapLocation, rememberArea]);
  useEffect(() => {
    if (!focused || !comparison || comparisonY === null || authLoading) return;
    const frame = requestAnimationFrame(() => {
      if (authenticated && comparison.location &&
          (!visibleSelection || !sameLocation(visibleSelection, comparison.location))) {
        map.current?.clearSelection();
        choose(comparison.location);
      }
      // The sticky bar's height is also the offset needed to keep the heading visible.
      scroll.current?.scrollTo({ y: topHeight + comparisonY, animated: false });
      setComparison(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [authenticated, authLoading, choose, comparison, comparisonY, topHeight, focused, visibleSelection, setComparison]);

  const refreshingRef = useRef(false);
  const refresh = async () => {
    if (refreshingRef.current || fuel.busy) return;
    const requests = browseRequests.current;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      if (!authenticated) { await restore(); return; }
      await Promise.allSettled([fuel.refresh(), news.reload(), map.current?.refresh(),
        selectedCity && mapCache.loadPrices([selectedCity], true)]);
      if (visibleSelection && requests === browseRequests.current) {
        if (requests.get(reportKey)?.expiresAt !== Infinity) requests.delete(reportKey);
        setReportRetry(value => value + 1);
      }
    } finally { refreshingRef.current = false; setRefreshing(false); }
  };
  useForegroundRefresh(() => { void refresh(); });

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
  const report = activeDetails?.report;
  const newerCityReport = report?.city && report.scope !== 'province' &&
    report.weekEnd && mapPrices?.weekEnd && report.weekEnd > mapPrices.weekEnd;
  const currentMapPrices = newerCityReport ? undefined : mapPrices;
  const mapEstimate = currentMapPrices?.priceKind === 'estimated' ? currentMapPrices : undefined;
  const mapCompanyPrices = mapEstimate?.estimatedCompanyPrices?.length ? mapEstimate.estimatedCompanyPrices : undefined;
  const confirmed = useMemo(() => latestConfirmedAdjustment(news.feed, news.now), [news.feed, news.now]);
  const fallbackEstimate = useMemo(() => mapCompanyPrices ? null : estimateCompanyPrices(report, confirmed, news.now),
    [mapCompanyPrices, report, confirmed, news.now]);
  const estimateLabel = mapCompanyPrices && mapEstimate ? cityPriceLabel(mapEstimate) :
    fallbackEstimate ? `Estimated · ${reportDate(fallbackEstimate.asOf)}` : null;
  const tablePrices: TablePrice[] = mapCompanyPrices?.map(price => ({
    ...price, changePerLiter: price.previousPrice ? undefined :
      mapCompanyChange(mapEstimate?.adjustments, price.oilCompany, price.fuelGrade),
  })) ?? fallbackEstimate?.prices ?? report?.prices ?? [];
  const rows = companyRows(tablePrices);
  const orderLabel = estimateLabel ? 'Lowest estimated price first' : 'Lowest reported price first';
  const hasPriceComparison = tablePrices.some(price => price.previousPrice);
  const reduceMotion = useReducedMotion();
  const historyOpacity = useSharedValue(0);
  const neutralFade = useAnimatedStyle(() => ({
    opacity: 1 - historyOpacity.value,
    transform: [{ translateX: -5 * historyOpacity.value }],
  }));
  const decreaseFade = useAnimatedStyle(() => ({
    opacity: 1 - historyOpacity.value,
    transform: [{ translateY: -5 * historyOpacity.value }],
  }));
  const increaseFade = useAnimatedStyle(() => ({
    opacity: 1 - historyOpacity.value,
    transform: [{ translateY: 5 * historyOpacity.value }],
  }));
  const changeFade = { advicePositive: decreaseFade, priceIncrease: increaseFade, textSecondary: neutralFade };
  const previousFade = useAnimatedStyle(() => ({
    opacity: historyOpacity.value,
    transform: [{ translateX: -5 * (1 - historyOpacity.value) }],
  }));
  useEffect(() => {
    if (!focused || !hasPriceComparison || reduceMotion) return;
    historyOpacity.set(0);
    historyOpacity.set(withRepeat(withSequence(
      withDelay(3000, withTiming(1, { duration: 240 })),
      withDelay(2500, withTiming(0, { duration: 240 })),
    ), -1));
    return () => cancelAnimation(historyOpacity);
  }, [focused, hasPriceComparison, reduceMotion, historyOpacity, reportKey, report?.weekStart]);
  const cityReportMatches = report?.city && report.province && report.scope !== 'province' && visibleSelection &&
    sameLocation({ city: report.city, province: report.province }, visibleSelection);
  const stationPriceSource: StationPriceSource | undefined = selectedCity && (mapCompanyPrices || cityReportMatches)
    ? { cityId: selectedCity.id, prices: mapCompanyPrices ?? fallbackEstimate?.prices ?? report?.prices ?? [],
      label: estimateLabel ? 'City estimate' : 'DOE city range' }
    : undefined;
  const stationPrices = stationPriceSource?.prices;
  const cityBoundary = selectedCity && stationPrices ? mapCache.feature(selectedCity.id) : undefined;
  useEffect(() => {
    if (focused && selectedCity && stationPrices?.length && !cityBoundary) {
      void mapCache.loadBoundaries([selectedCity]).catch(() => { /* Company prices remain readable without map pins. */ });
    }
  }, [focused, selectedCity, stationPrices, cityBoundary]);
  const { latitude, longitude } = fuel.userCoordinates ?? {};
  const stationsByCompany = useMemo(() => {
    if (!selectedCity || !cityBoundary || !stationPrices?.length) return undefined;
    const userPoint: Point | undefined = fuel.locationPermission !== 'blocked' && latitude !== undefined && longitude !== undefined
      ? [longitude, latitude] : undefined;
    const origin = userPoint && containsFeature(cityBoundary, userPoint) ? userPoint : selectedCity.labelPoint;
    return nearestStationsByCompany(cityStations(cityBoundary, selectedCity.bbox), stationPrices, origin);
  }, [selectedCity, cityBoundary, stationPrices, fuel.locationPermission, latitude, longitude]);
  const hasNews = news.items.length > 0;
  const updateStickyHeader = useCallback(() => {
    const distanceToAnchor = topHeight - scrollOffset.current;
    setAreaAnchored(topHeight > 0 && distanceToAnchor <= 0);
    const progress = Math.max(0, Math.min(1, 1 - distanceToAnchor / newsCornerTransitionDistance));
    const radius = hasNews && topHeight > 0 ? fuelPanelRadius * (reduceMotion ? Math.ceil(progress) : progress) : 0;
    if (radius !== previousNewsRadius.current) {
      previousNewsRadius.current = radius;
      newsRadius.set(radius);
    }
    const layout = mapLayout.current;
    setPastMap(!!layout && scrollOffset.current >= topHeight + layout.y + layout.height);
  }, [hasNews, newsRadius, reduceMotion, topHeight]);
  useEffect(updateStickyHeader, [updateStickyHeader]);
  const focusStation = (station: StationMarker) => {
    if (!selectedCity || !map.current?.focusStation(station, selectedCity.id)) return;
    const layout = mapLayout.current;
    if (layout) {
      const hiddenHeight = scrollHeight.current ? Math.max(0, layout.height - scrollHeight.current + stickyHeight.current) : 0;
      scroll.current?.scrollTo({ y: topHeight + layout.y + hiddenHeight, animated: true });
    }
  };
  const hasThreeDigitPrice = tablePrices.some(price => price.maxPricePerLiter >= 99.995);
  const place = visibleSelection ? doeLocationLabel(visibleSelection) : null;
  const areaTitle = place ?? (authLoading || authenticated && fuel.initialLocationPending ? 'Finding your area…' : 'Choose an area');
  const tableMinWidth = (hasThreeDigitPrice ? 352 : 332) * Math.max(1, fontScale);
  const localPending = authenticated && !manual && !mapPrices && !report?.prices.length &&
    !(showingLocal && fuel.doePrices?.prices.length) && !showLocal &&
    (fuel.initialLocationPending || fuel.busy);
  const newsCorners = useAnimatedStyle(() => {
    const radius = newsRadius.get();
    return { borderBottomLeftRadius: radius, borderBottomRightRadius: radius };
  });
  const areaRadius = useDerivedValue(() => withTiming(areaAnchored ? fuelPanelRadius : 0, { duration: 160 }));
  const areaCorners = useAnimatedStyle(() => {
    const radius = hasNews ? areaRadius.get() : fuelPanelRadius;
    return { borderTopLeftRadius: radius, borderTopRightRadius: radius };
  });
  const priceGroupColors = { backgroundColor: theme.backgroundElement, borderColor: theme.backgroundSelected };
  const openCitySearch = (source: 'header' | 'map') => {
    if (citySearchSource === source) {
      closeCitySearch();
      return;
    }
    if (areaDirectory?.error) setDirectory(undefined);
    setCitySearchSource(source);
  };
  const citySearchInput = showCities && <TextInput {...keepSearchOpen}
    autoFocus value={search} onChangeText={setSearch} placeholder="Search city or province"
    placeholderTextColor={theme.textSecondary} accessibilityLabel="Search city or province"
    underlineColorAndroid="transparent"
    onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
    onKeyPress={event => {
      if (event.nativeEvent.key === 'Escape') closeCitySearch();
    }}
    style={[styles.search, web && styles.webSearch, web && searchFocused && styles.webSearchFocused, { color: theme.text }]} />;
  const citySearchResults = showCities && <View {...keepSearchOpen} style={[styles.panel, styles.cityList]}>
    {locations.slice(0, cityResultLimit).map(({ location }) => <Pressable key={`${location.city}|${location.province}`}
      accessibilityRole="button" onPress={() => {
        map.current?.clearSelection();
        rememberArea(location);
        choose(location);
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
  const shortAreaTitle = (visibleSelection?.city || visibleSelection?.province) ?? areaTitle;
  const areaPrices = web ? ([
    { label: 'Gas 91', grade: 'RON 91', range: mapEstimate?.gasoline },
    { label: 'Diesel', grade: 'DIESEL', range: mapEstimate?.diesel },
  ] as const).flatMap(({ label, grade, range }) => {
    const estimates = fallbackEstimate?.prices.filter(price => price.fuelGrade === grade);
    const bounds = fallbackEstimate ? estimates?.length && {
      minPrice: Math.min(...estimates.map(price => price.minPricePerLiter)),
      maxPrice: Math.max(...estimates.map(price => price.maxPricePerLiter)),
    } : range;
    if (!bounds) return [];
    const low = compactPrice.format(bounds.minPrice);
    const high = compactPrice.format(bounds.maxPrice);
    return [`${label} ${low === high ? low : `${low}–${high}`}`];
  }) : [];
  const areaPriceSummary = areaPrices.length > 0 && <View style={styles.areaPriceSummary}>
    <ThemedText style={styles.areaPriceText}>Est. ₱/L</ThemedText>
    {areaPrices.map(price => <ThemedText key={price} style={styles.areaPriceText}>
      {`· ${price}`}
    </ThemedText>)}
  </View>;

  const areaSelector = <View style={[styles.heroAreaDetails, desktop && styles.desktopAreaDetails]}>
    <Pressable {...keepSearchOpen} accessibilityRole="button"
      accessibilityLabel={`Change fuel area. ${areaTitle}`}
      accessibilityState={{ expanded: citySearchSource === 'header', disabled: !authenticated }}
      disabled={!authenticated} onPress={() => openCitySearch('header')}
      style={({ pressed, hovered }) => [styles.heroAreaButton, hovered && styles.heroAreaButtonHovered,
        pressed && styles.controlDimmed]}>
      <AppIcon name="location-pin" color={WebHeaderAccent} />
      <ThemedText numberOfLines={1} type="smallBold" style={styles.heroAreaName}>{shortAreaTitle}</ThemedText>
      <ThemedText accessible={false} aria-hidden style={styles.heroAreaArrow}>▾</ThemedText>
    </Pressable>
    {areaPriceSummary}
  </View>;
  const headerSearch = citySearchSource === 'header' && <View
    style={[styles.heroAreaSearch, desktop && styles.desktopAreaSearch]}>
    {citySearchInput}
    {desktop ? citySearchResults : <ScrollView
      keyboardShouldPersistTaps="handled" style={{ maxHeight: height * 0.4 }}>
      {citySearchResults}
    </ScrollView>}
  </View>;

  return <ThemedView style={[styles.page, web && styles.webBackground]} {...(showCities && { [outsidePressEvent]: closeCitySearch })}>
    {desktop && focused && <DesktopFuelAreaSlot
      onDismiss={citySearchSource === 'header' ? closeCitySearch : undefined}>
      {areaSelector}
      {headerSearch}
    </DesktopFuelAreaSlot>}
    <SafeAreaView style={[styles.page, web && styles.webBackground]}>
      {web && !desktop && <View style={styles.heroArea}>
        <View style={styles.heroBar}>
          <GasUpBrand />
          {areaSelector}
        </View>
        {headerSearch}
      </View>}
      <RefreshableScrollView ref={scroll} lightBackground={web} style={web ? styles.webBackground : undefined}
        contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled"
        onLayout={event => { scrollHeight.current = event.nativeEvent.layout.height; }}
        onScroll={event => {
          scrollOffset.current = event.nativeEvent.contentOffset.y;
          updateStickyHeader();
        }}
        scrollEventThrottle={16}
        refreshing={refreshing || mapRefreshing} onRefresh={refresh}
        refreshEnabled={!fuel.busy} stickyHeaderIndices={[1]}>
        <View onLayout={event => setTopHeight(event.nativeEvent.layout.height)}>
          {web ? <View style={styles.hero}>
            <View style={[styles.heroContent, desktop && styles.desktopHeroContent]}>
              <View style={[styles.heroLead, desktop && styles.desktopHeroLead]}>
                <View style={[styles.heroIntro, desktop && styles.desktopHeroIntro]}>
                  <View style={styles.heroCopy}>
                    <ThemedText type="smallBold" style={styles.heroDate}>
                      Philippine pump prices · {headlineDate.format(news.now)}
                    </ThemedText>
                    <ThemedText accessibilityRole="header" aria-level={1} style={[styles.heroTitle, desktop && styles.desktopHeroTitle]}>
                      Find fuel. Save money
                    </ThemedText>
                    <ThemedText style={styles.heroDescription}>
                      See confirmed fuel price changes and estimated prices per liter in your area.
                    </ThemedText>
                  </View>
                </View>
                <View style={desktop && styles.desktopHeroNotices}>
                  <FuelAdviceNotices compact={!desktop} active={focused} />
                </View>
              </View>
            </View>
          </View> : <MobileHeader style={styles.mobileHeader} />}
          {!authenticated && !authLoading && <View style={[styles.content, gutters]}>
            <ThemedText accessibilityRole="alert" style={web && styles.webText}>{authError ?? 'You are signed out. Reconnect to load fuel prices.'}</ThemedText>
            <DashboardAction title="Reconnect" onPress={() => void restore()} />
          </View>}
          {hasNews && <View style={[styles.dashboardWidth, styles.dashboardTopSpacing, gutters]}>
            <Animated.View style={[styles.priceGroup, styles.newsPanel, priceGroupColors, newsCorners]}>
              <FuelNewsHeadline items={news.items} compact={!desktop} />
            </Animated.View>
          </View>}
        </View>
        <View style={[styles.dashboardWidth, styles.stickyBar, !hasNews && styles.dashboardTopSpacing, gutters,
          { backgroundColor: web ? WebHeaderBackground : theme.background },
          web && !desktop && areaAnchored && styles.anchoredAreaShadow]}
          onLayout={event => { stickyHeight.current = event.nativeEvent.layout.height; }}>
          <Animated.View style={[styles.priceGroup, hasNews && !areaAnchored && styles.joinedAreaPanel,
            priceGroupColors, web && !desktop && areaAnchored && styles.anchoredAreaPanel, areaCorners]}>
            <View style={[styles.locationHeading, { backgroundColor: theme.background }]}>
              <View style={styles.areaHeading}>
                <ThemedText accessibilityRole="header" type="smallBold" themeColor="textSecondary" style={styles.areaLabel}>Fuel area</ThemedText>
                <ThemedText accessibilityRole="header" aria-level={2} numberOfLines={1} style={[styles.areaTitle, wide && styles.wideAreaTitle]}>
                  {areaTitle}
                </ThemedText>
              </View>
              {pastMap && <Pressable accessibilityRole="button" accessibilityLabel="Show on map"
                onPress={() => {
                  const layout = mapLayout.current;
                  if (layout) scroll.current?.scrollTo({ y: topHeight + layout.y, animated: true });
                }}
                style={({ pressed, hovered }) => [styles.control, styles.mapShortcut, hovered && styles.controlActive, pressed && styles.controlDimmed]}>
                <AppIcon name="map" color={dispenserColors.plate} />
                {!compactLocationActions && <ThemedText type="smallBold" style={styles.mapShortcutLabel}>Show on map</ThemedText>}
              </Pressable>}
            </View>
          </Animated.View>
        </View>
        <View style={[styles.content, gutters]}>
          {!!fuel.locationNote && fuel.locationPermission !== 'blocked' && !manual && !localPending && (!fuel.userCoordinates || fuel.busy || fuel.error) &&
            <ThemedText type="small" themeColor="textSecondary" style={web && styles.webMutedText}>{fuel.locationNote}</ThemedText>}
          {authenticated && !manual && fuel.error && <ThemedText accessibilityRole="alert" style={web && styles.webText}>{fuel.error}</ThemedText>}
          {localPending && !refreshing && <View style={styles.loading}>
            <ActivityIndicator color={web ? WebHeaderText : undefined} />
            <ThemedText type="small" style={web && styles.webText}>Updating local prices…</ThemedText>
          </View>}
          <View onLayout={event => {
            mapLayout.current = event.nativeEvent.layout;
            updateStickyHeader();
          }}>
            <FuelMap ref={map} location={mapLocation} manualLocation={manual?.location} userCoordinates={fuel.userCoordinates}
              userLocation={deviceLocation} stationPriceSource={stationPriceSource}
              onRequestLocation={authenticated ? requestCityLocation : undefined}
              locationPermission={fuel.locationPermission} locationNote={fuel.locationNote} locationBusy={fuel.busy}
              onReturnToLocation={returnToLocation}
              locations={areaDirectory?.locations} onLocationChange={chooseOnMap}
              initialLocationPending={fuel.initialLocationPending} foregroundRefreshing={refreshing || mapRefreshing} onForegroundRefreshChange={setMapRefreshing}
              citySearchButton={{
                ...keepSearchOpen,
                accessibilityLabel: 'Choose city or province',
                accessibilityState: { expanded: citySearchSource === 'map', disabled: !authenticated },
                disabled: !authenticated,
                onPress: () => openCitySearch('map'),
              }}
              citySearchInput={citySearchSource === 'map' && citySearchInput}>
              {citySearchSource === 'map' && citySearchResults}
            </FuelMap>
          </View>
          <View style={[styles.panel, styles.comparison, web && styles.webComparison, web && desktop && styles.desktopComparison]}
            onLayout={event => setComparisonY(event.nativeEvent.layout.y)}>
            <View style={styles.comparisonControls}>
              <View style={[styles.comparisonTitle, web && styles.webComparisonTitle]}>
                <ThemedText accessibilityRole="header" aria-level={2}
                  style={[styles.sectionTitle, web && styles.webText]}>
                  {estimateLabel && visibleSelection ? `Estimated pump prices in ${shortAreaTitle}` : 'Company prices'}
                </ThemedText>
                {visibleSelection && !estimateLabel && <ThemedText type="small" themeColor="textSecondary" style={web && styles.webMutedText}>
                  {report?.prices.length ? doeCoverageLabel(report) : doeLocationLabel(visibleSelection)}
                </ThemedText>}
              </View>
              {!!rows.length && <ThemedText type="small" themeColor="textSecondary" style={web && styles.webMutedText}
                accessibilityLabel={`${orderLabel}, based on each company’s lowest price across the listed fuels.`}>
                {orderLabel}
              </ThemedText>}
            </View>
            {!visibleSelection && <ThemedText themeColor="textSecondary" style={web && styles.webMutedText}>
              {authLoading || authenticated && fuel.initialLocationPending ? 'Finding your area…' :
                authenticated ? 'Select an area to see company prices.' : 'Reconnect to see company prices.'}
            </ThemedText>}
            {visibleSelection && !estimateLabel && !activeDetails && <View style={styles.loading} accessibilityLiveRegion="polite">
              <ActivityIndicator color={web ? WebHeaderAccent : undefined} />
              <ThemedText style={web && styles.webText}>Loading company prices…</ThemedText>
            </View>}
            {!estimateLabel && activeDetails?.error && <View>
              <ThemedText accessibilityRole="alert" style={web && styles.webText}>{activeDetails.error}</ThemedText>
              <DashboardAction title="Retry" onPress={() => { saveDetails(reportKey, undefined); setReportRetry(value => value + 1); }} />
            </View>}
            {activeDetails && !activeDetails.error && !tablePrices.length &&
              <ThemedText themeColor="textSecondary" style={web && styles.webMutedText}>
                No recent DOE company prices are available for this area.
              </ThemedText>}
            {!!tablePrices.length && <>
              <ThemedText type="small" themeColor="textSecondary" style={web && styles.webMutedText}>{estimateLabel ? `${estimateLabel} · ₱/L` :
                `DOE reported · ₱/L · ${report?.weekStart} to ${report?.weekEnd}`}</ThemedText>
              {hasPriceComparison && !estimateLabel && <ThemedText type="small" themeColor="textSecondary" style={web && styles.webMutedText}>
                Compared with the previous week’s DOE report · ◷ Previous price
              </ThemedText>}
              {rows.length ? <ScrollView horizontal contentContainerStyle={styles.tableContent}>
                <View style={[styles.table, web && styles.webTable, { minWidth: tableMinWidth }]}>
                  <View style={[styles.priceRow, styles.tableHeader, web && styles.webTableHeader]}>
                    <ThemedText type="smallBold" style={[styles.company, web && styles.webText]}>Company</ThemedText>
                    {grades.map(grade => <ThemedText key={grade.value} type="smallBold" style={[styles.amount, web && styles.webText]}>
                      {grade.label}
                    </ThemedText>)}
                  </View>
                  {rows.map(company => {
                    const station = stationsByCompany?.get(companyKey(company.name))?.station;
                    const Row = station ? Pressable : View;
                    const rowStyle = [styles.priceRow, styles.tableRow, web && styles.webTableRow];
                    return <Row key={company.name} {...(station ? {
                      accessibilityRole: 'button' as const,
                      accessibilityHint: 'Zooms to the station and opens its price details.',
                      onPress: () => focusStation(station),
                      style: ({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) =>
                        [rowStyle, (pressed || hovered) && (web ? styles.webBackground : styles.cityOptionActive)],
                    } : { style: rowStyle })}>
                      <ThemedText type="smallBold" style={[styles.company, station && styles.companyLink, web && styles.webText]}>
                        {company.name}
                      </ThemedText>
                      {grades.map(grade => {
                        const range = company.prices.get(grade.value);
                        const label = range ? companyPriceLabel(range) : '—';
                        const previous = range?.previousPrice;
                        const change = estimateLabel && !previous ? range?.changePerLiter : undefined;
                        const changeLabel = change === undefined ? null : change === 0 ? 'No change' :
                          `${change < 0 ? '↓' : '↑'} ₱${Math.abs(change).toFixed(2)}`;
                        const changeColor = change ? change < 0 ? 'advicePositive' : 'priceIncrease' : 'textSecondary';
                        return <View key={grade.value} style={styles.priceCell}>
                          <ThemedText type="small" numberOfLines={1} style={[styles.price, web && styles.webPrice]}
                            accessibilityLabel={`${company.name}, ${grade.label}, ${range ?
                              `${estimateLabel ? 'estimated, ' : ''}${label} pesos per liter` : 'unavailable'}`}>
                            {range ? `₱${label}` : label}
                          </ThemedText>
                          {changeLabel && <ThemedText type="small" numberOfLines={1}
                            themeColor={changeColor} style={[styles.price, web && webChangeStyles[changeColor]]}
                            accessibilityLabel={`${company.name}, ${grade.label}, ${change ?
                              `${change < 0 ? 'decrease' : 'increase'} of ₱${Math.abs(change).toFixed(2)} per liter` : 'no change'}`}>
                            {changeLabel}
                          </ThemedText>}
                          {range && previous && <PriceChangeDetails
                            company={company.name} grade={grade.label} price={range} previous={previous}
                            fade={{ change: changeFade, previous: previousFade }} reduceMotion={reduceMotion}
                            lineHeight={18 * Math.max(1, fontScale)} web={web} />}
                        </View>;
                      })}
                    </Row>;
                  })}
                </View>
              </ScrollView> : <ThemedText themeColor="textSecondary" style={web && styles.webMutedText}>
                No company prices for these fuels in the selected report.
              </ThemedText>}
            </>}
            {!web && showLocal && <RecentPriceUpdates area={showLocal.area.name} updates={fuel.updates} error={fuel.historyError} />}
          </View>
          {web && showLocal && <View style={[styles.panel, styles.comparison]}>
            <RecentPriceUpdates area={showLocal.area.name} updates={fuel.updates} error={fuel.historyError} />
          </View>}
        </View>
        {(!web || desktop) && <AppFooter lightBackground={web} />}
      </RefreshableScrollView>
    </SafeAreaView>
  </ThemedView>;
}

const styles = StyleSheet.create({
  page: { flex: 1 }, scroll: { flexGrow: 1 },
  webBackground: { backgroundColor: WebHeaderBackground },
  webText: { color: WebHeaderText },
  webMutedText: { color: WebHeaderMutedText },
  hero: { alignItems: 'center' },
  heroContent: { width: '100%', maxWidth: 1072, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 20, gap: 20 },
  desktopHeroContent: { paddingHorizontal: 24, paddingTop: 48, paddingBottom: 28, gap: 24 },
  heroArea: { gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  heroBar: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  heroAreaDetails: { flexShrink: 1, minWidth: 0, alignItems: 'flex-end', gap: 4, paddingTop: 8 },
  areaPriceSummary: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 4 },
  areaPriceText: { color: WebHeaderMutedText, fontSize: 12, lineHeight: 16, textAlign: 'right' },
  desktopAreaDetails: { paddingTop: 0 },
  heroAreaButton: { minHeight: 44, maxWidth: '100%', flexDirection: 'row', alignItems: 'center',
    gap: 5, paddingHorizontal: 10, borderWidth: 1, borderRadius: pill.frame.borderRadius,
    borderColor: '#D5DEE9', backgroundColor: '#FAFBFD' },
  heroAreaButtonHovered: { borderColor: WebHeaderAccent },
  heroAreaName: { flexShrink: 1, color: WebHeaderText },
  heroAreaArrow: { color: WebHeaderText },
  heroAreaSearch: { gap: 6 },
  desktopAreaSearch: { position: 'absolute', top: '100%', right: 0, width: 300, padding: 8, borderRadius: 12,
    backgroundColor: colors.panel },
  heroLead: { gap: 20 },
  desktopHeroLead: { flexDirection: 'row', alignItems: 'center', gap: 24 },
  heroIntro: { gap: 20 },
  desktopHeroIntro: { flex: 1, minWidth: 0 },
  desktopHeroNotices: { width: '37%', minWidth: 356 },
  heroCopy: { width: '100%', maxWidth: 650, gap: 12 },
  heroDate: { color: WebHeaderAccent, textTransform: 'uppercase', fontFamily: Fonts.mono, fontSize: 11, letterSpacing: 1.6 },
  heroTitle: { color: WebHeaderText, fontFamily: Fonts.sans, fontSize: 37, lineHeight: 40, fontWeight: '800', letterSpacing: -1.4 },
  desktopHeroTitle: { fontSize: 56, lineHeight: 56, letterSpacing: -2.5 },
  heroDescription: { color: WebHeaderMutedText, fontFamily: Fonts.sans },
  mobileHeader: { alignSelf: 'center', width: '100%', maxWidth: 1200, paddingHorizontal: scrollPadding, paddingTop: scrollPadding, paddingBottom: 10 },
  gutters: { paddingHorizontal: 12 }, wideGutters: { paddingHorizontal: 24 },
  dashboardWidth: { alignSelf: 'center', width: '100%', maxWidth: 1200 },
  dashboardTopSpacing: { paddingTop: 10 },
  stickyBar: { paddingBottom: 7 },
  anchoredAreaShadow: { boxShadow: WebHeaderShadow },
  anchoredAreaPanel: { borderTopColor: 'transparent' },
  content: { alignSelf: 'center', width: '100%', maxWidth: 1200, gap: 14, paddingTop: 7, paddingBottom: 20 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  panel: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.panel },
  priceGroup: { padding: 10, borderWidth: 1, borderRadius: fuelPanelRadius },
  newsPanel: { borderBottomWidth: 0, paddingBottom: 0, overflow: 'hidden' },
  joinedAreaPanel: { borderTopWidth: 0 },
  locationHeading: { flexDirection: 'row', alignItems: 'stretch', gap: 5, padding: 5, borderRadius: 10 },
  areaHeading: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 3, paddingHorizontal: 12, paddingVertical: 8 },
  areaLabel: { fontSize: 12, lineHeight: 16 },
  areaTitle: { flexShrink: 1, fontSize: 16, lineHeight: 20, fontWeight: '700', letterSpacing: -0.4 },
  wideAreaTitle: { fontSize: 27, lineHeight: 30, letterSpacing: -0.6 },
  mapShortcutLabel: { color: '#EDECE7', fontSize: 11, lineHeight: 15 },
  mapShortcut: { alignSelf: 'center', backgroundColor: dispenserColors.cabinet, borderColor: '#77796E', paddingHorizontal: 4 },
  control: { minWidth: 44, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 9, gap: 6, borderWidth: 1, borderRadius: 10, borderColor: colors.border, backgroundColor: colors.raised },
  controlActive: { borderColor: colors.accent, backgroundColor: colors.accentSurface },
  controlDimmed: { opacity: 0.65 },
  cityList: { gap: 6, padding: 12 },
  search: { flex: 1, minWidth: 0, minHeight: 44, borderWidth: 1, borderRadius: pill.frame.borderRadius,
    paddingHorizontal: 16, paddingVertical: 10, borderColor: FuelAccent, backgroundColor: colors.inset },
  webSearch: { outlineWidth: 0 },
  webSearchFocused: { outlineStyle: 'solid', outlineOffset: 1, outlineWidth: 2, outlineColor: FuelAccent },
  cityOption: { paddingHorizontal: 9, paddingVertical: 8, borderRadius: 8 },
  cityOptionActive: { backgroundColor: colors.raised },
  sectionTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  comparison: { padding: 12, gap: 12 },
  webComparison: { backgroundColor: '#FAFBFD', borderColor: '#D5DEE9', borderRadius: 16, padding: 14 },
  desktopComparison: { padding: 24 },
  comparisonTitle: { flexGrow: 1, flexShrink: 1, gap: 2 },
  webComparisonTitle: { borderLeftWidth: 3, borderLeftColor: FuelAccent, paddingLeft: 10 },
  comparisonControls: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  tableContent: { flexGrow: 1 },
  table: { flex: 1, borderRadius: 12, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.inset },
  tableHeader: { backgroundColor: colors.raised },
  webTable: { borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent' },
  webTableHeader: { backgroundColor: WebHeaderBackground, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  tableRow: { borderTopWidth: 1, borderColor: colors.border },
  webTableRow: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#D5DEE9' },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 12, paddingHorizontal: 7 },
  company: { flex: 0.85, minWidth: 0 }, amount: { flex: 1, minWidth: 0, textAlign: 'right', fontVariant: ['tabular-nums'] },
  companyLink: { color: colors.accent, textDecorationLine: 'underline' },
  priceCell: { flex: 1, minWidth: 0 },
  changeDetails: { justifyContent: 'center' },
  previousPrice: { ...StyleSheet.absoluteFill, justifyContent: 'center' },
  price: { textAlign: 'right', fontVariant: ['tabular-nums'], fontSize: 12, lineHeight: 18 },
  webPrice: { color: WebHeaderText, fontWeight: '700' },
});
