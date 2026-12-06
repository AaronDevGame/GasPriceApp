import { RoadsideArt } from '@/components/roadside-art';
import { AppIcon } from '@/components/app-icon';
import { dashboardStyles as dashboard, webChangeStyles } from '@/components/dashboard.styles';
import { FuelAdviceNotices } from '@/components/fuel-advice-notices';
import { MobileWebFuelAreaHeader } from '@/components/fuel-area-header';
import { MobileHeader } from '@/components/mobile-header';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/auth-provider';
import { errorMessage } from '@/auth/http';
import { ThemedText } from '@/components/themed-text';
import { RefreshableScrollView } from '@/components/refreshable-scroll-view';
import { AppFooter } from '@/components/app-footer';
import { ThemedView } from '@/components/themed-view';
import { doeCoverageLabel, doeLocationLabel, type DoePreviousPrice, type DoePriceBrowseFeed, type DoePriceLocation } from '@/fuel/api';
import { useTheme } from '@/hooks/use-theme';
import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';
import { DesktopFuelAreaSlot } from '@/fuel/desktop-fuel-area-slot';
import { browseKey, defaultLocation, useFuelArea } from '@/fuel/fuel-area';
import { useHeaderComparison } from '@/fuel/header-prices';
import { RecentPriceUpdates } from '@/components/recent-price-updates';
import { DashboardAction } from '@/components/dashboard-action';
import { FuelNewsHeadline } from '@/components/fuel-news-headline';
import { Fonts, WebBorder, WebHeaderAccent, WebHeaderBackground, WebHeaderMutedText, WebHeaderText } from '@/constants/theme';
import { useLatestNews } from '@/news/use-latest-news';
import { mapAreaForLocation, sameLocation } from '@/fuel/selection';
import { mapCache } from '@/map/cache';
import FuelMap, { type FuelMapHandle } from '@/map/fuel-map';
import { containsFeature } from '@/map/geometry';
import { areaPrices as aggregateMapAreaPrices, type MapArea } from '@/map/hierarchy';
import { cityPriceLabel, priceLabel, reportDate } from '@/map/labels';
import { cityStations, type StationMarker } from '@/map/stations';
import type { CompanyPrice, Point } from '@/map/types';
import { companyKey, estimateCompanyPrices, latestConfirmedAdjustment, mapCompanyChange } from '@/fuel/weekly-adjustment-estimate';
import { companyFuelGrades as grades, companyPriceLabel, describeDoePriceChange } from '@/fuel/company-prices';
import { nearestStationsByCompany, type StationPriceSource } from '@/map/station-prices';
import { dispenserColors, fuelPriceColors as colors } from '@/fuel/fuel-price-colors';

const scrollPadding = 20;
// React Native Web supports CSS sticky positioning in addition to native View positions.
const webStickyPosition = { position: 'sticky' as ViewStyle['position'] };
const headlineDate = new Intl.DateTimeFormat('en-PH', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila',
});
const compactPrice = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
const mapAreaGrades = [
  ['gasoline', 'Gasoline 91'],
  ['gasoline95', 'Gasoline 95'],
  ['diesel', 'Diesel'],
] as const;
type CompanyReport = { report?: DoePriceBrowseFeed['selected']; error?: string };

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
        style={[styles.price, web && dashboard.webMutedText]}>{`◷ ₱${prior}`}</ThemedText>
    </Animated.View>
  </View>;
}

export default function FuelPricesScreen() {
  const focused = useIsFocused();
  const { fuel, authenticated, browseSession, browseRequests, browse, visibleSelection, detectedLocation,
    deviceLocation, mapLocation, manual, areaTitle, shortAreaTitle, areaDirectory, choose, returnToLocation,
    searchedSelection } = useFuelArea();
  const { comparison, setComparison } = useHeaderComparison();
  const news = useLatestNews({ refreshOnForeground: false });
  const map = useRef<FuelMapHandle>(null);
  const scroll = useRef<ScrollView>(null);
  const scrollHeight = useRef(0);
  const scrollOffset = useRef(0);
  const toolbarHeight = useRef(0);
  const mapLayout = useRef<{ y: number; height: number }>(null);
  const [topHeight, setTopHeight] = useState(0);
  const [cardHeight, setCardHeight] = useState(0);
  const [mapHeadingHeight, setMapHeadingHeight] = useState(0);
  const [scrollContentWidth, setScrollContentWidth] = useState<number>();
  const nativeScrollY = useSharedValue(0);
  const cardY = useSharedValue<number | null>(null);
  const toolbarY = useSharedValue<number | null>(null);
  const nativeCardPosition = useAnimatedStyle(() => {
    const y = cardY.get();
    return { transform: [{ translateY: y === null ? 0 : Math.max(0, nativeScrollY.get() - y) }] };
  });
  const nativeToolbarPosition = useAnimatedStyle(() => {
    const y = toolbarY.get();
    return { transform: [{ translateY: y === null ? 0 : Math.max(0, nativeScrollY.get() + cardHeight - y) }] };
  });
  const [selectedMapArea, setSelectedMapArea] = useState<MapArea | null>(null);
  const [loadedMapArea, setLoadedMapArea] = useState<MapArea | null>(null);
  const [pastMap, setPastMap] = useState(false);
  const [comparisonY, setComparisonY] = useState<number | null>(null);
  const [mapRefreshing, setMapRefreshing] = useState(false);
  const { loading: authLoading, error: authError, restore } = useAuth();
  const theme = useTheme();
  const { fontScale, width } = useWindowDimensions();
  const web = Platform.OS === 'web';
  const wide = width >= 900;
  const desktop = web && wide;
  const mobileWeb = web && !desktop;
  const compactLocationActions = width < 480;
  const gutters = wide ? dashboard.wideGutters : dashboard.gutters;
  const canvasOutset = gutters.paddingHorizontal +
    Math.max(0, ((scrollContentWidth ?? width) - dashboard.content.maxWidth) / 2);
  const [details, setDetails] = useState<{ session: typeof browseSession; entries: Record<string, CompanyReport> }>();
  const [reportRetry, setReportRetry] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const requestMapLocation = (onLocated: () => void) => {
    void fuel.useLocation(() => {
      onLocated();
      returnToLocation();
    });
  };
  const [, updateMapPrices] = useState(0);
  useEffect(() => {
    if (searchedSelection) map.current?.clearSelection();
  }, [searchedSelection]);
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
  const mapAreaExpiry = authenticated && selectedMapArea ? mapCache.nextPriceExpiry(selectedMapArea.members) : Infinity;
  useEffect(() => {
    if (!Number.isFinite(mapAreaExpiry)) return;
    const timer = setTimeout(() => updateMapPrices(value => value + 1), Math.max(1, mapAreaExpiry - Date.now()));
    return () => clearTimeout(timer);
  }, [mapAreaExpiry]);
  useEffect(() => {
    if (!focused || !authenticated || !selectedMapArea) return;
    let active = true;
    void mapCache.loadPrices(selectedMapArea.members).catch(() => {
      // Keep available prices when some city reports fail to load.
    }).then(() => {
      if (active) setLoadedMapArea(selectedMapArea);
    });
    return () => { active = false; };
  }, [focused, authenticated, selectedMapArea, mapAreaExpiry]);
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
  }, [browse, browseRequests, reportKey, reportRetry, saveDetails, visibleSelection]);
  const chooseOnMap = useCallback((location: DoePriceLocation, cityId?: string) => {
    choose(location, mapLocation, cityId);
  }, [choose, mapLocation]);
  // Count only the content that scrolls out of view above the pinned controls.
  const unpinnedHeight = topHeight + (desktop ? 0 : mapHeadingHeight);
  useEffect(() => {
    if (!focused || !comparison || comparisonY === null || authLoading) return;
    const frame = requestAnimationFrame(() => {
      if (authenticated && comparison.location &&
          (!visibleSelection || !sameLocation(visibleSelection, comparison.location))) {
        map.current?.clearSelection();
        choose(comparison.location);
      }
      scroll.current?.scrollTo({ y: unpinnedHeight + comparisonY, animated: false });
      setComparison(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [authenticated, authLoading, choose, comparison, comparisonY, unpinnedHeight, focused, visibleSelection, setComparison]);

  const refreshingRef = useRef(false);
  const refresh = async (source: 'manual' | 'foreground') => {
    if (refreshingRef.current || fuel.busy) return;
    const requests = browseRequests.current;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      if (!authenticated) { await restore(); return; }
      // A fresh GPS fix can recenter the map while someone is browsing another area.
      const priceCities = [...(selectedMapArea?.members ?? []), ...(selectedCity ? [selectedCity] : [])];
      await Promise.allSettled([source === 'manual' && fuel.refresh(), news.reload(), map.current?.refresh(),
        priceCities.length && mapCache.loadPrices(priceCities, true)]);
      if (visibleSelection && requests === browseRequests.current) {
        if (requests.get(reportKey)?.expiresAt !== Infinity) requests.delete(reportKey);
        setReportRetry(value => value + 1);
      }
    } finally { refreshingRef.current = false; setRefreshing(false); }
  };
  useForegroundRefresh(() => { void refresh('foreground'); });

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
  const updateScrollPosition = useCallback(() => {
    const layout = mapLayout.current;
    setPastMap(!!layout && scrollOffset.current >= unpinnedHeight + layout.y + layout.height);
  }, [unpinnedHeight]);
  useEffect(updateScrollPosition, [updateScrollPosition]);
  const scrollToMap = () => {
    const layout = mapLayout.current;
    if (layout) scroll.current?.scrollTo({ y: unpinnedHeight + layout.y, animated: true });
  };
  const scrollToMapDetails = () => {
    const layout = mapLayout.current;
    if (layout) {
      const stickyHeight = cardHeight + toolbarHeight.current;
      const hiddenHeight = scrollHeight.current ? Math.max(0, layout.height - scrollHeight.current + stickyHeight) : 0;
      scroll.current?.scrollTo({ y: unpinnedHeight + layout.y + hiddenHeight, animated: true });
    }
  };
  const focusStation = (station: StationMarker) => {
    if (selectedCity && map.current?.focusStation(station, selectedCity.id)) scrollToMapDetails();
  };
  const hasThreeDigitPrice = tablePrices.some(price => price.maxPricePerLiter >= 99.995);
  const tableMinWidth = (hasThreeDigitPrice ? 352 : 332) * Math.max(1, fontScale);
  const localPending = authenticated && !manual && !mapPrices && !report?.prices.length &&
    !(showingLocal && fuel.doePrices?.prices.length) && !showLocal &&
    (fuel.initialLocationPending || fuel.busy);
  const areaPanelColors = { backgroundColor: theme.backgroundElement, borderColor: theme.backgroundSelected };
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
  const areaPriceSummary = areaPrices.length > 0 && <View style={[styles.areaPriceSummary, mobileWeb && styles.mobileAreaPriceSummary]}>
    <ThemedText style={styles.areaPriceText}>Est. ₱/L</ThemedText>
    {areaPrices.map(price => <ThemedText key={price} style={styles.areaPriceText}>
      {`· ${price}`}
    </ThemedText>)}
  </View>;
  const selectedMapPrices = authenticated && selectedMapArea
    ? aggregateMapAreaPrices(selectedMapArea, { prices: { get: id => mapCache.price(id) } }) : null;
  const areaReport = selectedMapPrices && (selectedMapPrices.reported === 0 &&
    !selectedMapPrices.complete && loadedMapArea !== selectedMapArea
    ? 'Loading fuel prices…' : priceLabel(selectedMapPrices));
  const hasAreaPrices = !!selectedMapPrices?.reported;
  const showMapShortcut = !mobileWeb && pastMap;
  // Reserve room for a single-line heading and a complete price row even before prices load.
  const areaTextScale = Math.max(1, fontScale);
  const areaHeadingHeight = Math.max(showMapShortcut ? styles.control.minHeight : 0,
    Math.ceil(styles.areaTitle.lineHeight * areaTextScale));
  const areaTileHeight = 2 * (styles.areaFuelPrice.paddingVertical + styles.areaFuelPrice.borderWidth) +
    Math.ceil((styles.areaFuelName.lineHeight + styles.areaFuelAmount.lineHeight) * areaTextScale);
  const areaCardSize = { minHeight: 2 * (styles.areaPanel.padding + styles.areaPanel.borderWidth) +
    areaHeadingHeight + styles.areaPanel.gap + areaTileHeight };
  const fuelAreaCard =
    <View style={[web ? dashboard.webPanel : areaPanelColors, styles.areaPanel, areaCardSize, styles.areaShadow]}>
      <View style={styles.areaHeading}>
        <View style={styles.areaName}>
          <ThemedText accessibilityRole="header" aria-level={3}
            style={[styles.areaTitle, !hasAreaPrices && styles.emptyAreaTitle, web && dashboard.webText]}>
            {selectedMapArea?.name ?? areaTitle}
          </ThemedText>
          {areaReport && <ThemedText type="small" themeColor="textSecondary" style={[styles.areaReport, web && dashboard.webMutedText]}>
            {areaReport}
          </ThemedText>}
        </View>
        {showMapShortcut && <Pressable accessibilityRole="button" accessibilityLabel="Show on map"
          onPress={scrollToMap}
          style={({ pressed, hovered }) => [styles.control, styles.mapShortcut, hovered && styles.controlActive, pressed && styles.controlDimmed]}>
          <AppIcon name="map" color={dispenserColors.plate} />
          {!compactLocationActions && <ThemedText type="smallBold" style={styles.mapShortcutLabel}>Show on map</ThemedText>}
        </Pressable>}
      </View>
      {selectedMapPrices && hasAreaPrices && <View style={styles.areaFuelPrices}>
        {mapAreaGrades.map(([grade, name]) => {
          const range = selectedMapPrices[grade];
          const amount = range ? `₱${range.minPrice.toFixed(2)}–${range.maxPrice.toFixed(2)}/L` : 'Unavailable';
          return <View key={grade} style={[styles.areaFuelPrice, styles[grade]]}>
            <ThemedText type="smallBold" style={styles.areaFuelName}>{name}</ThemedText>
            <ThemedText type="smallBold" style={[styles.areaFuelAmount, width < 360 && styles.narrowFuelAmount]}>
              {amount}
            </ThemedText>
          </View>;
        })}
      </View>}
    </View>;

  const renderMapLayout = (mapHeading: ReactNode, toolbar: ReactNode, mapContent: ReactNode) => {
    return (
      <RefreshableScrollView ref={scroll} lightBackground={web} style={web ? dashboard.webBackground : undefined}
        contentContainerStyle={dashboard.scroll} keyboardShouldPersistTaps="handled"
        onLayout={event => { scrollHeight.current = event.nativeEvent.layout.height; }}
        onScroll={event => {
          scrollOffset.current = event.nativeEvent.contentOffset.y;
          if (!web) nativeScrollY.set(scrollOffset.current);
          updateScrollPosition();
        }}
        scrollEventThrottle={16}
        refreshing={refreshing || mapRefreshing} onRefresh={() => refresh('manual')}
        refreshEnabled={!fuel.busy} removeClippedSubviews={false}>
        <View onLayout={({ nativeEvent: { layout } }) => {
          setTopHeight(layout.height);
          setScrollContentWidth(layout.width);
        }}>
          {web ? <View style={dashboard.hero}>
            <RoadsideArt scene="home" />
            <View style={[dashboard.heroContent, desktop && dashboard.desktopHeroContent]}>
              <View style={[styles.heroLead, desktop && styles.desktopHeroLead]}>
                <View style={[styles.heroIntro, desktop && styles.desktopHeroIntro]}>
                  <View style={dashboard.heroCopy}>
                    <ThemedText type="smallBold" style={styles.heroDate}>
                      Philippine pump prices · {headlineDate.format(news.now)}
                    </ThemedText>
                    <ThemedText accessibilityRole="header" aria-level={1} style={[dashboard.heroTitle, desktop && dashboard.desktopHeroTitle]}>
                      Find fuel. Save money
                    </ThemedText>
                    <ThemedText style={dashboard.heroDescription}>
                      See confirmed fuel price changes and estimated prices per liter in your area.
                    </ThemedText>
                  </View>
                </View>
                <View style={desktop && styles.desktopHeroNotices}>
                  <FuelAdviceNotices compact={!desktop} active={focused} />
                </View>
              </View>
            </View>
          </View> : <MobileHeader style={styles.mobileHeader} showLocationPicker />}
          {!authenticated && !authLoading && <View style={[dashboard.content, gutters]}>
            <ThemedText accessibilityRole="alert" style={web && dashboard.webText}>{authError ?? 'You are signed out. Reconnect to load fuel prices.'}</ThemedText>
            <DashboardAction title="Reconnect" onPress={() => void restore()} />
          </View>}
          {news.items.length > 0 && <View style={[styles.dashboardWidth, styles.newsSpacing, gutters]}>
            <FuelNewsHeadline items={news.items} compact={!desktop} />
          </View>}
          <View style={[styles.dashboardWidth, gutters, styles.sectionHeadingSpacing]}>
            <ThemedText accessibilityRole="header" aria-level={2} type="smallBold"
              style={[dashboard.sectionLabel, web && dashboard.webText]}>Fuel area</ThemedText>
          </View>
        </View>
        <Animated.View style={[styles.dashboardWidth, gutters, styles.stickyArea, web ? [webStickyPosition, styles.stickyAreaTop] : nativeCardPosition]}
          onLayout={({ nativeEvent: { layout: { y, height } } }) => {
            if (!web) cardY.set(y);
            setCardHeight(height);
          }}>
          {fuelAreaCard}
        </Animated.View>
        {!desktop && <View style={[styles.dashboardWidth, gutters, styles.mapHeadingSpacing]}
          onLayout={event => setMapHeadingHeight(event.nativeEvent.layout.height)}>
          {mapHeading}
        </View>}
        <Animated.View style={[styles.dashboardWidth, gutters, styles.stickyToolbar,
          desktop && [styles.desktopMapToolbar, dashboard.webBackground],
          web ? [webStickyPosition, { top: cardHeight }] : nativeToolbarPosition]}
          onLayout={({ nativeEvent: { layout: { y, height } } }) => {
            if (!web) toolbarY.set(y);
            toolbarHeight.current = height;
          }}>
          {desktop ? <>
            <View>{mapHeading}</View>
            <View style={styles.inlineMapControls}>{toolbar}</View>
          </> : toolbar}
        </Animated.View>
        <View style={[dashboard.content, gutters]}>
          {!!fuel.locationNote && (fuel.outsideCoverage ||
            (fuel.locationPermission !== 'blocked' && !manual && !localPending && (!fuel.userCoordinates || fuel.busy || fuel.error))) &&
            <ThemedText type="small" themeColor="textSecondary" style={web && dashboard.webMutedText} accessibilityLiveRegion="polite">
              {fuel.locationNote}
            </ThemedText>}
          {authenticated && !manual && fuel.error && <ThemedText accessibilityRole="alert" style={web && dashboard.webText}>{fuel.error}</ThemedText>}
          {localPending && !refreshing && <View style={styles.loading}>
            <ActivityIndicator color={web ? WebHeaderText : undefined} />
            <ThemedText type="small" style={web && dashboard.webText}>Updating local prices…</ThemedText>
          </View>}
          {mapContent}
          {mobileWeb && areaPriceSummary}
          <View style={[styles.panel, styles.comparison, web && dashboard.webPanel, web && desktop && dashboard.desktopPanel]}
            onLayout={event => setComparisonY(event.nativeEvent.layout.y)}>
            <View style={styles.comparisonControls}>
              <View style={[styles.comparisonTitle, web && dashboard.webSectionHeading]}>
                <ThemedText accessibilityRole="header" aria-level={2}
                  style={[dashboard.sectionTitle, web && dashboard.webText]}>
                  {estimateLabel && visibleSelection ? `Estimated pump prices in ${shortAreaTitle}` : 'Company prices'}
                </ThemedText>
                {visibleSelection && !estimateLabel && <ThemedText type="small" themeColor="textSecondary" style={web && dashboard.webMutedText}>
                  {report?.prices.length ? doeCoverageLabel(report) : doeLocationLabel(visibleSelection)}
                </ThemedText>}
              </View>
              {!!rows.length && <ThemedText type="small" themeColor="textSecondary" style={web && dashboard.webMutedText}
                accessibilityLabel={`${orderLabel}, based on each company’s lowest price across the listed fuels.`}>
                {orderLabel}
              </ThemedText>}
            </View>
            {!visibleSelection && <ThemedText themeColor="textSecondary" style={web && dashboard.webMutedText}>
              {authLoading || authenticated && fuel.initialLocationPending ? 'Finding your area…' :
                authenticated ? 'Select an area to see company prices.' : 'Reconnect to see company prices.'}
            </ThemedText>}
            {visibleSelection && !estimateLabel && !activeDetails && <View style={styles.loading} accessibilityLiveRegion="polite">
              <ActivityIndicator color={web ? WebHeaderAccent : undefined} />
              <ThemedText style={web && dashboard.webText}>Loading company prices…</ThemedText>
            </View>}
            {!estimateLabel && activeDetails?.error && <View>
              <ThemedText accessibilityRole="alert" style={web && dashboard.webText}>{activeDetails.error}</ThemedText>
              <DashboardAction title="Retry" onPress={() => { saveDetails(reportKey, undefined); setReportRetry(value => value + 1); }} />
            </View>}
            {activeDetails && !activeDetails.error && !tablePrices.length &&
              <ThemedText themeColor="textSecondary" style={web && dashboard.webMutedText}>
                No recent DOE company prices are available for this area.
              </ThemedText>}
            {!!tablePrices.length && <>
              <ThemedText type="small" themeColor="textSecondary" style={web && dashboard.webMutedText}>{estimateLabel ? `${estimateLabel} · ₱/L` :
                `DOE reported · ₱/L · ${report?.weekStart} to ${report?.weekEnd}`}</ThemedText>
              {hasPriceComparison && !estimateLabel && <ThemedText type="small" themeColor="textSecondary" style={web && dashboard.webMutedText}>
                Compared with the previous week’s DOE report · ◷ Previous price
              </ThemedText>}
              {rows.length ? <ScrollView horizontal contentContainerStyle={styles.tableContent}>
                <View style={[styles.table, web && styles.webTable, { minWidth: tableMinWidth }]}>
                  <View style={[styles.priceRow, styles.tableHeader, web && styles.webTableHeader]}>
                    <ThemedText type="smallBold" style={[styles.company, web && dashboard.webText]}>Company</ThemedText>
                    {grades.map(grade => <ThemedText key={grade.value} type="smallBold" style={[styles.amount, web && dashboard.webText]}>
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
                        [rowStyle, (pressed || hovered) && (web ? dashboard.webBackground : styles.companyLinkActive)],
                    } : { style: rowStyle })}>
                      <ThemedText type="smallBold" style={[styles.company, station && styles.companyLink, web && dashboard.webText]}>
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
              </ScrollView> : <ThemedText themeColor="textSecondary" style={web && dashboard.webMutedText}>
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
    );
  };

  return <ThemedView style={[dashboard.page, web && dashboard.webBackground]}>
    {desktop && focused && areaPriceSummary && <DesktopFuelAreaSlot>{areaPriceSummary}</DesktopFuelAreaSlot>}
    <SafeAreaView style={[dashboard.page, web && dashboard.webBackground]}>
      {mobileWeb && <MobileWebFuelAreaHeader onShowMap={pastMap ? scrollToMap : undefined} />}
      <FuelMap ref={map} onAreaSelectionChange={setSelectedMapArea} location={mapLocation} manualLocation={manual?.location} userCoordinates={fuel.userCoordinates}
        userLocation={deviceLocation} stationPriceSource={stationPriceSource} onNearbyStationFocus={scrollToMapDetails}
        canvasOutset={canvasOutset}
        onMapLayout={event => {
          mapLayout.current = event.nativeEvent.layout;
          updateScrollPosition();
        }}
        onRequestLocation={authenticated ? requestMapLocation : undefined}
        locationPermission={fuel.locationPermission} locationNote={fuel.locationNote} locationBusy={fuel.busy}
        outsideCoverage={fuel.outsideCoverage}
        onReturnToLocation={returnToLocation}
        locations={areaDirectory?.locations} onLocationChange={chooseOnMap}
        initialLocationPending={fuel.initialLocationPending} foregroundRefreshing={refreshing || mapRefreshing} onForegroundRefreshChange={setMapRefreshing}
        renderLayout={renderMapLayout} />
    </SafeAreaView>
  </ThemedView>;
}

const styles = StyleSheet.create({
  areaPriceSummary: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 4 },
  mobileAreaPriceSummary: { justifyContent: 'flex-start' },
  areaPriceText: { color: WebHeaderMutedText, fontSize: 12, lineHeight: 16, textAlign: 'right' },
  heroLead: { gap: 20 },
  desktopHeroLead: { flexDirection: 'row', alignItems: 'center', gap: 24 },
  heroIntro: { gap: 20 },
  desktopHeroIntro: { flex: 1, minWidth: 0 },
  desktopHeroNotices: { width: '37%', minWidth: 356 },
  heroDate: { color: WebHeaderAccent, textTransform: 'uppercase', fontFamily: Fonts.mono, fontSize: 11, letterSpacing: 1.6 },
  mobileHeader: { alignSelf: 'center', width: '100%', maxWidth: 1200, paddingHorizontal: scrollPadding, paddingTop: scrollPadding, paddingBottom: 10 },
  dashboardWidth: { alignSelf: 'center', width: '100%', maxWidth: 1200 },
  newsSpacing: { paddingTop: 10 },
  sectionHeadingSpacing: { paddingTop: 24, paddingBottom: 8 },
  mapHeadingSpacing: { paddingTop: 12, paddingBottom: 6 },
  stickyArea: { zIndex: 11, paddingTop: 4, paddingBottom: 6 },
  stickyAreaTop: { top: 0 },
  stickyToolbar: { zIndex: 10, paddingBottom: 8 },
  desktopMapToolbar: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 4 },
  inlineMapControls: { flex: 1, minWidth: 0 },
  areaShadow: {
    boxShadow: Platform.OS === 'web'
      ? '0px 4px 6px -2px rgba(16, 24, 40, 0.32), 0px 9px 14px -5px rgba(16, 24, 40, 0.38)'
      : '0px 4px 6px -2px rgba(0, 0, 0, 0.72), 0px 9px 14px -5px rgba(0, 0, 0, 0.8)',
  },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  panel: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.panel },
  areaPanel: { padding: 8, gap: 6, justifyContent: 'center', borderWidth: 1, borderRadius: 14 },
  areaHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 },
  areaName: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6 },
  areaTitle: { flexShrink: 1, fontSize: 16, lineHeight: 20, fontWeight: '700', letterSpacing: -0.3 },
  emptyAreaTitle: { fontSize: 20, lineHeight: 24 },
  areaReport: { maxWidth: '100%', fontSize: 10, lineHeight: 13 },
  areaFuelPrices: { flexDirection: 'row', gap: 4 },
  areaFuelPrice: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 3, paddingVertical: 4, borderRadius: 7, borderWidth: 1 },
  gasoline: { backgroundColor: '#E2F4E9', borderColor: '#C1E5CF' },
  gasoline95: { backgroundColor: '#FBE8E8', borderColor: '#F1CDCF' },
  diesel: { backgroundColor: '#FFF2D3', borderColor: '#F1DDA8' },
  areaFuelName: { color: '#1B345A', fontSize: 10, lineHeight: 13, textAlign: 'center' },
  areaFuelAmount: { color: '#1B345A', fontSize: 12, lineHeight: 15, fontVariant: ['tabular-nums'], textAlign: 'center' },
  narrowFuelAmount: { fontSize: 10, lineHeight: 13 },
  mapShortcutLabel: { color: '#EDECE7', fontSize: 11, lineHeight: 15 },
  mapShortcut: { alignSelf: 'center', backgroundColor: dispenserColors.cabinet, borderColor: '#77796E', paddingHorizontal: 4 },
  control: { minWidth: 44, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 9, gap: 6, borderWidth: 1, borderRadius: 10, borderColor: colors.border, backgroundColor: colors.raised },
  controlActive: { borderColor: colors.accent, backgroundColor: colors.accentSurface },
  controlDimmed: { opacity: 0.65 },
  companyLinkActive: { backgroundColor: colors.raised },
  comparison: { padding: 12, gap: 12 },
  comparisonTitle: { flexGrow: 1, flexShrink: 1, gap: 2 },
  comparisonControls: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  tableContent: { flexGrow: 1 },
  table: { flex: 1, borderRadius: 12, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.inset },
  tableHeader: { backgroundColor: colors.raised },
  webTable: { borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent' },
  webTableHeader: { backgroundColor: WebHeaderBackground, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  tableRow: { borderTopWidth: 1, borderColor: colors.border },
  webTableRow: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: WebBorder },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 12, paddingHorizontal: 7 },
  company: { flex: 0.85, minWidth: 0 }, amount: { flex: 1, minWidth: 0, textAlign: 'right', fontVariant: ['tabular-nums'] },
  companyLink: { color: colors.accent, textDecorationLine: 'underline' },
  priceCell: { flex: 1, minWidth: 0 },
  changeDetails: { justifyContent: 'center' },
  previousPrice: { ...StyleSheet.absoluteFill, justifyContent: 'center' },
  price: { textAlign: 'right', fontVariant: ['tabular-nums'], fontSize: 12, lineHeight: 18 },
  webPrice: { color: WebHeaderText, fontWeight: '700' },
});
