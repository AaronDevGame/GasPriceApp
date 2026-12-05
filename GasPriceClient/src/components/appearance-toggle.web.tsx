import { setWebAppearance, useWebAppearance } from '@/hooks/use-web-appearance';

export function AppearanceToggle() {
  const dark = useWebAppearance() === 'dark';
  const toggle = () => setWebAppearance(dark ? 'light' : 'dark');

  return <button type="button" className="appearance-toggle" aria-label="Dark mode"
    aria-pressed={dark} title={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggle}>
    <span aria-hidden="true">{dark ? '☾' : '☀'}</span>
  </button>;
}
