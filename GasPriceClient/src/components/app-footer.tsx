import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { WebBorder, WebHeaderMutedText } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function AppFooter({ lightBackground = false, compact = false }: { lightBackground?: boolean; compact?: boolean }) {
  const theme = useTheme();

  return (
    <View style={[styles.footer, { borderTopColor: lightBackground ? WebBorder : theme.backgroundSelected }, compact && styles.compactFooter]}>
      <ThemedText type="small" themeColor="textSecondary" style={[styles.notice, lightBackground && styles.lightNotice, compact && styles.compactNotice]}>
        © {new Date().getFullYear()} GasUp. All rights reserved.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    alignSelf: 'stretch',
    marginTop: 'auto',
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  compactFooter: { marginTop: 3, borderTopWidth: 0, paddingVertical: 0 },
  notice: { fontSize: 12, textAlign: 'center' },
  compactNotice: { fontSize: 10, lineHeight: 14 },
  lightNotice: { color: WebHeaderMutedText },
});
