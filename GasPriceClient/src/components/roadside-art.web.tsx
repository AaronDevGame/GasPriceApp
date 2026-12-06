import type { RoadsideScene } from './roadside-art';

export function RoadsideArt({ scene }: { scene: RoadsideScene }) {
  return <div className={`roadside-art roadside-art--${scene}`} aria-hidden="true">
    <div className="roadside-art__primary" />
    {scene === 'home' && <div className="roadside-art__secondary" />}
  </div>;
}

export type { RoadsideScene } from './roadside-art';
