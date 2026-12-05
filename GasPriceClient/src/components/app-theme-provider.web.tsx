import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { useEffect, type PropsWithChildren } from 'react';
import { useWebAppearance } from '@/hooks/use-web-appearance';

const light = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: '#EBEFF4' } };
const dark = { ...DarkTheme, colors: { ...DarkTheme.colors, background: '#0D1926' } };

export function AppThemeProvider({ children }: PropsWithChildren) {
  const appearance = useWebAppearance();
  useEffect(() => {
    document.documentElement.dataset.appearance = appearance;
  }, [appearance]);
  return <ThemeProvider value={appearance === 'dark' ? dark : light}>{children}</ThemeProvider>;
}
