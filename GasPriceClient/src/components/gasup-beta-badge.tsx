import { Platform, StyleSheet, Text, View } from 'react-native';

const gradient = 'linear-gradient(90deg, #C9284A, #6600D8)';

export function GasUpBetaBadge() {
  return <View style={styles.badge}>
    <Text style={styles.label}>BETA</Text>
  </View>;
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-end',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: '#971583',
    ...Platform.select({
      web: { backgroundImage: gradient },
      default: { experimental_backgroundImage: gradient },
    }),
  },
  label: { color: '#fff', fontSize: 10, lineHeight: 13, fontWeight: '700', letterSpacing: 0.5 },
});
