import { Link, Tabs } from 'expo-router';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View, type PressableProps } from 'react-native';

import { GasUpBrand } from '@/components/gasup-brand';
import { AppIcon } from '@/components/app-icon';
import { AppFooter } from '@/components/app-footer';
import { navigationPillStyles as pill } from '@/components/navigation-pill.styles';
import { ThemedText } from '@/components/themed-text';
import { WebHeaderBackground } from '@/constants/theme';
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
    style={({ hovered, pressed }) => [pill.item, styles.tab, (selected || hovered || pressed) && styles.tabActive]} />;
}

export default function TabLayout() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const desktop = Platform.OS === 'web' && width >= 900;
  const activeTint = '#76B4FF';
  return <HeaderPricesProvider><View style={{ flex: 1, backgroundColor: theme.background }}>
    {desktop && <View style={styles.header}>
      <View style={styles.headerInner}><View><GasUpBrand /></View></View>
    </View>}
    <Tabs screenOptions={{
    headerShown: false,
    tabBarActiveTintColor: activeTint,
    tabBarInactiveTintColor: theme.textSecondary,
    tabBarStyle: { backgroundColor: theme.backgroundElement, borderTopColor: theme.backgroundSelected, height: Platform.OS === 'web' ? 76 : undefined },
    tabBarLabelStyle: { fontSize: width < 380 ? 10 : 11, fontWeight: '600', marginBottom: 6 },
    tabBarItemStyle: { paddingTop: 8 },
  }} tabBar={desktop ? ({ state, navigation }) => {
    const current = state.routes[state.index].name;
    const lightBackground = current === 'index';
    return <View style={[styles.dock, { backgroundColor: lightBackground ? WebHeaderBackground : theme.background }]}>
      <View role="navigation" accessibilityLabel="Main navigation" style={[
        pill.frame, pill.items, styles.capsule,
        { backgroundColor: theme.backgroundElement, borderColor: theme.backgroundSelected },
      ]}>{destinations.map(item => {
        const route = state.routes.find(r => r.name === item.name);
        const selected = current === item.name;
        const color = selected ? activeTint : theme.textSecondary;
        return <Link key={item.name} href={item.href} asChild>
          <DesktopNavLink selected={selected} accessibilityRole="link" aria-current={selected ? 'page' : undefined} onPress={event => {
            if (!route) return;
            const emitted = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (emitted.defaultPrevented) event.preventDefault();
          }}>
            <AppIcon name={item.icon} color={color} />
            <ThemedText type="smallBold" style={[styles.tabLabel, { color }]}>{item.title}</ThemedText>
          </DesktopNavLink>
        </Link>;
      })}</View>
      <AppFooter compact lightBackground={lightBackground} />
    </View>;
  } : undefined}>
    <Tabs.Screen name="fuel-prices" options={{ href: null }} />
    {destinations.map(item => <Tabs.Screen key={item.name} name={item.name} options={{
      title: item.title, tabBarAccessibilityLabel: item.title,
      tabBarIcon: ({ color }) => <AppIcon name={item.icon} color={color} />,
    }} />)}
  </Tabs>
  </View></HeaderPricesProvider>;
}
const styles = StyleSheet.create({
  header: { alignItems: 'center', backgroundColor: WebHeaderBackground },
  headerInner: {
    width: '100%', maxWidth: 1072, minHeight: 88, alignItems: 'flex-start', justifyContent: 'center',
    paddingHorizontal: 24, paddingVertical: 12,
  },
  dock: { alignItems: 'center', paddingTop: 8, gap: 4 },
  capsule: { width: 408, padding: 4, boxShadow: '0px 3px 10px rgba(16, 20, 25, 0.22)' },
  tab: { flex: 1, minHeight: 52, paddingHorizontal: 8, gap: 2 },
  tabActive: { backgroundColor: 'rgba(255, 255, 255, 0.06)' },
  tabLabel: { fontSize: 12, lineHeight: 16, textAlign: 'center' },
});
