import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { dispenserColors } from '@/fuel/fuel-price-colors';
import { newsDate, newsStatusLabel, type NewsItem } from '@/news/api';

export function FuelNewsHeadline({ items, inPriceBar = false }: { items: NewsItem[]; inPriceBar?: boolean }) {
  const { fontScale } = useWindowDimensions();
  const labelWidth = 24 + Math.ceil(86 * Math.max(1, fontScale));
  const [index, setIndex] = useState(0);
  const [reading, setReading] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [slide] = useState(() => new Animated.Value(0));
  const [scrollProgress] = useState(() => new Animated.Value(0));
  const [viewportWidth, setViewportWidth] = useState(0);
  const [measuredHeadline, setMeasuredHeadline] = useState({ text: '', width: 0 });
  const count = items.length;
  const item = items[index % count];
  const status = item?.article.status;
  const title = item?.article.title ?? '';
  const statusPrefix = status === 'forecast' ? /^\s*forecast\s*:\s*/i : /^\s*confirmed\s*:\s*/i;
  const headline = status === 'general' ? title : title.replace(statusPrefix, '') || title;
  const scrollHeadline = !inPriceBar && !reduceMotion;
  const overflow = scrollHeadline && viewportWidth > 0 && measuredHeadline.text === headline
    ? Math.max(0, measuredHeadline.width - viewportWidth)
    : 0;
  const scrollDuration = Math.ceil(overflow / 35 * 1000);
  const startPause = 1000;
  const endPause = 1200;
  const loopDuration = startPause + scrollDuration + endPause;

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduceMotion(value); });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { active = false; subscription?.remove(); };
  }, []);

  useEffect(() => {
    if (count < 2 || reading || focused || reduceMotion) return;
    const timer = setTimeout(() => setIndex(current => (current + 1) % count), Math.max(7500, loopDuration - 100));
    return () => clearTimeout(timer);
  }, [count, reading, focused, reduceMotion, item?.id, loopDuration]);

  useEffect(() => {
    scrollProgress.setValue(0);
    if (overflow <= 0) return;
    const animation = Animated.loop(Animated.timing(scrollProgress, {
      toValue: 1,
      duration: loopDuration,
      easing: Easing.linear,
      isInteraction: false,
      useNativeDriver: Platform.OS !== 'web',
    }));
    animation.start();
    return () => animation.stop();
  }, [headline, loopDuration, overflow, scrollProgress]);

  useEffect(() => {
    if (!inPriceBar || reduceMotion || count < 2) { slide.setValue(0); return; }
    slide.setValue(-20);
    const animation = Animated.timing(slide, { toValue: 0, duration: 280, useNativeDriver: Platform.OS !== 'web' });
    animation.start();
    return () => animation.stop();
  }, [item?.id, inPriceBar, reduceMotion, count, slide]);

  if (!item) return null;
  const compactForecast = !inPriceBar && status === 'forecast';
  const publicationDate = newsDate(item.publishedAtUtc);
  const scrollOffset = overflow > 0 ? scrollProgress.interpolate({
    inputRange: [0, startPause / loopDuration, (startPause + scrollDuration) / loopDuration, 1],
    outputRange: [0, 0, -overflow, -overflow],
  }) : 0;
  return <View style={[styles.strip, inPriceBar && styles.priceCard]}>
    <View style={[styles.label, inPriceBar ? styles.priceLabel : compactForecast ? styles.compactLabel : [styles.regularLabel, { width: labelWidth }]]}>
      <ThemedText type="smallBold" style={[styles.labelText, inPriceBar && styles.lcdInk]}>{newsStatusLabel(item.article.status)}</ThemedText>
    </View>
    <Link href={{ pathname: '/news-detail', params: { id: item.id } }} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={`${headline}. Published ${publicationDate}`} style={styles.link}
        onHoverIn={() => setReading(true)} onHoverOut={() => setReading(false)}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
        <Animated.View style={[inPriceBar ? styles.priceHeadlineRow : styles.headlineRow, { transform: [{ translateX: slide }] }]}>
          {scrollHeadline ? (
            <View style={styles.headlineViewport} onLayout={event => setViewportWidth(event.nativeEvent.layout.width)}>
              <ScrollView
                key={headline}
                horizontal
                scrollEnabled={false}
                showsHorizontalScrollIndicator={false}
                style={styles.headlineScroll}
                onContentSizeChange={width => setMeasuredHeadline({ text: headline, width })}
              >
                <Animated.View style={{ transform: [{ translateX: scrollOffset }] }}>
                  <ThemedText numberOfLines={1} type="smallBold" style={styles.headline}>{headline}</ThemedText>
                </Animated.View>
              </ScrollView>
            </View>
          ) : (
            <ThemedText numberOfLines={inPriceBar ? 2 : 1} type="smallBold" style={[styles.headline, inPriceBar && styles.priceHeadline]}>{headline}</ThemedText>
          )}
          <ThemedText numberOfLines={1} type="small" style={[styles.date, inPriceBar ? styles.priceDate : styles.mobileDate]}>{publicationDate}</ThemedText>
        </Animated.View>
      </Pressable>
    </Link>
    {count > 1 && <View style={styles.controls}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous headline" onPress={() => setIndex(current => (current + count - 1) % count)}
        style={styles.control}><ThemedText style={[styles.arrow, inPriceBar && styles.lcdInk]}>‹</ThemedText></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Next headline" onPress={() => setIndex(current => (current + 1) % count)}
        style={styles.control}><ThemedText style={[styles.arrow, inPriceBar && styles.lcdInk]}>›</ThemedText></Pressable>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  headlineRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  priceHeadlineRow: { alignItems: 'flex-start' },
  headlineViewport: { flex: 1, minWidth: 0, overflow: 'hidden' },
  headlineScroll: { flexGrow: 0 },
  headline: { color: '#F2F6FC', flexShrink: 1, minWidth: 0 },
  lcdInk: { color: '#293529', fontFamily: 'monospace' },
  priceHeadline: { color: '#202D22', fontFamily: 'monospace', lineHeight: 17, alignSelf: 'stretch' },
  date: { color: '#8B8B8B', fontSize: 11 },
  priceDate: { fontFamily: 'monospace', color: '#394737', lineHeight: 14 },
  mobileDate: { maxWidth: '40%' },
  strip: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'stretch', minHeight: 44, paddingRight: 10, backgroundColor: '#182332' },
  priceCard: { minHeight: 56, paddingRight: 0, borderWidth: 5, borderRadius: 5, borderColor: dispenserColors.cabinet, backgroundColor: '#C5D1B5',
    boxShadow: 'inset 0 2px 4px #758269' },
  label: { backgroundColor: '#203650', justifyContent: 'center' },
  priceLabel: { backgroundColor: 'transparent', paddingHorizontal: 12, borderRightWidth: 1, borderRightColor: dispenserColors.trim },
  compactLabel: { alignItems: 'center', paddingHorizontal: 10 },
  regularLabel: { paddingLeft: 10, paddingRight: 14 },
  labelText: { color: '#9BC7FF', fontSize: 11, letterSpacing: 1 },
  link: { flex: 1, minWidth: 0, justifyContent: 'center', marginHorizontal: 10, overflow: 'hidden', paddingVertical: 2 },
  controls: { flexDirection: 'row' },
  control: { width: 36, justifyContent: 'center', alignItems: 'center' },
  arrow: { fontSize: 24, color: '#9BC7FF' },
});
