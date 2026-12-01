import type { Ref } from 'react';
import { RefreshControl, ScrollView, type ScrollViewProps } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

export type RefreshableScrollViewProps = Omit<ScrollViewProps, 'refreshControl'> & {
  refreshing: boolean;
  onRefresh(): Promise<unknown> | void;
  refreshEnabled?: boolean;
  lightBackground?: boolean;
  ref?: Ref<ScrollView>;
};

export function RefreshableScrollView({ refreshing, onRefresh, refreshEnabled = true, lightBackground: _lightBackground, ...props }: RefreshableScrollViewProps) {
  const theme = useTheme();
  return <ScrollView {...props} refreshControl={<RefreshControl refreshing={refreshing}
    onRefresh={() => void onRefresh()} enabled={refreshEnabled}
    tintColor={theme.text} colors={[theme.text]} progressBackgroundColor={theme.backgroundElement} />} />;
}
