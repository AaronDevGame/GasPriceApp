import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
  type SharedValue,
} from 'react-native-reanimated';

const columnHeights = [3, 5, 5, 7, 7, 9, 9, 9, 9, 9, 9, 9, 9, 9, 7, 7, 5, 5, 3];
const dotColors = ['#498BEA', '#549DF1', '#5BAFF2', '#5BC1EA', '#57CFDE', '#51DACD'];
const highlightRadius = 6;

function DotColumn({ index, height, sweep, animating }: {
  index: number;
  height: number;
  sweep: SharedValue<number>;
  animating: boolean;
}) {
  const highlight = useAnimatedStyle(() => {
    const distance = Math.abs(sweep.get() - index) / highlightRadius;
    const brightness = Math.max(0, 1 - distance);
    return { opacity: 0.24 + 0.66 * brightness * brightness };
  });
  const color = dotColors[Math.floor(index * dotColors.length / columnHeights.length)];
  const middle = (height - 1) / 2;

  return <Animated.View style={[styles.column, animating ? highlight : styles.still]}>
    {Array.from({ length: height }, (_, row) => <View key={row}
      style={[styles.dot, { backgroundColor: color, opacity: 1 - 0.55 * Math.abs(row - middle) / middle }]} />)}
  </Animated.View>;
}

export function LocationSearchShimmer({ active }: { active: boolean }) {
  const reducedMotion = useReducedMotion();
  const sweep = useSharedValue(-highlightRadius);
  const animating = active && !reducedMotion;

  useEffect(() => {
    if (!animating) return;
    sweep.set(-highlightRadius);
    sweep.set(withRepeat(withTiming(columnHeights.length - 1 + highlightRadius, {
      duration: 2400,
      easing: Easing.linear,
    }), -1));
    return () => cancelAnimation(sweep);
  }, [animating, sweep]);

  return <View aria-hidden pointerEvents="none" style={styles.field}>
    {columnHeights.map((height, index) => <DotColumn
      key={index} index={index} height={height} sweep={sweep} animating={animating} />)}
  </View>;
}

const styles = StyleSheet.create({
  field: { width: '72%', maxWidth: 320, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  column: { gap: 9 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  still: { opacity: 0.48 },
});
