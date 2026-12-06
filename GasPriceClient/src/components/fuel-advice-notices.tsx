import { Image } from 'expo-image';
import { Link, usePathname, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FuelAdviceCard } from '@/components/fuel-advice-card';
import { stationBrand, StationLogo } from '@/components/station-brand';
import { ThemedText } from '@/components/themed-text';
import { adviceSummary, companyRollbacks, type AdviceFuel } from '@/fuel/advice';
import { useFuelAdvice } from '@/fuel/use-fuel-advice';
import { formatPrice, getFuelAdjustments, type FuelAdjustmentWeek } from '@/fuel/api';
import { headerPrice, useHeaderComparison, useHeaderPrices, type HeaderFuel } from '@/fuel/header-prices';
import { fuelNozzles } from '@/fuel/nozzles';
import { useAuth } from '@/auth/auth-provider';
import { LightAdvicePalette, WebHeaderAccent } from '@/constants/theme';
import { useWebAppearance } from '@/hooks/use-web-appearance';
import { ThemePalette, useTheme } from '@/hooks/use-theme';
import { reportDate } from '@/map/labels';

function AdviceNotice({ fuel, onOpen, active, compact }: { fuel: HeaderFuel; onOpen: () => void; active: boolean; compact: boolean }) {
  const theme = useTheme();
  const { advice, loading, error } = useFuelAdvice(fuel, null, active);
  const rollbacks = useMemo(() => companyRollbacks(advice), [advice]);
  const reduceMotion = useReducedMotion();
  const rotationKey = JSON.stringify(rollbacks);
  const [slide, setSlide] = useState({ key: '', index: 0 });
  const index = slide.key === rotationKey ? slide.index : 0;
  const rollback = rollbacks[index];
  const brand = rollback ? stationBrand(rollback.company) : null;
  const [focused, setFocused] = useState(false);
  const label = fuel === 'gasoline' ? 'Gasoline 91' : 'Diesel';
  const summary = adviceSummary(advice, loading, error);
  const changeColor = advice?.reason === 'forecast_only' ? theme.adviceWait
    : summary.direction === 'down' ? theme.advicePositive : summary.direction === 'up' ? theme.priceIncrease : theme.textSecondary;
  const arrow = summary.direction === 'down' ? '↓' : summary.direction === 'up' ? '↑' : summary.direction === 'flat' ? '↔' : '';
  const change = rollback ? `↓ ${rollback.amount}`
    : summary.direction !== 'none' ? `${arrow} ${summary.amount}`.trim() : null;
  const progress = useSharedValue(1);
  const changeAnimation = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: -4 * (1 - progress.value) }],
  }));
  const rotates = active && !reduceMotion && rollbacks.length > 1;
  useEffect(() => {
    progress.set(1);
    if (!rotates) return;
    let advance: ReturnType<typeof setTimeout> | undefined;
    let hold: ReturnType<typeof setTimeout>;
    const nextSlide = () => {
      hold = setTimeout(() => {
        progress.set(withTiming(0, { duration: 180 }));
        advance = setTimeout(() => {
          setSlide(previous => ({ key: rotationKey,
            index: ((previous.key === rotationKey ? previous.index : 0) + 1) % rollbacks.length }));
          progress.set(withTiming(1, { duration: 220 }));
          nextSlide();
        }, 180);
      }, 3500);
    };
    nextSlide();
    return () => {
      clearTimeout(hold);
      clearTimeout(advance);
      cancelAnimation(progress);
    };
  }, [progress, rollbacks.length, rotates, rotationKey]);
  const notice = rollback ? `${rollback.effective ? 'Rollback since' : 'Effective'} ${reportDate(rollback.date)}`
    : advice ? summary.updateStatus : loading ? 'Checking…' : error ? 'Tap to retry' : 'View advice';
  const headingStyle = compact ? styles.compactHeadingText : styles.headingText;
  return <Pressable accessibilityRole="button"
    accessibilityLabel={[fuel === 'gasoline' ? 'Gasoline RON 91' : label, brand?.name, change, notice].filter(Boolean).join('. ')}
    accessibilityHint="Opens Should I gas up with this fuel selected"
    onPress={onOpen} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ hovered, pressed }) => [styles.notice, compact && styles.compactNotice, { backgroundColor: theme.backgroundElement,
      borderColor: focused || hovered ? '#76B4FF' : theme.backgroundSelected }, pressed && { opacity: 0.75 }]}>
    <View style={styles.fuelTitle}>
      <Image source={fuelNozzles[fuel]} style={[styles.nozzle, !compact && styles.desktopNozzle]} contentFit="contain"
        tintColor={fuel === 'gasoline' ? '#64D99B' : '#F2CB45'} accessible={false} />
      <ThemedText type="smallBold" style={[headingStyle, styles.centeredText]}>{label}</ThemedText>
    </View>
    {change && <Animated.View style={[styles.changeRow, rotates && changeAnimation]}>
      {brand && <StationLogo {...brand} size={compact ? 18 : 24} />}
      <ThemedText type="smallBold" style={[headingStyle, styles.centeredText, { color: rollback ? theme.advicePositive : changeColor }]}>{change}</ThemedText>
    </Animated.View>}
    <ThemedText type="small" themeColor="textSecondary" style={[compact ? styles.compactStatus : styles.desktopStatus, styles.centeredText]}>{notice}</ThemedText>
    <ThemedText aria-hidden themeColor="textSecondary" style={[styles.chevron, compact && styles.compactChevron]}>›</ThemedText>
  </Pressable>;
}

function AdvicePanel({ initialFuel, onClose, light }: { initialFuel: HeaderFuel; onClose: () => void; light: boolean }) {
  const theme = useTheme();
  const pathname = usePathname();
  const router = useRouter();
  const { setComparison } = useHeaderComparison();
  const [fuel, setFuel] = useState<AdviceFuel>(initialFuel);
  const advice = useFuelAdvice(fuel, null);
  const prices = useHeaderPrices();
  const price = fuel === 'kerosene' ? null : headerPrice(prices, fuel, companyRollbacks(advice.advice).length > 0);
  const { session } = useAuth();
  const authenticated = session?.state === 'authenticated';
  const [weeks, setWeeks] = useState<FuelAdjustmentWeek[]>();
  const [weekUnavailable, setWeekUnavailable] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    void getFuelAdjustments(3).then(feed => {
      if (active) {
        setWeeks(feed.groups);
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
        <FuelAdviceCard {...advice} roadside light={light} reload={reload} fuelType={fuel} onFuelChange={setFuel}
          weeklyAdjustments={authenticated ? weeks?.[0] ?? null : null}
          adjustmentHistory={authenticated ? weeks : undefined}
          weeklyAdjustmentsLoading={authenticated && weeks === undefined && !weekUnavailable}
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
        <Link href="/weekly-changes" onPress={onClose} style={[styles.weeklyLink, light && { color: WebHeaderAccent }]}>Weekly adjustments ↗</Link>
      </ScrollView>
    </View>
  </SafeAreaView>;
}

export function FuelAdviceNotices({ compact = false, active = true }: { compact?: boolean; active?: boolean }) {
  const light = useWebAppearance() === 'light' && Platform.OS === 'web';
  const [selectedFuel, setSelectedFuel] = useState<HeaderFuel | null>(null);
  const close = () => setSelectedFuel(null);
  return <View style={[styles.notices, compact ? styles.compactNotices : styles.desktopNotices]}>
    <AdviceNotice active={active} compact={compact} fuel="gasoline" onOpen={() => setSelectedFuel('gasoline')} />
    <AdviceNotice active={active} compact={compact} fuel="diesel" onOpen={() => setSelectedFuel('diesel')} />
    <Modal visible={selectedFuel !== null} transparent animationType="fade" onRequestClose={close}>
      {selectedFuel && <ThemePalette.Provider value={light ? LightAdvicePalette : null}>
        <AdvicePanel initialFuel={selectedFuel} onClose={close} light={light} />
      </ThemePalette.Provider>}
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  notices: { flexGrow: 1, flexShrink: 1 },
  compactNotices: { flexDirection: 'row', gap: 8 },
  desktopNotices: { gap: 12 },
  notice: { minWidth: 0, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 20,
    paddingHorizontal: 24, paddingVertical: 14, gap: 4 },
  compactNotice: { flex: 1, minHeight: 44, paddingHorizontal: 17, paddingVertical: 6, borderRadius: 13, gap: 2 },
  fuelTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  changeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 4 },
  centeredText: { flexShrink: 1, textAlign: 'center' },
  nozzle: { width: 15, height: 15, flexShrink: 0 },
  desktopNozzle: { width: 22, height: 22 },
  headingText: { fontSize: 19, lineHeight: 24 },
  compactHeadingText: { fontSize: 11, lineHeight: 16 },
  compactStatus: { fontSize: 11, lineHeight: 14 },
  desktopStatus: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  chevron: { position: 'absolute', right: 14, top: 14, fontSize: 24, lineHeight: 24, fontWeight: '700' },
  compactChevron: { right: 7, top: 8, fontSize: 15, lineHeight: 18 },
  priceDetails: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 4 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.65)', padding: 16 },
  panel: { width: '100%', maxWidth: 960, maxHeight: '100%', flexShrink: 1, borderRadius: 20, overflow: 'hidden' },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 16 },
  title: { fontSize: 22, lineHeight: 30, fontWeight: '700', flexShrink: 1 },
  close: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 8 },
  panelContent: { padding: 12, paddingTop: 0, gap: 12 },
  weeklyLink: { color: '#76B4FF', fontSize: 14, fontWeight: '600', padding: 12 },
});
