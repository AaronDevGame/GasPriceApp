import { StyleSheet } from 'react-native';

import { WebHeaderAccent, WebHeaderText } from '@/constants/theme';

export const navigationPillStyles = StyleSheet.create({
  frame: { borderRadius: 999, borderWidth: 1 },
  webFrame: {
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
    borderColor: 'rgba(27, 52, 90, 0.16)',
    boxShadow: '0px 3px 10px rgba(27, 52, 90, 0.10)',
  },
  items: { flexDirection: 'row', gap: 3, padding: 2 },
  item: {
    alignItems: 'center', justifyContent: 'center', borderRadius: 999,
    minHeight: 44, paddingHorizontal: 13, paddingVertical: 6,
  },
  webItemActive: { backgroundColor: 'rgba(27, 52, 90, 0.08)' },
  webLabel: { color: WebHeaderText },
  indicator: { position: 'absolute', bottom: 4, left: 12, right: 12, height: 2, borderRadius: 1 },
  webIndicator: { backgroundColor: WebHeaderAccent },
});
