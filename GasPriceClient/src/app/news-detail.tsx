import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '@/auth/http';
import { AppearanceToggle } from '@/components/appearance-toggle';
import { RoadsideArt } from '@/components/roadside-art';
import { AppFooter } from '@/components/app-footer';
import { DashboardAction } from '@/components/dashboard-action';
import { dashboardStyles as dashboard } from '@/components/dashboard.styles';
import { FuelNewsCard } from '@/components/fuel-news-card';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { WebHeaderAccent } from '@/constants/theme';
import { getNewsItem, newsDate, newsIdPattern, type NewsItem } from '@/news/api';

// A static route plus query ID supports Expo's static web export.
export default function FuelNewsDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const validId = typeof id === 'string' && newsIdPattern.test(id) ? id : null;
  return <FuelNewsArticle key={validId ?? 'invalid'} validId={validId} />;
}

function FuelNewsArticle({ validId }: { validId: string | null }) {
  const web = Platform.OS === 'web';
  const text = web && dashboard.webText;
  const muted = web && dashboard.webMutedText;
  const link = [styles.link, web && dashboard.webLink];
  const [item, setItem] = useState<NewsItem | null>(null);
  const [loading, setLoading] = useState(!!validId);
  const [error, setError] = useState<string | null>(validId ? null : 'This news link is invalid.');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    if (!validId) return;
    void getNewsItem(validId).then(result => { if (active) setItem(result); }, failure => {
      if (active) setError(failure instanceof ApiError && failure.status === 404 ? 'This article could not be found.' : 'This article is temporarily unavailable.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [validId, retry]);
  return <ThemedView style={[dashboard.page, web && dashboard.webBackground]}><SafeAreaView style={dashboard.page}>
    <ScrollView contentContainerStyle={dashboard.scroll}>
    <View style={dashboard.hero}>
      <RoadsideArt scene="news" />
      <View style={[dashboard.content, styles.articleHeader]}>
        <Link href="/(tabs)/news" style={link}>← All news</Link>
        <AppearanceToggle />
      </View>
    </View>
    <View style={[dashboard.content, styles.content]}>
      {loading && <ActivityIndicator color={web ? WebHeaderAccent : undefined} accessibilityLabel="Loading article" />}
      {error && <><ThemedText accessibilityRole="alert" style={text}>{error}</ThemedText>{validId && <DashboardAction lightBackground={web} title="Retry" onPress={() => { setError(null); setLoading(true); setRetry(n => n + 1); }} />}</>}
      {item && <>
        <FuelNewsCard item={item} detail />
        {item.supersededById && <Link href={{ pathname: '/news-detail', params: { id: item.supersededById } }} style={link}>Read the confirmed announcement →</Link>}
        {item.revision > 1 && <ThemedText type="small" themeColor="textSecondary" style={muted}>Updated {newsDate(item.updatedAtUtc, true)} PHT · Revision {item.revision}</ThemedText>}
        {item.article.body.split(/\n\s*\n/).map((paragraph, index) => <ThemedText key={index} style={text}>{paragraph}</ThemedText>)}
        {item.article.status === 'forecast' && <ThemedText type="smallBold" style={text}>These are forecasts. Final amounts and company schedules may differ.</ThemedText>}
        <ThemedText type="smallBold" style={text}>Sources</ThemedText>
        {item.article.sources.map(source => <View key={source.url} style={styles.source}>
          <DashboardAction lightBackground={web} title={source.name} onPress={() => {
            if (source.url.startsWith('https://')) void Linking.openURL(source.url).catch(() => setError('The source link could not be opened.'));
          }} />
          <ThemedText type="small" themeColor="textSecondary" style={muted}>Published {newsDate(source.publishedAtUtc)}</ThemedText>
        </View>)}
      </>}
    </View>
      <AppFooter lightBackground={web} />
    </ScrollView>
  </SafeAreaView></ThemedView>;
}
const styles = StyleSheet.create({
  content: { maxWidth: 900, padding: 20 },
  articleHeader: { maxWidth: 900, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20 },
  link: { color: '#76B4FF', fontWeight: '600', paddingVertical: 8, alignSelf: 'flex-start' }, source: { gap: 4, alignItems: 'flex-start' },
});
