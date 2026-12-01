import { Link, Tabs } from 'expo-router';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View, type PressableProps } from 'react-native';

import { GasUpBrand } from '@/components/gasup-brand';
import { AppIcon } from '@/components/app-icon';
import { ThemedText } from '@/components/themed-text';
import { WebHeaderBackground, WebHeaderMutedText, WebHeaderText } from '@/constants/theme';
import { HeaderPricesProvider } from '@/fuel/header-prices';
import { useTheme } from '@/hooks/use-theme';

const destinations = [
  { name: 'index', href: '/', title: 'Fuel Prices', icon: 'fuel' },
  { name: 'news', href: '/news', title: 'News', icon: 'news' },
  { name: 'weekly-changes', href: '/weekly-changes', title: 'Weekly Changes', icon: 'changes' },
] as const;

function DesktopNavLink({ selected, ...props }: Omit<PressableProps, 'style'> & { selected: boolean }) {
  // Keep the style callback inside Pressable: Link's asChild slot merges styles as objects.
  return <Pressable {...props}
    style={({ hovered, pressed }) => [styles.navLink, (selected || hovered || pressed) && styles.navLinkActive]} />;
}

export default function TabLayout() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const desktop = Platform.OS === 'web' && width >= 900;
  return <HeaderPricesProvider><View style={{ flex: 1, backgroundColor: theme.background }}>
    <Tabs screenOptions={{
    headerShown: false,
    tabBarPosition: desktop ? 'top' : 'bottom',
    tabBarActiveTintColor: '#76B4FF',
    tabBarInactiveTintColor: theme.textSecondary,
    tabBarStyle: { backgroundColor: theme.backgroundElement, borderTopColor: theme.backgroundSelected, height: Platform.OS === 'web' ? 76 : undefined },
    tabBarLabelStyle: { fontSize: width < 380 ? 10 : 11, fontWeight: '600', marginBottom: 6 },
    tabBarItemStyle: { paddingTop: 8 },
  }} tabBar={desktop ? ({ state, navigation }) => <View style={styles.nav}>
    <View style={styles.navInner}>
      <View style={styles.brand}><GasUpBrand /></View>
      <View style={styles.links}>{destinations.map(item => {
        const route = state.routes.find(r => r.name === item.name);
        const selected = state.routes[state.index].name === item.name;
        return <Link key={item.name} href={item.href} asChild>
          <DesktopNavLink selected={selected} accessibilityRole="link" accessibilityState={{ selected }} onPress={event => {
            if (!route) return;
            const emitted = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (emitted.defaultPrevented) event.preventDefault();
          }}>
            <ThemedText type="smallBold" style={[styles.navLabel, selected && styles.activeText]}>{item.title}</ThemedText>
          </DesktopNavLink>
        </Link>;
      })}</View>
    </View>
  </View> : undefined}>
    <Tabs.Screen name="fuel-prices" options={{ href: null }} />
    {destinations.map(item => <Tabs.Screen key={item.name} name={item.name} options={{
      title: item.title, tabBarAccessibilityLabel: item.title,
      tabBarIcon: ({ color }) => <AppIcon name={item.icon} color={color} />,
    }} />)}
  </Tabs>
  </View></HeaderPricesProvider>;
}
const styles = StyleSheet.create({
  nav: { alignItems: 'center', backgroundColor: WebHeaderBackground },
  navInner: {
    width: '100%', maxWidth: 1072, minHeight: 88, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 24, paddingVertical: 12,
  },
  brand: { position: 'absolute', left: 24 },
  links: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 14, backgroundColor: '#DFE6EE' },
  navLink: { justifyContent: 'center', minHeight: 40, paddingHorizontal: 12, borderRadius: 10 },
  navLabel: { fontSize: 13, lineHeight: 18, color: WebHeaderMutedText },
  navLinkActive: { backgroundColor: '#F7F9FC' }, activeText: { color: WebHeaderText },
});
