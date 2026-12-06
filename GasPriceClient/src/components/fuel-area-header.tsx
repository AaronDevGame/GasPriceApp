import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppearanceToggle } from '@/components/appearance-toggle';
import { AppIcon } from '@/components/app-icon';
import { dashboardStyles as dashboard } from '@/components/dashboard.styles';
import { GasUpBrand } from '@/components/gasup-brand';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { ThemedText } from '@/components/themed-text';
import { WebBorder, WebSurface, WebHeaderAccent, WebHeaderBackground, WebHeaderMutedText, WebHeaderText } from '@/constants/theme';
import { keepSearchOpen, useFuelArea } from '@/fuel/fuel-area';

export function FuelAreaHeader({ brand, summary, desktop = false, compact = false, active = true, onShowMap }: {
  brand?: ReactNode;
  summary?: ReactNode;
  desktop?: boolean;
  compact?: boolean;
  active?: boolean;
  onShowMap?: () => void;
}) {
  const { authenticated, areaTitle, shortAreaTitle, visibleSelection, showCities, citySearchInput, citySearchResults,
    closeCitySearch, openCitySearch } = useFuelArea();
  const header = useRef<View>(null);
  const mobileSearch = useRef<View>(null);
  const trigger = useRef<View>(null);
  const restoreFocus = useRef(false);
  const expanded = active && showCities;
  const mobileExpanded = expanded && !desktop;
  const web = Platform.OS === 'web';
  const province = compact && visibleSelection?.city ? visibleSelection.province : undefined;
  const dismissSearch = useCallback(() => {
    restoreFocus.current = true;
    closeCitySearch();
  }, [closeCitySearch]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!expanded) {
      if (restoreFocus.current) trigger.current?.focus();
      restoreFocus.current = false;
      return;
    }
    const dismissOutside = (event: PointerEvent) => {
      const element = mobileExpanded ? mobileSearch.current : header.current;
      if (element instanceof Node && event.target instanceof Node && !element.contains(event.target)) closeCitySearch();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismissSearch();
      }
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [closeCitySearch, dismissSearch, expanded, mobileExpanded]);

  const searchRow = expanded && <View {...keepSearchOpen} style={[styles.searchRow, desktop && styles.desktopSearchRow]}>
    {citySearchInput}
    <Pressable accessibilityRole="button" accessibilityLabel="Close location search" onPress={dismissSearch}
      style={({ pressed, hovered }) => [styles.button, styles.iconButton, hovered && styles.hovered, pressed && styles.pressed]}>
      <ThemedText accessible={false} aria-hidden style={styles.closeLabel}>×</ThemedText>
    </Pressable>
    {desktop && <View style={styles.desktopResults}>{citySearchResults}</View>}
  </View>;
  const selector = <View style={[styles.details, (desktop || compact) && styles.inlineDetails]}>
    {expanded && desktop ? searchRow : <Pressable ref={trigger} {...keepSearchOpen} accessibilityRole="button"
      accessibilityLabel={`Change fuel price location. ${areaTitle}`}
      accessibilityState={{ expanded: mobileExpanded, disabled: !authenticated || mobileExpanded }}
      disabled={!authenticated || mobileExpanded} onPress={openCitySearch}
      style={({ pressed, hovered }) => [styles.button, hovered && styles.hovered, pressed && styles.pressed]}>
      <AppIcon name="location-pin" color={WebHeaderAccent} />
      <View style={styles.locationText}>
        <ThemedText numberOfLines={1} type="smallBold" style={styles.name}>{shortAreaTitle}</ThemedText>
        {!!province && <ThemedText numberOfLines={1} style={styles.province}>{province}</ThemedText>}
      </View>
      <ThemedText accessible={false} aria-hidden style={styles.arrow}>▾</ThemedText>
    </Pressable>}
    {summary}
  </View>;
  const mobilePanel = mobileExpanded && <View ref={mobileSearch} accessibilityViewIsModal={!web}
    style={styles.mobileSearch}>
    {searchRow}
    {citySearchResults}
  </View>;
  return <View ref={header} style={styles.header}>
    {brand ? <View aria-hidden={mobileExpanded || undefined}
      style={[dashboard.mobileBrandBar, compact && styles.compactBrandBar, mobileExpanded && styles.hiddenHeader]}>
      {brand}{selector}
      {onShowMap && <Pressable accessibilityRole="button" accessibilityLabel="Show on map"
        disabled={mobileExpanded} onPress={onShowMap}
        style={({ pressed, hovered }) => [styles.button, styles.iconButton, hovered && styles.hovered, pressed && styles.pressed]}>
        <AppIcon name="map" color={WebHeaderAccent} />
      </Pressable>}
      {web && compact && <AppearanceToggle />}
    </View> : selector}
    {mobileExpanded && (web ? <View pointerEvents="box-none" style={styles.webSearchOverlay}>{mobilePanel}</View> :
      <Modal transparent onRequestClose={dismissSearch}>
        <SafeAreaView style={styles.nativeSearchOverlay}>
          <Pressable accessible={false} onPress={dismissSearch} style={StyleSheet.absoluteFill} />
          {mobilePanel}
        </SafeAreaView>
      </Modal>)}
  </View>;
}

export function MobileWebFuelAreaHeader({ onShowMap }: { onShowMap?: () => void }) {
  const focused = useIsFocused();
  return <View style={[dashboard.mobileBrandArea, styles.compactBrandArea]}>
    <FuelAreaHeader brand={<GasUpBrand showTagline={false} />} compact active={focused} onShowMap={onShowMap} />
  </View>;
}

const styles = StyleSheet.create({
  header: { minWidth: 0 },
  details: { flexShrink: 1, minWidth: 0, alignItems: 'flex-end', gap: 4, paddingTop: 8 },
  inlineDetails: { paddingTop: 0 },
  compactBrandArea: { paddingTop: 8, paddingBottom: 8 },
  compactBrandBar: { alignItems: 'center', gap: 8 },
  button: { minHeight: 44, maxWidth: '100%', flexDirection: 'row', alignItems: 'center',
    gap: 5, paddingHorizontal: 10, borderWidth: 1, borderRadius: pill.frame.borderRadius,
    borderColor: WebBorder, backgroundColor: WebSurface },
  hovered: { borderColor: WebHeaderAccent },
  pressed: { opacity: 0.65 },
  locationText: { flexShrink: 1, minWidth: 0 },
  name: { color: WebHeaderText },
  province: { color: WebHeaderMutedText, fontSize: 11, lineHeight: 14 },
  arrow: { color: WebHeaderText },
  searchRow: { minHeight: 44, flexDirection: 'row', gap: 6 },
  desktopSearchRow: { width: 300, zIndex: 1 },
  hiddenHeader: { opacity: 0 },
  webSearchOverlay: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  nativeSearchOverlay: { flex: 1, alignItems: 'center', paddingHorizontal: 16, paddingTop: 16 },
  mobileSearch: { width: '100%', maxWidth: 408, flexShrink: 1, gap: 6, padding: 8, borderRadius: 24,
    backgroundColor: WebHeaderBackground, boxShadow: '0px 8px 24px rgba(19, 29, 43, 0.24)' },
  desktopResults: { position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 6 },
  iconButton: { width: 44, flexShrink: 0, justifyContent: 'center' },
  closeLabel: { color: WebHeaderText, fontSize: 24 },
});
