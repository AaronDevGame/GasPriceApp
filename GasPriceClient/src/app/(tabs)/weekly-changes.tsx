import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Linking, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useAuth } from '@/auth/auth-provider';
import { isAppForeground } from '@/auth/foreground';
import { errorMessage } from '@/auth/http';
import { StationLogo, stationBrand } from '@/components/station-brand';
import { ThemedText } from '@/components/themed-text';
import { DashboardPage } from '@/components/dashboard-page';
import { dashboardStyles as dashboard, webChangeStyles } from '@/components/dashboard.styles';
import { LoadingSkeleton, SkeletonBlock } from '@/components/loading-skeleton';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { ThemedView } from '@/components/themed-view';
import { getFuelAdjustments, type FuelAdjustment, type FuelAdjustmentFeed } from '@/fuel/api';
import { estimatedAdjustmentWeek } from '@/fuel/weekly-adjustment-estimate';
import { WebBorder, WebSurface } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';
import { getNewsPage, type NewsItem } from '@/news/api';
import { useNewsClock } from '@/news/use-news-clock';

function dateLabel(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

function weekLabel(start: string, end: string, estimated = false) {
  const startDate = new Date(`${start}T00:00:00`);
  const endDate = new Date(`${end}T00:00:00`);
  const startOptions: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  const sameYear = startDate.getFullYear() === endDate.getFullYear();
  if (!sameYear) startOptions.year = 'numeric';
  const endLabel = estimated && sameYear ? endDate.toLocaleDateString('en-PH', startOptions) : dateLabel(end);
  return `${startDate.toLocaleDateString('en-PH', startOptions)} – ${endLabel}`;
}

function Change({ label, amount }: { label: string; amount: number | null }) {
  const web = Platform.OS === 'web';
  const color = amount && amount > 0 ? 'priceIncrease' : amount && amount < 0 ? 'advicePositive' : 'textSecondary';
  const value = amount === null ? 'Not listed' : amount > 0
    ? `↑ Increase ₱${amount.toFixed(2)}` : amount < 0 ? `↓ Decrease ₱${Math.abs(amount).toFixed(2)}` : 'No change';
  const spoken = amount === null ? 'not listed' : amount > 0
    ? `increase of ₱${amount.toFixed(2)} per liter` : amount < 0
      ? `decrease of ₱${Math.abs(amount).toFixed(2)} per liter` : 'no change';
  return <View style={styles.change} accessible accessibilityLabel={`${label}: ${spoken}`}>
    <ThemedText type="small" themeColor="textSecondary" style={web && dashboard.webMutedText}>{label}</ThemedText>
    <ThemedText type="smallBold" themeColor={color} style={web && webChangeStyles[color]}>{value}</ThemedText>
  </View>;
}

type Adjustment = Pick<FuelAdjustment, 'effectiveDatePhilippines' | 'gasolineChangePerLiter' |
  'dieselChangePerLiter' | 'keroseneChangePerLiter'> & { oilCompany: string | null; sourceUrl?: string };

const sortOptions = [
  { key: 'gasolineChangePerLiter', label: 'Gasoline' },
  { key: 'dieselChangePerLiter', label: 'Diesel' },
  { key: 'keroseneChangePerLiter', label: 'Kerosene' },
  { key: 'company', label: 'Company A–Z' },
] as const;
type SortBy = (typeof sortOptions)[number]['key'];
const nationwideName = 'Nationwide adjustment';

function WeeklyChangesSkeleton({ wide, web }: { wide: boolean; web: boolean }) {
  return <LoadingSkeleton label="Loading weekly changes">
    <View style={styles.week}>
      <View style={[styles.weekTabs, styles.skeletonTabs]}>
        {[152, 130, 130].map((width, index) =>
          <SkeletonBlock key={index} width={width} height={web ? 44 : 48} radius={web ? 24 : 12} />)}
      </View>
      <View style={styles.sortOptions}>
        <SkeletonBlock width={44} height={14} />
        {[76, 64, 80, 106].map(width =>
          <SkeletonBlock key={width} width={width} height={44} radius={22} />)}
      </View>
      <View style={[styles.week, wide && styles.adjustmentGrid]}>
        {[0, 1].map(index => <View key={index} style={wide && styles.adjustmentColumn}>
          <ThemedView type="backgroundElement" style={[styles.card, web && dashboard.webPanel]}>
            <View style={styles.cardHeader}>
              <SkeletonBlock width="44%" height={24} />
              <SkeletonBlock width={110} height={14} />
            </View>
            <View style={styles.changes}>
              {[0, 1, 2].map(fuel => <View key={fuel} style={styles.change}>
                <SkeletonBlock width={58} height={14} />
                <SkeletonBlock width={86} height={16} />
              </View>)}
            </View>
            <View style={styles.sourceLink}><SkeletonBlock width={112} height={16} /></View>
          </ThemedView>
        </View>)}
      </View>
    </View>
  </LoadingSkeleton>;
}

function AdjustmentCard({ item }: { item: Adjustment }) {
  const web = Platform.OS === 'web';
  const brand = item.oilCompany ? stationBrand(item.oilCompany) : null;
  const { sourceUrl } = item;
  return <ThemedView type="backgroundElement" style={[styles.card, web && dashboard.webPanel]}>
    <View style={styles.cardHeader}>
      <View style={styles.brand}>
        {brand && <StationLogo name={brand.name} logo={brand.logo} />}
        <ThemedText accessibilityRole="header" aria-level={2}
          style={[dashboard.sectionTitle, styles.company, web && dashboard.webText]}>{brand?.name ?? nationwideName}</ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={[styles.effectiveDate, web && dashboard.webMutedText]}>Effective {dateLabel(item.effectiveDatePhilippines)}</ThemedText>
    </View>
    <View style={styles.changes}>
      <Change label="Gasoline" amount={item.gasolineChangePerLiter} />
      <Change label="Diesel" amount={item.dieselChangePerLiter} />
      <Change label="Kerosene" amount={item.keroseneChangePerLiter} />
    </View>
    {sourceUrl && <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(sourceUrl)} style={styles.sourceLink}>
      <ThemedText type="smallBold" style={[styles.accent, web && dashboard.webLink]}>View source notice ↗</ThemedText>
    </Pressable>}
  </ThemedView>;
}

export default function WeeklyChangesScreen() {
  const { session, loading: authLoading, error: authError } = useAuth();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const web = Platform.OS === 'web';
  const focused = useIsFocused();
  const now = useNewsClock();
  const [feed, setFeed] = useState<FuelAdjustmentFeed | null>(null);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortBy>('gasolineChangePerLiter');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<Promise<void> | null>(null);
  const weekScroll = useRef<ScrollView>(null);
  const weekViewportWidth = useRef(0);
  const weekTabLayouts = useRef<Record<string, { x: number; width: number }>>({});
  const suppressWeekPress = useRef(false);
  const [cardEntrance] = useState(() => new Animated.Value(1));
  const authenticated = session?.state === 'authenticated';

  const load = useCallback(() => {
    if (!authenticated || pending.current) return pending.current ?? Promise.resolve();
    const request = Promise.allSettled([getFuelAdjustments(), getNewsPage()]).then(([official, headlines]) => {
      if (pending.current !== request) return;
      pending.current = null;
      if (official.status === 'fulfilled') {
        setFeed(official.value);
        setError(null);
      } else setError(errorMessage(official.reason));
      if (headlines.status === 'fulfilled') setNews(headlines.value.items);
      setLoading(false);
      setRefreshing(false);
    });
    pending.current = request;
    return request;
  }, [authenticated]);
  const refresh = () => {
    setRefreshing(true);
    return load();
  };

  useEffect(() => {
    if (focused) void load();
  }, [focused, load]);
  useEffect(() => () => { pending.current = null; }, [authenticated]);

  useForegroundRefresh(() => {
    if (authenticated && focused && !loading) void refresh();
  });

  const officialWeeks = authenticated ? feed?.groups ?? [] : [];
  const estimate = authenticated && feed ? estimatedAdjustmentWeek(officialWeeks, news, now) : null;
  const estimateStart = estimate?.weekStart;
  const availableWeeks = estimate ? [estimate, ...officialWeeks] : officialWeeks;
  const activeWeek = availableWeeks.find(week => week.weekStart === selectedWeek) ?? availableWeeks[0];
  const showingEstimate = activeWeek && 'cards' in activeWeek;
  const activeAdjustments = showingEstimate ? [...activeWeek.cards].map(([oilCompany, changes]) => ({
    id: oilCompany ?? 'nationwide', oilCompany, effectiveDatePhilippines: activeWeek.weekStart,
    gasolineChangePerLiter: changes.gasoline ?? null, dieselChangePerLiter: changes.diesel ?? null,
    keroseneChangePerLiter: changes.kerosene ?? null,
  })) : activeWeek?.adjustments ?? [];
  const activeCards = activeAdjustments
    .filter(item => item.gasolineChangePerLiter !== null ||
      item.dieselChangePerLiter !== null || item.keroseneChangePerLiter !== null)
    .sort((a, b) => {
      if (sortBy !== 'company') {
        const aChange = a[sortBy] ?? Infinity;
        const bChange = b[sortBy] ?? Infinity;
        if (aChange !== bChange) return aChange - bChange;
      }
      const aName = stationBrand(a.oilCompany ?? nationwideName).name;
      const bName = stationBrand(b.oilCompany ?? nationwideName).name;
      return aName.localeCompare(bName, 'en-PH');
    });

  useEffect(() => {
    if (!estimateStart || !focused) return;
    const timer = setInterval(() => { if (isAppForeground()) void load(); }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [estimateStart, focused, load]);

  useEffect(() => {
    if (Platform.OS !== 'web' || availableWeeks.length === 0) return;
    const scrollNode = weekScroll.current?.getScrollableNode() as HTMLElement | null;
    if (!scrollNode) return;

    let pointerId: number | null = null;
    let startX = 0;
    let startScrollLeft = 0;
    let dragged = false;
    let releasePressTimeout: number | undefined;

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      if (event.clientY >= scrollNode.getBoundingClientRect().bottom - 12) return;
      window.clearTimeout(releasePressTimeout);
      suppressWeekPress.current = false;
      pointerId = event.pointerId;
      startX = event.clientX;
      startScrollLeft = scrollNode.scrollLeft;
      dragged = false;
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      const distance = event.clientX - startX;
      if (!dragged && Math.abs(distance) < 5) return;
      if (!dragged) scrollNode.setPointerCapture(event.pointerId);
      dragged = true;
      suppressWeekPress.current = true;
      scrollNode.classList.add('is-dragging');
      scrollNode.scrollLeft = startScrollLeft - distance;
      event.preventDefault();
    };
    const onPointerEnd = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      pointerId = null;
      scrollNode.classList.remove('is-dragging');
      if (dragged) releasePressTimeout = window.setTimeout(() => { suppressWeekPress.current = false; }, 0);
    };

    scrollNode.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    return () => {
      window.clearTimeout(releasePressTimeout);
      scrollNode.classList.remove('is-dragging');
      scrollNode.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
    };
  }, [availableWeeks.length]);

  const selectWeek = (weekStart: string) => {
    const tab = weekTabLayouts.current[weekStart];
    if (tab) {
      weekScroll.current?.scrollTo({ x: Math.max(0, tab.x + tab.width / 2 - weekViewportWidth.current / 2), animated: true });
    }
    if (weekStart === activeWeek?.weekStart) return;
    cardEntrance.stopAnimation();
    cardEntrance.setValue(0);
    setSelectedWeek(weekStart);
    Animated.timing(cardEntrance, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  };

  return <DashboardPage scene="weekly" title="Weekly Changes" description="Announced fuel price increases and decreases by oil company, in pesos per liter."
    refreshing={refreshing} onRefresh={refresh} refreshEnabled={authenticated && !loading}>
    {(authLoading || (authenticated && loading)) && !activeWeek && <WeeklyChangesSkeleton wide={width >= 1000} web={web} />}
    {!authenticated && !authLoading && <ThemedText accessibilityRole="alert" style={web && dashboard.webText}>{authError ?? 'You are signed out. Open Fuel Prices and tap Reconnect.'}</ThemedText>}
    {error && <ThemedText accessibilityRole="alert" style={web && dashboard.webText}>{error} {Platform.OS === 'web' ? 'Pull down on a touch screen or reload this page to try again.' : 'Pull down to try again.'}</ThemedText>}
    {authenticated && !loading && !error && feed && availableWeeks.length === 0 && <ThemedView type="backgroundElement" style={[styles.card, web && dashboard.webPanel]}>
      <ThemedText accessibilityRole="header" aria-level={2} style={[dashboard.sectionTitle, web && dashboard.webText]}>No weekly changes yet</ThemedText>
      <ThemedText style={web && dashboard.webMutedText}>Changes will appear here when a DOE notice has been imported.</ThemedText>
    </ThemedView>}
    {activeWeek && <View style={styles.week}>
      <ScrollView ref={weekScroll} id="adjustment-week-tabs" horizontal showsHorizontalScrollIndicator role={web ? 'tablist' : undefined}
        onLayout={event => { weekViewportWidth.current = event.nativeEvent.layout.width; }}
        contentContainerStyle={styles.weekTabs} accessibilityLabel="Adjustment weeks">
        {availableWeeks.map(week => {
          const selected = week.weekStart === activeWeek.weekStart;
          const estimated = 'cards' in week;
          const label = weekLabel(week.weekStart, week.weekEnd, estimated);
          return <Pressable key={week.weekStart} accessibilityRole="tab" accessibilityState={{ selected }} aria-selected={selected}
            accessibilityLabel={estimated ? `${label} (estimate)` : label} onPress={() => {
              if (!suppressWeekPress.current) selectWeek(week.weekStart);
            }}
            onLayout={event => { weekTabLayouts.current[week.weekStart] = event.nativeEvent.layout; }}
            style={web
                ? [pill.frame, styles.webWeekTab, pill.item, selected && pill.webItemSelected]
                : [styles.weekTab, { backgroundColor: selected ? theme.backgroundSelected : theme.backgroundElement },
                  selected && styles.selectedWeekTab]}>
            <ThemedText type="smallBold" style={web ? selected ? pill.webLabelSelected : dashboard.webText : selected && styles.selectedWeekTabText}>
              {label}{estimated && <ThemedText themeColor="textSecondary" style={[styles.estimateLabel, web && (selected ? pill.webLabelSelected : dashboard.webMutedText)]}> (estimate)</ThemedText>}
            </ThemedText>
          </Pressable>;
        })}
      </ScrollView>
      {activeCards.length > 0 && <View style={styles.sortOptions}>
        <ThemedText type="smallBold" themeColor="textSecondary" style={web && dashboard.webMutedText}>Sort by</ThemedText>
        {sortOptions.map(({ key, label }) => {
          const selected = sortBy === key;
          return <Pressable key={key} accessibilityRole="button"
            accessibilityLabel={key === 'company' ? label : `${label} change, lowest first`}
            aria-pressed={web ? selected : undefined} accessibilityState={web ? undefined : { selected }}
            onPress={() => setSortBy(key)}
            style={[pill.frame, pill.item, web ? styles.webWeekTab : {
              backgroundColor: theme.backgroundElement, borderColor: theme.backgroundSelected,
            }, selected && (web ? pill.webItemSelected : styles.selectedWeekTab)]}>
            <ThemedText type="smallBold" style={web ? selected ? pill.webLabelSelected : dashboard.webText : selected && styles.selectedWeekTabText}>
              {label}
            </ThemedText>
          </Pressable>;
        })}
      </View>}
      {activeCards.length > 0 ? <Animated.View style={[styles.week, width >= 1000 && styles.adjustmentGrid, { opacity: cardEntrance,
        transform: [{ translateY: cardEntrance.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>
        {activeCards.map(item => <View key={item.id} style={width >= 1000 ? styles.adjustmentColumn : undefined}>
          <AdjustmentCard item={item} />
        </View>)}
      </Animated.View> : <ThemedView type="backgroundElement" style={[styles.card, web && dashboard.webPanel]}>
        <ThemedText style={web && dashboard.webMutedText}>No fuel price adjustments are listed for this week.</ThemedText>
      </ThemedView>}
    </View>}
    <ThemedText type="small" themeColor="textSecondary" style={web && dashboard.webMutedText}>{showingEstimate
      ? 'Company and fuel listings from the previous DOE notice. Changes per liter from confirmed GasPriceApp News.'
      : 'Based on DOE notices. These are changes per liter, not current pump prices.'}</ThemedText>
  </DashboardPage>;
}

const styles = StyleSheet.create({
  accent: { color: '#76B4FF' },
  skeletonTabs: { flexDirection: 'row', overflow: 'hidden' },
  week: { gap: 12 }, adjustmentGrid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' }, adjustmentColumn: { flexBasis: '48%', flexGrow: 1, minWidth: 0 },
  weekTabs: { gap: 8, paddingBottom: 8 },
  sortOptions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  weekTab: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  webWeekTab: { backgroundColor: WebSurface, borderColor: WebBorder },
  selectedWeekTab: { borderColor: '#76B4FF' },
  selectedWeekTabText: { color: '#76B4FF' },
  estimateLabel: { fontSize: 12, lineHeight: 16 },
  card: { padding: 20, borderRadius: 14, gap: 16 },
  cardHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  brand: { flex: 1, minWidth: 150, flexDirection: 'row', alignItems: 'center', gap: 10 },
  sourceLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  company: { flexShrink: 1 },
  effectiveDate: { textAlign: 'right', flexShrink: 1 },
  changes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  change: { flexGrow: 1, flexBasis: 100, gap: 4 },
});
