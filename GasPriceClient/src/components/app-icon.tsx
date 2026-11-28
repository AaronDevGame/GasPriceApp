import { StyleSheet, View, type ColorValue } from 'react-native';

export type AppIconName = 'overview' | 'fuel' | 'news' | 'changes' | 'location' | 'location-pin' | 'map' | 'map-pin' | 'search';

/** Small cross-platform line icons without a font or native dependency. */
export function AppIcon({ name, color = '#9DA9BA', locationState = 'active' }: {
  name: AppIconName;
  color?: ColorValue;
  locationState?: 'idle' | 'active' | 'blocked';
}) {
  const line = { borderColor: color };
  if (name === 'search') return <View style={styles.frame} accessible={false}>
    <View style={[styles.lens, line]} />
    <View style={[styles.handle, { backgroundColor: color }]} />
  </View>;
  if (name === 'map-pin' || name === 'location-pin') {
    const compact = name === 'map-pin';
    return <View style={[styles.frame, compact && styles.pinFrame]} accessible={false}>
      <View style={[styles.pinOutline, !compact && styles.locationPinOutline, line]}>
        <View style={[styles.pinDot, !compact && styles.locationPinDot, { backgroundColor: color }]} />
      </View>
    </View>;
  }
  if (name === 'map') return <View style={styles.frame} accessible={false}>
    <View style={[styles.mapOutline, line]}>
      <View style={[styles.mapPanel, line]} />
    </View>
  </View>;
  return <View style={styles.frame} accessible={false}>
    {name === 'location' ? <>
      <View style={[styles.crosshairHorizontal, { backgroundColor: color }]} />
      <View style={[styles.crosshairVertical, { backgroundColor: color }]} />
      <View style={[styles.locationRing, line]} />
      {locationState === 'active' && <View style={[styles.locationDot, { backgroundColor: color }]} />}
      {locationState === 'blocked' && <View style={[styles.locationSlash, { backgroundColor: color }]} />}
    </>
      : name === 'overview' ? <View style={styles.grid}>{[0, 1, 2, 3].map(n => <View key={n} style={[styles.square, line]} />)}</View>
      : name === 'changes' ? <View style={styles.bars}>{[8, 15, 21].map(height => <View key={height} style={[styles.bar, { height, backgroundColor: color }]} />)}</View>
      : name === 'news' ? <View style={[styles.paper, line]}>{[0, 1, 2].map(n => <View key={n} style={[styles.rule, { backgroundColor: color }]} />)}</View>
      : <><View style={[styles.pump, line]}><View style={[styles.window, line]} /><View style={[styles.rule, { backgroundColor: color }]} /></View><View style={[styles.hose, line]} /></>}
  </View>;
}
const styles = StyleSheet.create({
  lens: { position: 'absolute', left: 2, top: 2, width: 15, height: 15, borderRadius: 8, borderWidth: 2 },
  handle: { position: 'absolute', left: 14, top: 17, width: 9, height: 2, borderRadius: 1, transform: [{ rotate: '45deg' }] },
  crosshairHorizontal: { position: 'absolute', width: 24, height: 2 },
  crosshairVertical: { position: 'absolute', width: 2, height: 24 },
  locationRing: { position: 'absolute', width: 17, height: 17, borderWidth: 2, borderRadius: 9, backgroundColor: '#1A2029' },
  locationSlash: { position: 'absolute', width: 28, height: 4, borderWidth: 1, borderColor: '#1A2029', transform: [{ rotate: '-45deg' }] },
  locationDot: { width: 7, height: 7, borderRadius: 4 },
  frame: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  mapOutline: { width: 21, height: 16, borderWidth: 1.6, borderRadius: 2, alignItems: 'center', transform: [{ skewY: '-9deg' }] },
  mapPanel: { width: 7, flex: 1, borderLeftWidth: 1.6, borderRightWidth: 1.6 },
  pinFrame: { width: 12, height: 15, flexShrink: 0 },
  pinOutline: { width: 9, height: 9, borderWidth: 1.2, borderRadius: 5, borderBottomRightRadius: 0,
    transform: [{ rotate: '45deg' }], alignItems: 'center', justifyContent: 'center' },
  pinDot: { width: 2.5, height: 2.5, borderRadius: 2 },
  locationPinOutline: { width: 17, height: 17, borderWidth: 2, borderRadius: 9 },
  locationPinDot: { width: 5, height: 5, borderRadius: 3 },
  grid: { width: 21, height: 21, flexDirection: 'row', flexWrap: 'wrap', gap: 3 },
  square: { width: 9, height: 9, borderWidth: 1.6, borderRadius: 2 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 22 },
  bar: { width: 4, borderRadius: 2 },
  paper: { width: 21, height: 20, borderWidth: 1.6, borderRadius: 3, padding: 4, gap: 3 },
  rule: { height: 1.5, width: '100%', borderRadius: 1 },
  pump: { width: 15, height: 22, borderWidth: 1.6, borderRadius: 3, padding: 3, gap: 4, marginRight: 5 },
  window: { height: 7, borderWidth: 1.3, borderRadius: 1 },
  hose: { position: 'absolute', right: 0, top: 6, width: 6, height: 14, borderWidth: 1.6, borderTopRightRadius: 4, borderBottomRightRadius: 3 },
});
