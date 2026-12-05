/**
 * Learn more about light and dark modes:
 * https://docs.expo.dev/guides/color-schemes/
 */

import { createContext, useContext } from 'react';
import { Colors, LightAdvicePalette } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

export const ThemePalette = createContext<typeof LightAdvicePalette | null>(null);

export function useTheme() {
  const scheme = useColorScheme();
  const theme = scheme === 'unspecified' ? 'light' : scheme;

  return useContext(ThemePalette) ?? Colors[theme];
}
