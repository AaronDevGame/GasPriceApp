import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';

const wordmark: number = require('@/assets/images/branding/gasup-wordmark-dark.svg');

export function GasUpBrand() {
  return <Link href="/" style={styles.brandLink} accessibilityLabel="GasUp Philippines home">
    <View>
      <Image source={wordmark} style={styles.wordmark} contentFit="contain" />
      <ThemedText style={styles.country}>PHILIPPINES</ThemedText>
    </View>
  </Link>;
}

const styles = StyleSheet.create({
  brandLink: { flexShrink: 0, alignSelf: 'center' },
  wordmark: { width: 108, aspectRatio: 2004 / 660 },
  country: { marginLeft: 2, fontSize: 9, lineHeight: 12, letterSpacing: 2, color: '#9DA9BA' },
});
