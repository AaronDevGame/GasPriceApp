// Shared colors, typography, and spacing for the fuel dashboard.

import '@/global.css';

import { Platform } from 'react-native';

// A consistent charcoal palette across device appearance settings.
const palette = {
  text: '#F1F5FA',
  background: '#101419',
  backgroundElement: '#1A2029',
  backgroundSelected: '#2B3441',
  textSecondary: '#A4AFBF',
  advicePositive: '#75D9A2',
  adviceWait: '#F1C46C',
  priceIncrease: '#FF9292',
} as const;

export const Colors = { light: palette, dark: palette } as const;
export const WebHeaderBackground = '#EBEFF4';
export const WebHeaderShadow = '0px 6px 14px -6px rgba(27, 52, 90, 0.28)';
export const NativeHeaderShadow = '0px 6px 12px -4px rgba(0, 0, 0, 0.75)';
export const WebHeaderText = '#1B345A';
export const WebHeaderMutedText = '#526380';
export const FuelAccent = '#FF8A3D';
export const WebHeaderAccent = '#AF410B';

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
