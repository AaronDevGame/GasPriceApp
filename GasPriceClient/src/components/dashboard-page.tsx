import type { ReactNode } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppFooter } from '@/components/app-footer';
import { dashboardStyles as dashboard } from '@/components/dashboard.styles';
import { MobileWebFuelAreaHeader } from '@/components/fuel-area-header';
import { MobileHeader } from '@/components/mobile-header';
import { RefreshableScrollView, type RefreshableScrollViewProps } from '@/components/refreshable-scroll-view';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { outsidePressEvent, useFuelArea } from '@/fuel/fuel-area';

type DashboardPageProps = Pick<RefreshableScrollViewProps, 'refreshing' | 'onRefresh' | 'refreshEnabled'> & {
  title: string;
  description: string;
  children: ReactNode;
};

export function DashboardPage({ title, description, children, ...refresh }: DashboardPageProps) {
  const { citySearchSource, closeCitySearch } = useFuelArea();
  const { width } = useWindowDimensions();
  const web = Platform.OS === 'web';
  const wide = width >= 900;
  const desktop = web && wide;

  return <ThemedView style={[dashboard.page, web && dashboard.webBackground]}
    {...(!web && citySearchSource === 'header' && { [outsidePressEvent]: closeCitySearch })}>
    <SafeAreaView style={dashboard.page}>
      {web && !desktop && <MobileWebFuelAreaHeader />}
      <RefreshableScrollView {...refresh} lightBackground={web} contentContainerStyle={dashboard.scroll}
        keyboardShouldPersistTaps="handled">
        {!web && <MobileHeader style={styles.nativeHeader} />}
        <View style={dashboard.hero}>
          <View style={[dashboard.heroContent, desktop && dashboard.desktopHeroContent]}>
            <View style={dashboard.heroCopy}>
              <ThemedText type="title" accessibilityRole="header" aria-level={1}
                style={[web && dashboard.heroTitle, desktop && dashboard.desktopHeroTitle]}>
                {title}
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={web && dashboard.heroDescription}>{description}</ThemedText>
            </View>
          </View>
        </View>
        <View style={[dashboard.content, wide ? dashboard.wideGutters : dashboard.gutters]}>{children}</View>
        {(!web || desktop) && <AppFooter lightBackground={web} />}
      </RefreshableScrollView>
    </SafeAreaView>
  </ThemedView>;
}

const styles = StyleSheet.create({
  nativeHeader: { marginHorizontal: 16, marginTop: 16 },
});
