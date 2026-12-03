import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/app-icon';
import { dashboardStyles as dashboard } from '@/components/dashboard.styles';
import { GasUpBrand } from '@/components/gasup-brand';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { ThemedText } from '@/components/themed-text';
import { WebHeaderAccent, WebHeaderBackground, WebHeaderText } from '@/constants/theme';
import { keepSearchOpen, useFuelArea } from '@/fuel/fuel-area';

export function FuelAreaHeader({ brand, summary, desktop = false, active = true }: {
  brand?: ReactNode;
  summary?: ReactNode;
  desktop?: boolean;
  active?: boolean;
}) {
  const { authenticated, areaTitle, shortAreaTitle, showCities, citySearchInput, citySearchResults,
    closeCitySearch, openCitySearch } = useFuelArea();
  const header = useRef<View>(null);
  const mobileSearch = useRef<View>(null);
  const trigger = useRef<View>(null);
  const restoreFocus = useRef(false);
  const expanded = active && showCities;
  const mobileExpanded = expanded && !desktop;
  const web = Platform.OS === 'web';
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
      style={({ pressed, hovered }) => [styles.button, styles.close, hovered && styles.hovered, pressed && styles.pressed]}>
      <ThemedText accessible={false} aria-hidden style={styles.closeLabel}>×</ThemedText>
    </Pressable>
    {desktop && <View style={styles.desktopResults}>{citySearchResults}</View>}
  </View>;
  const selector = <View style={[styles.details, desktop && styles.desktopDetails]}>
    {expanded && desktop ? searchRow : <Pressable ref={trigger} {...keepSearchOpen} accessibilityRole="button"
      accessibilityLabel={`Change fuel price location. ${areaTitle}`}
      accessibilityState={{ expanded: mobileExpanded, disabled: !authenticated || mobileExpanded }}
      disabled={!authenticated || mobileExpanded} onPress={openCitySearch}
      style={({ pressed, hovered }) => [styles.button, hovered && styles.hovered, pressed && styles.pressed]}>
      <AppIcon name="location-pin" color={WebHeaderAccent} />
      <ThemedText numberOfLines={1} type="smallBold" style={styles.name}>{shortAreaTitle}</ThemedText>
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
      style={[dashboard.mobileBrandBar, mobileExpanded && styles.hiddenHeader]}>{brand}{selector}</View> : selector}
    {mobileExpanded && (web ? <View pointerEvents="box-none" style={styles.webSearchOverlay}>{mobilePanel}</View> :
      <Modal transparent onRequestClose={dismissSearch}>
        <SafeAreaView style={styles.nativeSearchOverlay}>
          <Pressable accessible={false} onPress={dismissSearch} style={StyleSheet.absoluteFill} />
          {mobilePanel}
        </SafeAreaView>
      </Modal>)}
  </View>;
}

export function MobileWebFuelAreaHeader({ summary }: { summary?: ReactNode }) {
  const focused = useIsFocused();
  return <View style={dashboard.mobileBrandArea}>
    <FuelAreaHeader brand={<GasUpBrand />} summary={summary} active={focused} />
  </View>;
}

const styles = StyleSheet.create({
  header: { minWidth: 0 },
  details: { flexShrink: 1, minWidth: 0, alignItems: 'flex-end', gap: 4, paddingTop: 8 },
  desktopDetails: { paddingTop: 0 },
  button: { minHeight: 44, maxWidth: '100%', flexDirection: 'row', alignItems: 'center',
    gap: 5, paddingHorizontal: 10, borderWidth: 1, borderRadius: pill.frame.borderRadius,
    borderColor: '#D5DEE9', backgroundColor: '#FAFBFD' },
  hovered: { borderColor: WebHeaderAccent },
  pressed: { opacity: 0.65 },
  name: { flexShrink: 1, color: WebHeaderText },
  arrow: { color: WebHeaderText },
  searchRow: { minHeight: 44, flexDirection: 'row', gap: 6 },
  desktopSearchRow: { width: 300, zIndex: 1 },
  hiddenHeader: { opacity: 0 },
  webSearchOverlay: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  nativeSearchOverlay: { flex: 1, alignItems: 'center', paddingHorizontal: 16, paddingTop: 16 },
  mobileSearch: { width: '100%', maxWidth: 408, flexShrink: 1, gap: 6, padding: 8, borderRadius: 24,
    backgroundColor: WebHeaderBackground, boxShadow: '0px 8px 24px rgba(19, 29, 43, 0.24)' },
  desktopResults: { position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 6 },
  close: { width: 44, flexShrink: 0, justifyContent: 'center' },
  closeLabel: { color: WebHeaderText, fontSize: 24 },
});
