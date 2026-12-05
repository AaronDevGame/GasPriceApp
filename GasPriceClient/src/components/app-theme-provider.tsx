import { DarkTheme, ThemeProvider } from 'expo-router';
import type { PropsWithChildren } from 'react';

export function AppThemeProvider({ children }: PropsWithChildren) {
  return <ThemeProvider value={DarkTheme}>{children}</ThemeProvider>;
}
