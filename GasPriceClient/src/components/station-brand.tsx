import { Image as ExpoImage } from 'expo-image';
import { Image, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { stationBrand, stationLogoAssets, stationLogoCrops } from '@/fuel/station-brands';

export { stationBrand } from '@/fuel/station-brands';

export function StationLogo({ name, logo, size = 44, circular = false }: {
  name: string;
  logo: ReturnType<typeof stationBrand>['logo'];
  size?: number;
  circular?: boolean;
}) {
  const dimensions = { width: size, height: size, ...(circular && { borderRadius: size / 2 }) };
  const scale = size / 44;
  if (logo === 'caltex') return <Image source={stationLogoAssets[logo]} style={dimensions} resizeMode="contain" accessibilityLabel="Caltex logo" />;
  if (logo === 'cleanfuel' || logo === 'ecooil') {
    const crop = stationLogoCrops[logo];
    return <View style={[styles.logoCrop, dimensions]}>
      <Image source={stationLogoAssets[logo]} style={{ width: crop.width * scale, height: size, left: crop.left * scale }}
        resizeMode="stretch" accessibilityLabel={`${name} logo`} />
    </View>;
  }
  if (logo) return <ExpoImage source={stationLogoAssets[logo]} style={dimensions} contentFit="contain" accessibilityLabel={`${name} logo`} />;
  return <View style={[styles.logoFallback, dimensions]} accessible={false}>
    <ThemedText type="smallBold" style={[styles.logoInitials, size < 30 && { fontSize: size * 0.53, lineHeight: size }]}>{name.split(/\s+/).map(word => word[0]).slice(0, 2).join('').toUpperCase()}</ThemedText>
  </View>;
}

const styles = StyleSheet.create({
  logoCrop: { overflow: 'hidden' },
  logoFallback: { borderRadius: 12, backgroundColor: '#34526A', alignItems: 'center', justifyContent: 'center' },
  logoInitials: { color: '#FFFFFF' },
});
