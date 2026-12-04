import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppIcon } from '@/components/app-icon';
import { GasUpBetaBadge } from '@/components/gasup-beta-badge';
import { gasUpHomeLabel, GasUpTagline, useCompactGasUpBrand } from '@/components/gasup-tagline';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

export function GasUpBrand({ showTagline = true }: { showTagline?: boolean } = {}) {
  const theme = useTheme();
  const compact = useCompactGasUpBrand();
  return <Link href="/" style={styles.brandLink} accessibilityLabel={showTagline ? gasUpHomeLabel : 'GasUp Beta home'}>
    <View>
      <View style={styles.wordmarkRow}>
        <View style={styles.brandIcon}><AppIcon name="fuel" color="#76B4FF" /></View>
        <ThemedText style={styles.brandName}>GasUp</ThemedText>
        <GasUpBetaBadge />
      </View>
      {showTagline && <GasUpTagline color={theme.textSecondary} compact={compact} />}
    </View>
  </Link>;
}

const styles = StyleSheet.create({
  brandLink: { flexShrink: 0, alignSelf: 'center' },
  wordmarkRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  brandIcon: { backgroundColor: '#21334B', borderRadius: 12, padding: 10 },
  brandName: { fontSize: 26, lineHeight: 32, fontWeight: '700' },
});
