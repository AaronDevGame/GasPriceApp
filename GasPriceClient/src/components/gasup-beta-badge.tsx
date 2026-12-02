import { useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';

const gradient = 'linear-gradient(105deg, #AD1846, #981475 52%, #5F10CD)';
const shineGradient = 'linear-gradient(112deg, transparent 15%, rgba(255, 255, 255, 0.22) 49%, rgba(255, 255, 255, 0.10) 62%, transparent 85%)';
const shineWidth = 28;

export function GasUpBetaBadge() {
  const reduceMotion = useReducedMotion();
  const badgeWidth = useSharedValue(0);
  const shineProgress = useSharedValue(0);
  const shineStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -shineWidth + shineProgress.get() * (badgeWidth.get() + shineWidth) }],
  }));

  useEffect(() => {
    if (reduceMotion) return;
    shineProgress.set(withRepeat(withSequence(
      withDelay(3500, withTiming(1, { duration: 780, easing: Easing.inOut(Easing.sin) })),
      withTiming(0, { duration: 0 }),
    ), -1));
    return () => cancelAnimation(shineProgress);
  }, [reduceMotion, shineProgress]);

  return <View style={styles.badge} onLayout={({ nativeEvent }) => badgeWidth.set(nativeEvent.layout.width)}>
    {!reduceMotion && <Animated.View pointerEvents="none" style={[styles.shine, shineStyle]} />}
    <Text style={styles.label}>BETA</Text>
  </View>;
}

const styles = StyleSheet.create({
  badge: {
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: '#981475',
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
    width: shineWidth,
    ...Platform.select({
      web: { backgroundImage: shineGradient },
      default: { experimental_backgroundImage: shineGradient },
    }),
  },
  label: { color: '#fff', fontSize: 10, lineHeight: 13, fontWeight: '700', letterSpacing: 0.5 },
});
