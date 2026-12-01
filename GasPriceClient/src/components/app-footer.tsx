import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { WebHeaderMutedText } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function AppFooter({ lightBackground = false }: { lightBackground?: boolean }) {
  const theme = useTheme();

  return (
    <View style={[styles.footer, { borderTopColor: lightBackground ? '#CBD5E1' : theme.backgroundSelected }]}>
      <ThemedText type="small" themeColor="textSecondary" style={[styles.notice, lightBackground && styles.lightNotice]}>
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
  notice: { fontSize: 12, textAlign: 'center' },
  lightNotice: { color: WebHeaderMutedText },
});
