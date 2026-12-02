import { Image as ExpoImage } from 'expo-image';
import { Image, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';

const marks = {
  cityoil: require('@/assets/images/stations/cityoil.png'),
  filpride: require('@/assets/images/stations/filpride.png'),
  flyingv: require('@/assets/images/stations/flyingv.png'),
  hebron: require('@/assets/images/stations/hebron.png'),
  jetti: require('@/assets/images/stations/jetti.png'),
  petrogazz: require('@/assets/images/stations/petrogazz.png'),
  petron: require('@/assets/images/stations/petron.png'),
  phoenix: require('@/assets/images/stations/phoenix.png'),
  ptt: require('@/assets/images/stations/ptt.png'),
  shell: require('@/assets/images/stations/shell.svg'),
  seaoil: require('@/assets/images/stations/seaoil.svg'),
  totalenergies: require('@/assets/images/stations/totalenergies.png'),
  tpcenergy: require('@/assets/images/stations/tpcenergy.png'),
  unioil: require('@/assets/images/stations/unioil.png'),
};

export function stationBrand(value: string) {
  const key = value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  switch (key) {
    case 'pilipinasshell':
    case 'pilipinasshellpetroleumcorp':
    case 'pilipinasshellpetroleumcorporation':
    case 'shellpilipinas':
    case 'shellpilipinascorp':
    case 'shellpilipinascorporation':
    case 'shell': return { name: 'Shell', logo: 'shell' } as const;
    case 'seaoilphilippines':
    case 'seaoilphilippinescorp':
    case 'seaoilphilippinecorp':
    case 'seaoilphilippinescorporation':
    case 'seaoil': return { name: 'Seaoil', logo: 'seaoil' } as const;
    case 'unioilpetroleumphilippines':
    case 'unioilpetroleumphilippinesinc':
    case 'unioil': return { name: 'Unioil', logo: 'unioil' } as const;
    case 'totalenergies':
    case 'totalenergiesmarketingphilippines':
    case 'totalenergiesmarketingphilippinesinc':
    case 'totalphilippines':
    case 'totalphilippinescorp':
    case 'total': return { name: 'Total', logo: 'totalenergies' } as const;
    case 'caltex': return { name: 'Caltex', logo: 'caltex' } as const;
    case 'cleanfuel': return { name: 'Cleanfuel', logo: 'cleanfuel' } as const;
    case 'ecooil': return { name: 'EcoOil', logo: 'ecooil' } as const;
    case 'cityoilphilinc':
    case 'cityoil': return { name: 'City Oil', logo: 'cityoil' } as const;
    case 'filprideresources':
    case 'filprideresourcesinc':
    case 'filpride': return { name: 'Filpride', logo: 'filpride' } as const;
    case 'filprideresourcesmobility':
    case 'filpridemobility': return { name: 'Filpride/Mobility', logo: 'filpride' } as const;
    case 'flyingv': return { name: 'Flying V', logo: 'flyingv' } as const;
    case 'hebroncorp':
    case 'hebroncorporation':
    case 'hebron': return { name: 'Hebron', logo: 'hebron' } as const;
    case 'jettipetroleum':
    case 'jettipetroleuminc':
    case 'jetti': return { name: 'Jetti', logo: 'jetti' } as const;
    case 'pttphilippines':
    case 'pttphilippinescorp':
    case 'pttphilippinescorporation':
    case 'ptt': return { name: 'PTT', logo: 'ptt' } as const;
    case 'petrogazzventuresphilippinescorp':
    case 'petrogazzventuresphilippinescorporation':
    case 'petrogazz': return { name: 'Petro Gazz', logo: 'petrogazz' } as const;
    case 'petroncorp':
    case 'petroncorporation':
    case 'petron': return { name: 'Petron', logo: 'petron' } as const;
    case 'phoenixpetroleum':
    case 'phoenixpetroleumphilippinesinc':
    case 'phoenix': return { name: 'Phoenix', logo: 'phoenix' } as const;
    case 'tpcenergy':
    case 'tpcenergycorp':
    case 'tpcenergycorporation': return { name: 'TPC Energy Corporation', logo: 'tpcenergy' } as const;
    default: return { name: value.trim(), logo: null } as const;
  }
}

export function StationLogo({ name, logo, size = 44 }: { name: string; logo: ReturnType<typeof stationBrand>['logo']; size?: number }) {
  const dimensions = { width: size, height: size };
  const scale = size / 44;
  if (logo === 'caltex') return <Image source={require('@/assets/images/stations/caltex.png')} style={dimensions} resizeMode="contain" accessibilityLabel="Caltex logo" />;
  if (logo === 'cleanfuel') return <View style={[styles.logoCrop, dimensions]}>
    <Image source={require('@/assets/images/stations/cleanfuel.png')} style={{ width: 301 * scale, height: size, left: -2 * scale }} resizeMode="stretch" accessibilityLabel="Cleanfuel logo" />
  </View>;
  if (logo === 'ecooil') return <View style={[styles.logoCrop, dimensions]}>
    <Image source={require('@/assets/images/stations/ecooil.png')} style={{ width: 110 * scale, height: size, left: -4 * scale }} resizeMode="stretch" accessibilityLabel="EcoOil logo" />
  </View>;
  if (logo) return <ExpoImage source={marks[logo]} style={dimensions} contentFit="contain" accessibilityLabel={`${name} logo`} />;
  return <View style={[styles.logoFallback, dimensions]} accessible={false}>
    <ThemedText type="smallBold" style={[styles.logoInitials, size < 30 && { fontSize: size * 0.53, lineHeight: size }]}>{name.split(/\s+/).map(word => word[0]).slice(0, 2).join('').toUpperCase()}</ThemedText>
  </View>;
}

const styles = StyleSheet.create({
  logoCrop: { overflow: 'hidden' },
  logoFallback: { borderRadius: 12, backgroundColor: '#34526A', alignItems: 'center', justifyContent: 'center' },
  logoInitials: { color: '#FFFFFF' },
});
