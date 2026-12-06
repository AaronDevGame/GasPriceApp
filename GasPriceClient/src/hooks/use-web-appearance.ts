import { useSyncExternalStore } from 'react';

export const appearanceStorageKey = 'gasup-appearance';
export type WebAppearance = 'light' | 'dark';
const darkPreference = '(prefers-color-scheme: dark)';
const appearanceChanged = 'gasup-appearance-change';
let sessionPreference: WebAppearance | undefined;

export const appearanceBootstrap = `(() => {
  let saved;
  try { saved = localStorage.getItem(${JSON.stringify(appearanceStorageKey)}); } catch {}
  document.documentElement.dataset.appearance = saved === 'dark' || saved === 'light'
    ? saved : matchMedia(${JSON.stringify(darkPreference)}).matches ? 'dark' : 'light';
})();`;

function getAppearance(): WebAppearance {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  if (sessionPreference) return sessionPreference;
  try {
    const saved = window.localStorage.getItem(appearanceStorageKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // The in-memory choice still works when storage is disabled.
  }
  return window.matchMedia(darkPreference).matches ? 'dark' : 'light';
}

function subscribe(listener: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const media = window.matchMedia(darkPreference);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== appearanceStorageKey) return;
    sessionPreference = undefined;
    listener();
  };
  media.addEventListener('change', listener);
  window.addEventListener('storage', onStorage);
  window.addEventListener(appearanceChanged, listener);
  return () => {
    media.removeEventListener('change', listener);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(appearanceChanged, listener);
  };
}

export function useWebAppearance() {
  return useSyncExternalStore(subscribe, getAppearance, (): WebAppearance => 'light');
}

export function setWebAppearance(appearance: WebAppearance) {
  sessionPreference = appearance;
  try {
    window.localStorage.setItem(appearanceStorageKey, appearance);
  } catch {
    // Keep the choice until the page is closed.
  }
  document.documentElement.dataset.appearance = appearance;
  window.dispatchEvent(new Event(appearanceChanged));
}
