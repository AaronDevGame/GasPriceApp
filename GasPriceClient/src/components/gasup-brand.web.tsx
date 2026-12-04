import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { GasUpBetaBadge } from '@/components/gasup-beta-badge';
import { gasUpHomeLabel, GasUpTagline, useCompactGasUpBrand } from '@/components/gasup-tagline';
import { WebHeaderMutedText } from '@/constants/theme';

const wordmark: number = require('@/assets/images/branding/gasup-wordmark-light.svg');

export function GasUpBrand({ showTagline = true }: { showTagline?: boolean } = {}) {
  const compact = useCompactGasUpBrand();
  return <Link href="/" style={styles.brandLink} accessibilityLabel={showTagline ? gasUpHomeLabel : 'GasUp Beta home'}>
    <View style={styles.brand}>
      <View style={styles.wordmarkRow}>
        <Image source={wordmark} style={[styles.wordmark, compact && styles.compactWordmark]} contentFit="contain" />
        <GasUpBetaBadge />
      </View>
      {showTagline && <GasUpTagline color={WebHeaderMutedText} compact={compact} />}
    </View>
  </Link>;
}

const styles = StyleSheet.create({
  brandLink: { flexShrink: 0, alignSelf: 'center' },
  brand: { paddingVertical: 4 },
  wordmarkRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  wordmark: { width: 128, aspectRatio: 2004 / 660 },
  compactWordmark: { width: 90 },
});
