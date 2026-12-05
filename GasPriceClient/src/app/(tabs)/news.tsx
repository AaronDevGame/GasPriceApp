import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { DashboardAction } from '@/components/dashboard-action';
import { DashboardPage } from '@/components/dashboard-page';
import { dashboardStyles as dashboard } from '@/components/dashboard.styles';
import { LoadingSkeleton } from '@/components/loading-skeleton';
import { ThemedText } from '@/components/themed-text';
import { subscribeToForeground } from '@/auth/foreground';
import { FuelNewsCard, FuelNewsCardSkeleton } from '@/components/fuel-news-card';
import { NewsAlerts } from '@/components/news-alerts';
import { getNewsPage, type NewsItem } from '@/news/api';

export default function NewsScreen() {
  const web = Platform.OS === 'web';
  const [items, setItems] = useState<NewsItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [failedCursor, setFailedCursor] = useState<string | undefined>();
  const generation = useRef(0);
  const busy = useRef(false);
  const load = useCallback(async (next?: string, refresh = false) => {
    if (next && busy.current) return;
    const current = ++generation.current;
    busy.current = true; setLoading(true); setRefreshing(refresh);
    try {
      const result = await getNewsPage(next);
      if (generation.current !== current) return;
      setItems(previous => next ? [...previous, ...result.items.filter(item => !previous.some(p => p.id === item.id))] : result.items);
      setCursor(result.nextCursor); setError(false); setFailedCursor(undefined);
    } catch { if (generation.current === current) { setError(true); setFailedCursor(next); } }
    finally { if (generation.current === current) { busy.current = false; setLoading(false); setRefreshing(false); } }
  }, []);
  useEffect(() => {
    const requests = generation;
    const current = ++requests.current;
    void getNewsPage().then(result => {
      if (requests.current === current) { setItems(result.items); setCursor(result.nextCursor); setError(false); setFailedCursor(undefined); }
    }, () => { if (requests.current === current) setError(true); })
      .finally(() => { if (requests.current === current) setLoading(false); });
    const unsubscribe = subscribeToForeground(() => void load(undefined, true));
    return () => { requests.current++; unsubscribe(); };
  }, [load]);
  return <DashboardPage scene="news" title="News" description="Fuel announcements, forecasts, and the context behind price changes."
    refreshing={refreshing} onRefresh={() => load(undefined, true)} refreshEnabled={!loading}>
    <NewsAlerts />
    {error && <View style={styles.message}>
      <ThemedText accessibilityRole="alert" style={web && dashboard.webText}>News is temporarily unavailable. Any loaded articles are retained.</ThemedText>
      <DashboardAction title="Retry" lightBackground={web} disabled={loading} onPress={() => void load(failedCursor)} />
    </View>}
    {!loading && !error && items.length === 0 && <ThemedText themeColor="textSecondary" style={web && dashboard.webMutedText}>
      No fuel news has been published yet.
    </ThemedText>}
    {items.map(item => <FuelNewsCard key={item.id} item={item} />)}
    {loading && !refreshing && <LoadingSkeleton label="Loading fuel news">
      <FuelNewsCardSkeleton />
      {items.length === 0 && <FuelNewsCardSkeleton />}
    </LoadingSkeleton>}
    {cursor && <View style={styles.message}>
      <DashboardAction title="Load older news" lightBackground={web} onPress={() => void load(cursor)} disabled={loading} />
    </View>}
  </DashboardPage>;
}

const styles = StyleSheet.create({
  message: { gap: 8, alignItems: 'flex-start' },
});
