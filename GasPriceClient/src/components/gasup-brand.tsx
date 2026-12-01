import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppIcon } from '@/components/app-icon';
import { ThemedText } from '@/components/themed-text';

export function GasUpBrand() {
  return <Link href="/" style={styles.brandLink} accessibilityLabel="GasUp home">
    <View style={styles.brand}>
      <View style={styles.brandIcon}><AppIcon name="fuel" color="#76B4FF" /></View>
      <ThemedText style={styles.brandName}>GasUp</ThemedText>
    </View>
  </Link>;
}

const styles = StyleSheet.create({
  brandLink: { flexShrink: 0, alignSelf: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandIcon: { backgroundColor: '#21334B', borderRadius: 12, padding: 10 },
  brandName: { fontSize: 26, lineHeight: 32, fontWeight: '700' },
});
