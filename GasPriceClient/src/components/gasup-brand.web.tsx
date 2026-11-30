import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';

const wordmark: number = require('@/assets/images/branding/gasup-wordmark-light.svg');

export function GasUpBrand() {
  return <Link href="/" style={styles.brandLink} accessibilityLabel="GasUp Philippines home">
    <View style={styles.brand}>
      <Image source={wordmark} style={styles.wordmark} contentFit="contain" />
      <ThemedText style={styles.country}>PHILIPPINES</ThemedText>
    </View>
  </Link>;
}

const styles = StyleSheet.create({
  brandLink: { flexShrink: 0, alignSelf: 'center' },
  brand: { backgroundColor: '#F1F5FA', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  wordmark: { width: 108, aspectRatio: 2004 / 660 },
  country: { marginLeft: 2, fontSize: 9, lineHeight: 12, letterSpacing: 2, color: '#123456' },
});
