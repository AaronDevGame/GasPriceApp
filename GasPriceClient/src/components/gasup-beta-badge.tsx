import { useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';

const gradient = 'linear-gradient(90deg, #C9284A, #6600D8)';
const shineGradient = 'linear-gradient(110deg, transparent 15%, rgba(255, 255, 255, 0.42) 50%, transparent 85%)';
const shineStart = -32;

export function GasUpBetaBadge() {
  const reduceMotion = useReducedMotion();
  const shineOffset = useSharedValue(shineStart);
  const shineAnimation = useAnimatedStyle(() => ({
    transform: [{ translateX: shineOffset.get() }],
  }));

  useEffect(() => {
    if (reduceMotion) return;
    shineOffset.set(shineStart);
    shineOffset.set(withRepeat(withSequence(
      withDelay(3200, withTiming(96, { duration: 850, easing: Easing.linear })),
      withTiming(shineStart, { duration: 0 }),
    ), -1));
    return () => cancelAnimation(shineOffset);
  }, [reduceMotion, shineOffset]);

  return <View style={styles.badge}>
    {!reduceMotion && <Animated.View pointerEvents="none" style={[styles.shine, shineAnimation]} />}
    <Text style={styles.label}>BETA</Text>
  </View>;
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-end',
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: '#971583',
    ...Platform.select({
      web: { backgroundImage: gradient },
      default: { experimental_backgroundImage: gradient },
    }),
  },
  shine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 32,
    ...Platform.select({
      web: { backgroundImage: shineGradient },
      default: { experimental_backgroundImage: shineGradient },
    }),
  },
  label: { color: '#fff', fontSize: 10, lineHeight: 13, fontWeight: '700', letterSpacing: 0.5 },
});
