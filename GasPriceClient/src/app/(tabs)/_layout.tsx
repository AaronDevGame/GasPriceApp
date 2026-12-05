import { Link, Tabs, usePathname } from 'expo-router';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View, type PressableProps } from 'react-native';

import { AppearanceToggle } from '@/components/appearance-toggle';
import { AppFooter } from '@/components/app-footer';
import { FuelAreaHeader } from '@/components/fuel-area-header';
import { GasUpBrand } from '@/components/gasup-brand';
import { AppIcon } from '@/components/app-icon';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { ThemedText } from '@/components/themed-text';
import { WebHeaderBackground, WebHeaderMutedText, WebHeaderShadow } from '@/constants/theme';
import { DesktopFuelAreaHost, DesktopFuelAreaProvider } from '@/fuel/desktop-fuel-area-slot';
import { FuelAreaProvider } from '@/fuel/fuel-area';
import { HeaderPricesProvider } from '@/fuel/header-prices';
import { useTheme } from '@/hooks/use-theme';

const destinations = [
  { name: 'index', href: '/', title: 'Fuel Prices', icon: 'fuel' },
  { name: 'news', href: '/news', title: 'News', icon: 'news' },
  { name: 'weekly-changes', href: '/weekly-changes', title: 'Weekly Changes', icon: 'changes' },
] as const;

function WebNavLink({ selected, compact, ...props }: Omit<PressableProps, 'style'> & { selected: boolean; compact: boolean }) {
  // Keep the style callback inside Pressable: Link's asChild slot merges styles as objects.
  return <Pressable {...props}
    style={({ hovered, pressed }) => [
      pill.item, compact && styles.mobileTab,
      selected ? pill.webItemSelected : (hovered || pressed) && pill.webItemActive,
    ]} />;
}

export default function TabLayout() {
  const pathname = usePathname();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const web = Platform.OS === 'web';
  const desktop = web && width >= 900;
  return <HeaderPricesProvider><FuelAreaProvider pathname={pathname}><DesktopFuelAreaProvider><View style={{ flex: 1, backgroundColor: theme.background }}>
    <Tabs screenOptions={{
    headerShown: false,
    tabBarPosition: desktop ? 'top' : 'bottom',
    tabBarActiveTintColor: '#76B4FF',
    tabBarInactiveTintColor: theme.textSecondary,
    tabBarStyle: { backgroundColor: theme.backgroundElement, borderTopColor: theme.backgroundSelected },
    tabBarLabelStyle: { fontSize: width < 380 ? 10 : 11, fontWeight: '600', marginBottom: 6 },
    tabBarItemStyle: { paddingTop: 8 },
  }} tabBar={web ? ({ state, navigation, insets }) => <View style={[styles.nav, desktop && styles.desktopNav]}>
    <View style={desktop ? styles.navInner : [styles.mobileNavInner, { paddingBottom: Math.max(4, insets.bottom) }]}>
      {desktop && <View style={styles.brand}><GasUpBrand /></View>}
      <View role="navigation" accessibilityLabel="Main navigation" style={[
        pill.frame, pill.webFrame, pill.items, !desktop && styles.mobileCapsule,
      ]}>{destinations.map(item => {
        const route = state.routes.find(r => r.name === item.name);
        const selected = state.routes[state.index].name === item.name;
        const color = selected ? pill.webLabelSelected.color : WebHeaderMutedText;
        return <Link key={item.name} href={item.href} asChild>
          <WebNavLink compact={!desktop} selected={selected} accessibilityRole="link" aria-current={selected ? 'page' : undefined} onPress={event => {
            if (!route) return;
            const emitted = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (emitted.defaultPrevented) event.preventDefault();
          }}>
            {!desktop && <AppIcon name={item.icon} color={color} />}
            <ThemedText type="smallBold" style={desktop ? [pill.webLabel, selected && pill.webLabelSelected] : [styles.mobileLabel, { color }]}>{item.title}</ThemedText>
          </WebNavLink>
        </Link>;
      })}</View>
      {desktop && <View style={styles.headerActions}>
        {state.routes[state.index].name === 'index' && <FuelAreaHeader desktop summary={<DesktopFuelAreaHost />} />}
        <AppearanceToggle />
      </View>}
      {!desktop && <AppFooter compact lightBackground />}
    </View>
  </View> : undefined}>
    <Tabs.Screen name="fuel-prices" options={{ href: null }} />
    {destinations.map(item => <Tabs.Screen key={item.name} name={item.name} options={{
      title: item.title, tabBarAccessibilityLabel: item.title,
      tabBarIcon: ({ color }) => <AppIcon name={item.icon} color={color} />,
    }} />)}
  </Tabs>
  </View></DesktopFuelAreaProvider></FuelAreaProvider></HeaderPricesProvider>;
}
const styles = StyleSheet.create({
  nav: { alignItems: 'center', backgroundColor: WebHeaderBackground },
  desktopNav: { zIndex: 1, boxShadow: WebHeaderShadow },
  navInner: {
    width: '100%', maxWidth: 1072, minHeight: 88, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 24, paddingVertical: 12,
  },
  brand: { position: 'absolute', left: 24 },
  headerActions: { position: 'absolute', right: 24, maxWidth: '29%', flexDirection: 'row', alignItems: 'center', gap: 8 },
  mobileNavInner: { width: '100%', alignItems: 'center', paddingHorizontal: 12, paddingTop: 6 },
  mobileCapsule: { width: '100%', maxWidth: 408, padding: 4 },
  mobileTab: { flex: 1, minHeight: 52, paddingHorizontal: 2, gap: 2 },
  mobileLabel: { fontSize: 11, lineHeight: 16, textAlign: 'center' },
});
