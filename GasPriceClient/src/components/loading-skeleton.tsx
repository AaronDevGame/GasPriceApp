import { type ReactNode, useEffect } from 'react';
import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';

import { WebBorder } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function LoadingSkeleton({ label, children }: { label: string; children: ReactNode }) {
  const opacity = useSharedValue(1);
  const reduceMotion = useReducedMotion();
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  useEffect(() => {
    if (reduceMotion) return;
    opacity.set(withRepeat(withTiming(0.55, { duration: 780, easing: Easing.inOut(Easing.ease) }), -1, true));
    return () => cancelAnimation(opacity);
  }, [opacity, reduceMotion]);

  return <View accessible accessibilityRole="progressbar" accessibilityLabel={label}>
    <Animated.View aria-hidden importantForAccessibility="no-hide-descendants"
      style={[styles.content, !reduceMotion && pulse]}>
      {children}
    </Animated.View>
  </View>;
}

export function SkeletonBlock({ width, height, radius = 6 }: {
  width: ViewStyle['width']; height: number; radius?: number;
}) {
  const theme = useTheme();
  return <View style={{ width, height, borderRadius: radius,
    backgroundColor: Platform.OS === 'web' ? WebBorder : theme.backgroundSelected }} />;
}

const styles = StyleSheet.create({
  content: { gap: 14 },
});
