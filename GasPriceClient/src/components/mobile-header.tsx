import { useIsFocused } from 'expo-router';
import { Platform, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { FuelAdviceNotices } from '@/components/fuel-advice-notices';
import { FuelAreaHeader } from '@/components/fuel-area-header';
import { GasUpBrand } from '@/components/gasup-brand';
import { WebHeaderBackground } from '@/constants/theme';

// Render inside the screen's scroll content so branding and prices scroll together.
export function MobileHeader({ style, showLocationPicker = false }: {
  style?: StyleProp<ViewStyle>;
  showLocationPicker?: boolean;
}) {
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  if (Platform.OS === 'web' && width >= 900) return null;

  return <View style={[styles.header, Platform.OS === 'web' && styles.webHeader, style]}>
    {showLocationPicker
      ? <FuelAreaHeader brand={<GasUpBrand />} active={focused} />
      : <View style={styles.brand}><GasUpBrand /></View>}
    <FuelAdviceNotices compact />
  </View>;
}

const styles = StyleSheet.create({
  header: { gap: 12 },
  brand: { alignSelf: 'flex-start' },
  webHeader: { backgroundColor: WebHeaderBackground },
});
