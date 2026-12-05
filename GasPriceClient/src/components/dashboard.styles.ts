import { StyleSheet } from 'react-native';

import { Fonts, FuelAccent, WebBorder, WebSurface, WebHeaderAccent, WebHeaderBackground, WebHeaderMutedText, WebHeaderShadow, WebHeaderText } from '@/constants/theme';

export const dashboardStyles = StyleSheet.create({
  page: { flex: 1 },
  scroll: { flexGrow: 1 },
  webBackground: { backgroundColor: WebHeaderBackground },
  webText: { color: WebHeaderText },
  webMutedText: { color: WebHeaderMutedText },
  webLink: { color: WebHeaderAccent },
  hero: { alignItems: 'center', position: 'relative', overflow: 'hidden' },
  mobileBrandArea: { gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4,
    backgroundColor: WebHeaderBackground, boxShadow: WebHeaderShadow, zIndex: 1 },
  mobileBrandBar: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  heroContent: { width: '100%', maxWidth: 1072, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 20, gap: 20 },
  desktopHeroContent: { paddingHorizontal: 24, paddingTop: 48, paddingBottom: 28, gap: 24 },
  heroCopy: { width: '100%', maxWidth: 650, gap: 12 },
  heroTitle: { color: WebHeaderText, fontFamily: Fonts.sans, fontSize: 37, lineHeight: 40, fontWeight: '800', letterSpacing: -1.4 },
  desktopHeroTitle: { fontSize: 56, lineHeight: 56, letterSpacing: -2.5 },
  heroDescription: { color: WebHeaderMutedText, fontFamily: Fonts.sans },
  content: { alignSelf: 'center', width: '100%', maxWidth: 1200, gap: 14, paddingTop: 7, paddingBottom: 20 },
  gutters: { paddingHorizontal: 12 },
  wideGutters: { paddingHorizontal: 24 },
  webPanel: { backgroundColor: WebSurface, borderColor: WebBorder, borderWidth: 1, borderRadius: 16, padding: 14 },
  desktopPanel: { padding: 24 },
  webSectionHeading: { borderLeftWidth: 3, borderLeftColor: FuelAccent, paddingLeft: 10 },
  sectionTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  sectionLabel: { alignSelf: 'flex-start', borderLeftWidth: 3, borderLeftColor: FuelAccent,
    paddingLeft: 8, fontSize: 15, lineHeight: 20, fontWeight: '700' },
});

export const webChangeStyles = StyleSheet.create({
  advicePositive: { color: 'var(--gasup-positive)' },
  priceIncrease: { color: 'var(--gasup-increase)' },
  textSecondary: { color: WebHeaderMutedText },
});
