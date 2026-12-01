import { Image } from 'expo-image';
import { Link, usePathname, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/app-icon';
import { FuelAdviceCard } from '@/components/fuel-advice-card';
import { ThemedText } from '@/components/themed-text';
import { adviceSummary, type AdviceFuel } from '@/fuel/advice';
import { useFuelAdvice } from '@/fuel/use-fuel-advice';
import { formatPrice, getFuelAdjustments, type FuelAdjustmentWeek } from '@/fuel/api';
import { headerArea, headerPrice, useHeaderComparison, useHeaderPrices, type HeaderFuel } from '@/fuel/header-prices';
import { fuelNozzles } from '@/fuel/nozzles';
import { useAuth } from '@/auth/auth-provider';
import { useTheme } from '@/hooks/use-theme';
import { reportDate } from '@/map/labels';

function AdviceNotice({ fuel, onOpen, active, compact }: { fuel: HeaderFuel; onOpen: () => void; active: boolean; compact: boolean }) {
  const theme = useTheme();
  const { advice, loading, error } = useFuelAdvice(fuel, null, active);
  const prices = useHeaderPrices();
  const price = headerPrice(prices, fuel);
  const area = price?.area ?? headerArea(prices.area);
  const amount = price ? `${formatPrice(price.range)}/L` : null;
  const priceLabel = price ? price.estimated ? `${price.area} estimate`
    : `${price.area} · DOE${price.baselineDate ? ` ${reportDate(price.baselineDate)}` : ''}${price.outdated ? ' · Outdated' : ''}`
    : [area, prices.loading ? 'Checking prices…' : 'Price unavailable'].filter(Boolean).join(' · ');
  const [focused, setFocused] = useState(false);
  const [priceWidth, setPriceWidth] = useState(0);
  const label = fuel === 'gasoline' ? 'Gasoline 91' : 'Diesel';
  const summary = adviceSummary(advice, loading, error);
  const changeColor = advice?.reason === 'forecast_only' ? theme.adviceWait
    : summary.direction === 'down' ? theme.advicePositive : summary.direction === 'up' ? theme.priceIncrease : theme.textSecondary;
  const arrow = summary.direction === 'down' ? '↓' : summary.direction === 'up' ? '↑' : summary.direction === 'flat' ? '↔' : '';
  const change = summary.direction !== 'none' ? `${arrow} ${summary.amount}`.trim() : null;
  const reduceMotion = useReducedMotion();
  const entryOffset = summary.direction === 'down' ? -5 : summary.direction === 'up' ? 5 : 0;
  const animateChange = active && !reduceMotion && entryOffset !== 0;
  const progress = useSharedValue(1);
  const changeAnimation = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: entryOffset * (1 - progress.value) }],
  }));
  useEffect(() => {
    if (!animateChange) return;
    progress.set(0);
    progress.set(withRepeat(withSequence(
      withTiming(1, { duration: 240 }),
      withDelay(15000, withTiming(0, { duration: 140 })),
    ), -1));
    return () => cancelAnimation(progress);
  }, [animateChange, change, entryOffset, progress]);
  const notice = advice ? summary.updateStatus : loading ? 'Checking…' : error ? 'Tap to retry' : 'View advice';
  const narrow = compact && priceWidth > 0 && priceWidth < 118;
  const headingStyle = compact ? [styles.compactHeadingText, narrow && styles.narrowText] : styles.headingText;
  const displayAmount = compact ? amount?.replace('–₱', '–') : amount;
  // Use the same tabular character allowance as the compact location summary.
  const amountSize = compact && displayAmount && priceWidth > 0
    ? Math.min(13, Math.floor(priceWidth / (displayAmount.length * 0.65)))
    : 13;
  const priceView = <View style={!compact && styles.desktopPrice}
    onLayout={compact ? event => setPriceWidth(event.nativeEvent.layout.width) : undefined}>
    {displayAmount && <ThemedText type="smallBold" numberOfLines={compact ? 1 : undefined} adjustsFontSizeToFit={compact}
      style={[styles.amount, compact && { fontSize: amountSize, lineHeight: amountSize + 4 }]}>{displayAmount}</ThemedText>}
    <View style={styles.priceCaption}>
      {area && <AppIcon name="map-pin" color={theme.textSecondary} />}
      <ThemedText type="small" themeColor="textSecondary" style={[styles.priceLabel, !compact && styles.desktopPriceLabel, narrow && styles.narrowCaption]}>{priceLabel}</ThemedText>
    </View>
  </View>;
  return <Pressable accessibilityRole="button"
    accessibilityLabel={[fuel === 'gasoline' ? 'Gasoline RON 91' : label, amount, priceLabel, change, notice].filter(Boolean).join('. ')}
    accessibilityHint="Opens Should I gas up with this fuel selected"
    onPress={onOpen} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ hovered, pressed }) => [styles.notice, compact && styles.compactNotice, { backgroundColor: theme.backgroundElement,
      borderColor: focused || hovered ? '#76B4FF' : theme.backgroundSelected }, pressed && { opacity: 0.75 }]}>
    <View style={styles.noticeTop}>
      <View style={styles.noticeMain}>
        <View style={[styles.fuelHeading, compact ? styles.compactFuelHeading : styles.desktopFuelHeading]}>
          <Image source={fuelNozzles[fuel]} style={[styles.nozzle, !compact && styles.desktopNozzle]} contentFit="contain"
            tintColor={fuel === 'gasoline' ? '#64D99B' : '#F2CB45'} accessible={false} />
          <View style={[styles.fuelText, compact && styles.compactFuelText]}>
            <ThemedText type="smallBold" style={headingStyle}>{label}</ThemedText>
            {change && <Animated.View style={animateChange ? changeAnimation : undefined}>
              <ThemedText type="smallBold" style={[headingStyle, { color: changeColor }]}>{change}</ThemedText>
            </Animated.View>}
          </View>
        </View>
        {!compact && priceView}
      </View>
      <ThemedText themeColor="textSecondary" style={!compact && styles.desktopChevron}>›</ThemedText>
    </View>
    {compact && priceView}
    <View style={styles.noticeRow}>
      <ThemedText type="small" themeColor="textSecondary" style={[compact ? styles.compactStatus : styles.desktopStatus, narrow && styles.narrowText]}>{notice}</ThemedText>
    </View>
  </Pressable>;
}

function AdvicePanel({ initialFuel, onClose }: { initialFuel: HeaderFuel; onClose: () => void }) {
  const theme = useTheme();
  const pathname = usePathname();
  const router = useRouter();
  const { setComparison } = useHeaderComparison();
  const [fuel, setFuel] = useState<AdviceFuel>(initialFuel);
  const advice = useFuelAdvice(fuel, null);
  const prices = useHeaderPrices();
  const price = fuel === 'kerosene' ? null : headerPrice(prices, fuel);
  const { session } = useAuth();
  const authenticated = session?.state === 'authenticated';
  const [week, setWeek] = useState<FuelAdjustmentWeek | null>();
  const [weekUnavailable, setWeekUnavailable] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    void getFuelAdjustments(1).then(feed => {
      if (active) {
        setWeek(feed.groups[0] ?? null);
        setWeekUnavailable(false);
      }
    }, () => { if (active) setWeekUnavailable(true); });
    return () => { active = false; };
  }, [authenticated, refreshCount]);
  const reload = () => {
    setRefreshCount(count => count + 1);
    return advice.reload();
  };
  const compare = () => {
    if (fuel !== 'kerosene') setComparison({ fuel, location: price?.location });
    onClose();
    if (pathname !== '/') router.navigate('/');
  };
  return <SafeAreaView style={styles.overlay}>
    <Pressable accessibilityRole="button" accessibilityLabel="Close refueling advice" onPress={onClose} style={StyleSheet.absoluteFill} />
    <View accessibilityViewIsModal style={[styles.panel, { backgroundColor: theme.background }]}>
      <View style={styles.panelHeader}>
        <ThemedText accessibilityRole="header" style={styles.title}>Should I gas up?</ThemedText>
        <Pressable accessibilityRole="button" accessibilityLabel="Close refueling advice" onPress={onClose}
          style={({ hovered, pressed }) => [styles.close, (hovered || pressed) && { backgroundColor: theme.backgroundSelected }]}>
          <ThemedText type="smallBold">Close ×</ThemedText>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.panelContent} keyboardShouldPersistTaps="handled">
        <FuelAdviceCard {...advice} reload={reload} fuelType={fuel} onFuelChange={setFuel}
          weeklyAdjustments={authenticated ? week ?? null : null}
          weeklyAdjustmentsLoading={authenticated && week === undefined && !weekUnavailable}
          weeklyAdjustmentsUnavailable={!authenticated || weekUnavailable}
          onCompare={fuel === 'kerosene' ? undefined : compare}
          onNavigate={onClose}
          priceDetails={price && <View style={[styles.priceDetails, {
            backgroundColor: theme.background, borderColor: theme.backgroundSelected,
          }]}>
            <ThemedText type="smallBold">{price.area}{fuel === 'gasoline' ? ' · Gasoline RON 91' : ' · Diesel'} · {formatPrice(price.range)}/L</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {price.localEstimate ? 'Local estimate' : price.estimated ? 'Estimated using confirmed adjustments' : 'DOE reported range'}
              {price.baselineDate ? ` · DOE data through ${reportDate(price.baselineDate)}` : ''}
              {price.outdated ? ' · Outdated' : ''}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">Actual prices vary by station.</ThemedText>
          </View>} />
        <Link href="/weekly-changes" onPress={onClose} style={styles.weeklyLink}>Weekly adjustments ↗</Link>
      </ScrollView>
    </View>
  </SafeAreaView>;
}

export function FuelAdviceNotices({ compact = false, active = true }: { compact?: boolean; active?: boolean }) {
  const [selectedFuel, setSelectedFuel] = useState<HeaderFuel | null>(null);
  const close = () => setSelectedFuel(null);
  return <View style={[styles.notices, compact ? styles.compactNotices : styles.desktopNotices]}>
    <AdviceNotice active={active} compact={compact} fuel="gasoline" onOpen={() => setSelectedFuel('gasoline')} />
    <AdviceNotice active={active} compact={compact} fuel="diesel" onOpen={() => setSelectedFuel('diesel')} />
    <Modal visible={selectedFuel !== null} transparent animationType="fade" onRequestClose={close}>
      {selectedFuel && <AdvicePanel initialFuel={selectedFuel} onClose={close} />}
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  notices: { flexDirection: 'row', flexGrow: 1, flexShrink: 1, gap: 10 },
  compactNotices: { gap: 8 },
  desktopNotices: { gap: 16 },
  notice: { flex: 1, minWidth: 0, justifyContent: 'space-between', borderWidth: 1, borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 14, gap: 8 },
  compactNotice: { paddingHorizontal: 8, paddingVertical: 8, justifyContent: 'flex-start', borderRadius: 13, gap: 3 },
  noticeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  noticeTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
  noticeMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  fuelHeading: { flexDirection: 'row', gap: 4, minWidth: 0 },
  desktopFuelHeading: { flex: 1, alignItems: 'flex-start' },
  compactFuelHeading: { flexShrink: 1, alignItems: 'center' },
  fuelText: { flexShrink: 1, alignItems: 'flex-start' },
  compactFuelText: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 },
  nozzle: { width: 18, height: 18, flexShrink: 0 },
  desktopNozzle: { width: 22, height: 22 },
  headingText: { fontSize: 19, lineHeight: 24 },
  compactHeadingText: { fontSize: 12, lineHeight: 18 },
  compactStatus: { flexShrink: 1, fontSize: 12, lineHeight: 16 },
  desktopStatus: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  desktopChevron: { fontSize: 24, lineHeight: 24, fontWeight: '700' },
  narrowText: { fontSize: 11, lineHeight: 15 },
  narrowCaption: { fontSize: 10, lineHeight: 14 },
  desktopPrice: { flex: 1, minWidth: 0 },
  amount: { fontSize: 19, lineHeight: 24, fontVariant: ['tabular-nums'] },
  priceCaption: { flexDirection: 'row', alignItems: 'flex-start', gap: 3 },
  priceLabel: { flexShrink: 1, fontSize: 11, lineHeight: 15 },
  desktopPriceLabel: { fontSize: 14, lineHeight: 19 },
  priceDetails: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 4 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.65)', padding: 16 },
  panel: { width: '100%', maxWidth: 960, maxHeight: '100%', flexShrink: 1, borderRadius: 20, overflow: 'hidden' },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 16 },
  title: { fontSize: 22, lineHeight: 30, fontWeight: '700', flexShrink: 1 },
  close: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 8 },
  panelContent: { padding: 12, paddingTop: 0, gap: 12 },
  weeklyLink: { color: '#76B4FF', fontSize: 14, fontWeight: '600', padding: 12 },
});
