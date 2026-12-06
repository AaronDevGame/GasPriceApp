import { StyleSheet } from 'react-native';

import { FuelAccent, WebBorder, WebHeaderText, WebHover, WebSurface } from '@/constants/theme';

export const navigationPillStyles = StyleSheet.create({
  frame: { borderRadius: 999, borderWidth: 1 },
  webFrame: {
    backgroundColor: WebSurface,
    borderColor: WebBorder,
    boxShadow: '0px 3px 10px rgba(27, 52, 90, 0.10)',
  },
  items: { flexDirection: 'row', gap: 3, padding: 2 },
  item: {
    alignItems: 'center', justifyContent: 'center', borderRadius: 999,
    minHeight: 44, paddingHorizontal: 13, paddingVertical: 6,
  },
  webItemActive: { backgroundColor: WebHover },
  webItemSelected: { backgroundColor: FuelAccent },
  webLabel: { color: WebHeaderText },
  webLabelSelected: { color: '#132944' },
});
