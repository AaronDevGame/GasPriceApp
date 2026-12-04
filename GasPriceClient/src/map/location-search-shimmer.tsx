import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
  type SharedValue,
} from 'react-native-reanimated';

const dotColors = ['#498BEA', '#549DF1', '#5BAFF2', '#5BC1EA', '#57CFDE', '#51DACD'];
const rowCount = 17;
const centerRow = (rowCount - 1) / 2;
const highlightRadius = 0.2;

function DotColumn({ index, columnCount, sweep, animating }: {
  index: number;
  columnCount: number;
  sweep: SharedValue<number>;
  animating: boolean;
}) {
  const position = index / (columnCount - 1);
  const highlight = useAnimatedStyle(() => {
    const distance = Math.abs(sweep.get() - position) / highlightRadius;
    const brightness = Math.max(0, 1 - distance);
    return { opacity: 0.16 + 0.42 * brightness * brightness };
  });
  const color = dotColors[Math.floor(index * dotColors.length / columnCount)];
  const distanceFromCenter = (index - (columnCount - 1) / 2) / 5;

  return <Animated.View style={[styles.column, animating ? highlight : styles.still]}>
    {Array.from({ length: rowCount }, (_, row) => {
      const distanceFromLabel = Math.hypot(distanceFromCenter, (row - centerRow) / 2);
      const opacity = Math.min(1, 0.12 + distanceFromLabel);
      return <View key={row} style={[styles.dot, { backgroundColor: color, opacity }]} />;
    })}
  </Animated.View>;
}

export function LocationSearchShimmer({ active, viewportWidth }: { active: boolean; viewportWidth: number }) {
  const reducedMotion = useReducedMotion();
  const sweep = useSharedValue(-highlightRadius);
  const animating = active && !reducedMotion;
  const columnCount = Math.min(41, Math.max(9, Math.round(viewportWidth / 30)));

  useEffect(() => {
    if (!animating) return;
    sweep.set(-highlightRadius);
    sweep.set(withRepeat(withTiming(1 + highlightRadius, {
      duration: 4600,
      easing: Easing.linear,
    }), -1));
    return () => cancelAnimation(sweep);
  }, [animating, sweep]);

  return <View aria-hidden style={styles.field}>
    {Array.from({ length: columnCount }, (_, index) => <DotColumn
      key={index} index={index} columnCount={columnCount} sweep={sweep} animating={animating} />)}
  </View>;
}

const styles = StyleSheet.create({
  field: { ...StyleSheet.absoluteFill, pointerEvents: 'none', flexDirection: 'row', justifyContent: 'space-around' },
  column: { justifyContent: 'space-around' },
  dot: { width: 3, height: 3, borderRadius: 1.5 },
  still: { opacity: 0.25 },
});
