import { useIsFocused } from 'expo-router';
import { useEffect, useRef, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppIcon } from '@/components/app-icon';
import { dashboardStyles as dashboard } from '@/components/dashboard.styles';
import { GasUpBrand } from '@/components/gasup-brand';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { ThemedText } from '@/components/themed-text';
import { WebHeaderAccent, WebHeaderText } from '@/constants/theme';
import { keepSearchOpen, useFuelArea } from '@/fuel/fuel-area';
import { fuelPriceColors as colors } from '@/fuel/fuel-price-colors';

export function FuelAreaHeader({ brand, summary, desktop = false, active = true }: {
  brand?: ReactNode;
  summary?: ReactNode;
  desktop?: boolean;
  active?: boolean;
}) {
  const { authenticated, areaTitle, shortAreaTitle, citySearchSource, citySearchInput, citySearchResults,
    closeCitySearch, openCitySearch } = useFuelArea();
  const header = useRef<View>(null);
  const { height } = useWindowDimensions();
  const expanded = active && citySearchSource === 'header';
  useEffect(() => {
    if (Platform.OS !== 'web' || !expanded) return;
    const dismissOutside = (event: PointerEvent) => {
      const element = header.current;
      if (element instanceof Node && event.target instanceof Node && !element.contains(event.target)) closeCitySearch();
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [closeCitySearch, expanded]);

  const selector = <View style={[styles.details, desktop && styles.desktopDetails]}>
    <Pressable {...keepSearchOpen} accessibilityRole="button"
      accessibilityLabel={`Change fuel price location. ${areaTitle}`}
      accessibilityState={{ expanded, disabled: !authenticated }}
      disabled={!authenticated} onPress={() => openCitySearch('header')}
      style={({ pressed, hovered }) => [styles.button, hovered && styles.hovered, pressed && styles.pressed]}>
      <AppIcon name="location-pin" color={WebHeaderAccent} />
      <ThemedText numberOfLines={1} type="smallBold" style={styles.name}>{shortAreaTitle}</ThemedText>
      <ThemedText accessible={false} aria-hidden style={styles.arrow}>▾</ThemedText>
    </Pressable>
    {summary}
  </View>;
  return <View ref={header} style={styles.header}>
    {brand ? <View style={dashboard.mobileBrandBar}>{brand}{selector}</View> : selector}
    {expanded && <View style={[styles.search, desktop && styles.desktopSearch]}>
      {citySearchInput}
      <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: height * 0.4 }}>
        {citySearchResults}
      </ScrollView>
    </View>}
  </View>;
}

export function MobileWebFuelAreaHeader({ summary }: { summary?: ReactNode }) {
  const focused = useIsFocused();
  return <View style={dashboard.mobileBrandArea}>
    <FuelAreaHeader brand={<GasUpBrand />} summary={summary} active={focused} />
  </View>;
}

const styles = StyleSheet.create({
  header: { gap: 12 },
  details: { flexShrink: 1, minWidth: 0, alignItems: 'flex-end', gap: 4, paddingTop: 8 },
  desktopDetails: { paddingTop: 0 },
  button: { minHeight: 44, maxWidth: '100%', flexDirection: 'row', alignItems: 'center',
    gap: 5, paddingHorizontal: 10, borderWidth: 1, borderRadius: pill.frame.borderRadius,
    borderColor: '#D5DEE9', backgroundColor: '#FAFBFD' },
  hovered: { borderColor: WebHeaderAccent },
  pressed: { opacity: 0.65 },
  name: { flexShrink: 1, color: WebHeaderText },
  arrow: { color: WebHeaderText },
  search: { gap: 6 },
  desktopSearch: { position: 'absolute', top: '100%', right: 0, width: 300, padding: 8, borderRadius: 12,
    backgroundColor: colors.panel },
});
