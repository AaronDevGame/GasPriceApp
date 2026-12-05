import { Link } from 'expo-router';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { dashboardStyles as dashboard } from '@/components/dashboard.styles';
import { SkeletonBlock } from '@/components/loading-skeleton';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { changeLabel, newsDate, newsStatusLabel, type NewsItem } from '@/news/api';
import { useNewsClock } from '@/news/use-news-clock';

export function FuelNewsCardSkeleton() {
  const web = Platform.OS === 'web';
  const { width } = useWindowDimensions();

  return <ThemedView type="backgroundElement" style={[styles.card, web && dashboard.webPanel, web && width >= 900 && dashboard.desktopPanel]}>
    <View style={styles.metadata}>
      <SkeletonBlock width={76} height={14} />
      <SkeletonBlock width={112} height={14} />
    </View>
    <SkeletonBlock width="70%" height={24} />
    <SkeletonBlock width="96%" height={16} />
    <SkeletonBlock width="82%" height={16} />
    <SkeletonBlock width={120} height={16} />
  </ThemedView>;
}

export function FuelNewsCard({ item, compact = false, detail = false }: { item: NewsItem; compact?: boolean; detail?: boolean }) {
  const web = Platform.OS === 'web';
  const { width } = useWindowDimensions();
  const a = item.article;
  const muted = web && dashboard.webMutedText;
  const now = useNewsClock();
  const title = <ThemedText accessibilityRole="header" aria-level={detail ? 1 : 2}
    style={[dashboard.sectionTitle, web && dashboard.webText]}>{a.title}</ThemedText>;
  return <ThemedView type="backgroundElement" style={[styles.card, web && dashboard.webPanel, web && width >= 900 && dashboard.desktopPanel]}>
    <View style={styles.metadata}>
      <ThemedText type="smallBold" style={[styles.accent, web && dashboard.webLink]}>{newsStatusLabel(a.status)}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={muted}>Published {newsDate(item.publishedAtUtc)}</ThemedText>
    </View>
    <View style={web && dashboard.webSectionHeading}>{detail ? title : <Link href={{ pathname: '/news-detail', params: { id: item.id } }} accessibilityLabel={`Read ${a.title}`}>{title}</Link>}</View>
    {item.supersededById ? <ThemedText type="small" themeColor="textSecondary" style={muted}>Superseded by a confirmed announcement.</ThemedText>
      : (item.isExpired || Date.parse(a.expiresAtUtc) <= now) && <ThemedText type="small" themeColor="textSecondary" style={muted}>Past update · retained for reference.</ThemedText>}
    {a.category === 'adjustment' && <>
      <ThemedText type="smallBold" style={web && dashboard.webText}>{a.status === 'forecast' ? 'Expected adjustment' : 'Confirmed adjustment'} · PHP per liter</ThemedText>
      {(compact ? a.adjustments.slice(0, 3) : a.adjustments).map(change => <View key={`${change.fuel}-${change.oilCompany}`} style={styles.change}>
        <ThemedText type="smallBold" style={web && dashboard.webText}>{change.fuel.charAt(0).toUpperCase() + change.fuel.slice(1)}{change.oilCompany ? ` · ${change.oilCompany}` : ''}</ThemedText>
        <ThemedText type="small" style={web && dashboard.webText}>{changeLabel(change)}{a.status === 'forecast' && change.status === 'confirmed' ? ' · Confirmed' : ''}</ThemedText>
      </View>)}
      {compact && a.adjustments.length > 3 && <ThemedText type="small" themeColor="textSecondary" style={muted}>More company adjustments in the full update.</ThemedText>}
      {a.effectiveDatePhilippines && <ThemedText type="small" themeColor="textSecondary" style={muted}>Effective {a.effectiveAtUtc ? `${newsDate(a.effectiveAtUtc, true)} PHT` : `${newsDate(a.effectiveDatePhilippines)} · Time not announced`}</ThemedText>}
    </>}
    <ThemedText style={web && dashboard.webText}>{a.summary}</ThemedText>
    {!detail && <Link href={{ pathname: '/news-detail', params: { id: item.id } }} style={[styles.link, web && dashboard.webLink]}>Read full update →</Link>}
  </ThemedView>;
}
const styles = StyleSheet.create({
  card: { padding: 20, borderRadius: 14, gap: 12 },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  accent: { color: '#76B4FF' },
  change: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  link: { color: '#76B4FF', fontWeight: '600', paddingVertical: 6 },
});
