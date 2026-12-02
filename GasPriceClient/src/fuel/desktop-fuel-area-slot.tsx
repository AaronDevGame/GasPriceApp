import type { ReactNode } from 'react';

export function DesktopFuelAreaProvider({ children }: { children: ReactNode }) {
  return children;
}

export function DesktopFuelAreaHost() {
  return null;
}

export function DesktopFuelAreaSlot(_: { children: ReactNode; onDismiss?: () => void }) {
  return null;
}
