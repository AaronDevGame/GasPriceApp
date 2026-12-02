import { Image } from 'expo-image';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

const sparkle: number = require('@/assets/images/branding/ai-sparkle.svg');
const tagline = 'AI-powered fuel price intelligence';

export const gasUpHomeLabel = `GasUp Beta home. ${tagline}`;

export function useCompactGasUpBrand() {
  const { width } = useWindowDimensions();
  return width < 420;
}

export function GasUpTagline({ color, compact }: { color: string; compact: boolean }) {
  return <View style={styles.tagline}>
    <Image source={sparkle} style={styles.sparkle} tintColor={color} accessible={false} />
    <Text style={[styles.text, { color }]}>
      {compact ? 'AI-powered\nfuel price intelligence' : tagline}
    </Text>
  </View>;
}

const styles = StyleSheet.create({
  tagline: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  sparkle: { width: 12, height: 12, marginTop: 2 },
  text: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
});
