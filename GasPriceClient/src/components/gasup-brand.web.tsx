import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { GasUpBetaBadge } from '@/components/gasup-beta-badge';

const wordmark: number = require('@/assets/images/branding/gasup-wordmark-light.svg');

export function GasUpBrand() {
  return <Link href="/" style={styles.brandLink} accessibilityLabel="GasUp Beta home">
    <View style={styles.brand}>
      <Image source={wordmark} style={styles.wordmark} contentFit="contain" />
      <GasUpBetaBadge />
    </View>
  </Link>;
}

const styles = StyleSheet.create({
  brandLink: { flexShrink: 0, alignSelf: 'center' },
  brand: { paddingVertical: 4 },
  wordmark: { width: 128, aspectRatio: 2004 / 660 },
});
