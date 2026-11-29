import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { LOCATION_PULSE_DURATION_MS } from './location-pulse-timing';

export function LocationPulse({ active, color = '#1a73e8', showStill = false }: {
  active: boolean;
  color?: string;
  showStill?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const animating = active && !reduceMotion;
  const animatedStyle = useAnimatedStyle(() => {
    const value = progress.get();
    return { opacity: 0.45 * (1 - value), transform: [{ scale: 1 + 1.1 * value }] };
  });

  useEffect(() => {
    if (!animating) return;
    progress.set(0);
    progress.set(withRepeat(withTiming(1, {
      duration: LOCATION_PULSE_DURATION_MS,
      easing: Easing.bezier(0.25, 0.46, 0.45, 0.94),
    }), -1));
    return () => cancelAnimation(progress);
  }, [animating, progress]);

  const style = [styles.ring, { borderColor: color }];
  return animating
    ? <Animated.View pointerEvents="none" style={[style, animatedStyle]} />
    : showStill ? <View pointerEvents="none" style={[style, styles.still]} /> : null;
}

const styles = StyleSheet.create({
  ring: { position: 'absolute', width: 20, height: 20, left: '50%', top: '50%',
    marginLeft: -10, marginTop: -10, borderRadius: 10, borderWidth: 2 },
  still: { opacity: 0.25 },
});
