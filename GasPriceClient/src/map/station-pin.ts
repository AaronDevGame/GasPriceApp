import { stationMapBrand, type stationLogoAssets } from '@/fuel/station-brands';

import type { LabelRectangle } from './labels';
import { stationMarkers, type StationMarker } from './stations';
import type { Point, Viewport } from './types';

const singlePin: number = require('./data/station-pin-single.svg');
const pairPin: number = require('./data/station-pin-pair.svg');
const stackedPin: number = require('./data/station-pin-stacked.svg');

const selectedPins = [
  require('./data/station-pin-single-selected.svg') as number,
  require('./data/station-pin-pair-selected.svg') as number,
  require('./data/station-pin-stacked-selected.svg') as number,
];

const stationPin = { width: 40, height: 36, anchor: { x: 20, y: 34 } };
export const stationPinLabel = { x: 20, y: 13 };
export const stationPinLogo = { size: 16, background: 19 };
export const stationPinBadge = { height: 14 };

const frontPin = { x: 0, y: 0, angle: 0 };
const pairPositions = [{ x: -5, y: 0, angle: -18 }, { x: 5, y: 0, angle: 18 }];
const pairBounds = { width: 42, height: 39, anchor: { x: 21, y: 35 } };
const twoBrandPositions = [frontPin, { x: -23, y: -5, angle: -15 }];
const fanPositions = [
  frontPin,
  { x: -9, y: -2, angle: -24 },
  { x: 9, y: -2, angle: 24 },
];
const fanBounds = [
  { ...stationPin, width: 44 },
  { width: 64, height: 42, anchor: { x: 40, y: 40 } },
  { width: 52, height: 42, anchor: { x: 26, y: 40 } },
];
type MapBrand = { name: string; logo: keyof typeof stationLogoAssets };
type PinLayer = (typeof fanPositions)[number] & { id: string; brand?: MapBrand };
type PinLayout = typeof stationPin & { pins: PinLayer[]; badge: { x: number; y: number } };
const layouts = new WeakMap<StationMarker, PinLayout>();

export function stationPinLayout(station: StationMarker): PinLayout {
  const cached = layouts.get(station);
  if (cached) return cached;
  if (station.count === 2 && station.members?.length === 2) {
    const pins = station.members.map(({ id, name }, index): PinLayer => {
      const mark = stationMapBrand(name, id);
      const { x, y, angle } = pairPositions[index];
      return { id, x: x + pairBounds.anchor.x - stationPin.anchor.x, y: y + pairBounds.anchor.y - stationPin.anchor.y, angle,
        brand: mark?.logo ? { name: mark.name, logo: mark.logo } : undefined };
    }).reverse();
    const layout = { ...pairBounds, pins, badge: { x: pairBounds.anchor.x, y: pairBounds.height - stationPinBadge.height } };
    layouts.set(station, layout);
    return layout;
  }

  const brands = new Map<MapBrand['logo'], MapBrand>();
  for (const member of station.members ?? [station]) {
    const brand = stationMapBrand(member.name, member.id);
    if (brand?.logo && !brands.has(brand.logo)) brands.set(brand.logo, { name: brand.name, logo: brand.logo });
    if (brands.size === fanPositions.length) break;
  }
  const bounds = fanBounds[brands.size - 1] ?? stationPin;
  const positions = brands.size === fanPositions.length ? fanPositions : twoBrandPositions;
  const pins = Array.from(brands.values(), (brand, i) => {
    const { x, y, angle } = positions[i];
    return { id: brand.logo, x: x + bounds.anchor.x - stationPin.anchor.x, y: y + bounds.anchor.y - stationPin.anchor.y, angle, brand };
  }).reverse();
  const front = pins.at(-1);
  const badge = front ? { x: bounds.anchor.x + 10, y: front.y + 20 } : { x: bounds.anchor.x, y: stationPinLabel.y - 7 };
  const layout = { ...bounds, pins, badge };
  layouts.set(station, layout);
  return layout;
}

export function stationPinLayers({ pins }: PinLayout, frontId?: string) {
  // Change which pin paints last without moving either side or the badge.
  return frontId !== undefined && pins.length === 2 && pins[0].id === frontId ? [pins[1], pins[0]] : pins;
}

export const stationPinSize = { width: stationPin.width, height: stationPin.height };

export function stationPinImage(count: number, selected = false) {
  if (selected) return selectedPins[Math.min(3, Math.max(1, count)) - 1];
  if (count >= 3) return stackedPin;
  return count === 2 ? pairPin : singlePin;
}

export function stationPinRectangle([x, y]: Point, { width, height, anchor }: PinLayout): LabelRectangle {
  return { x: x - anchor.x + width / 2, y: y - anchor.y + height / 2, width, height };
}

export function stationOverlayCandidates(view: Viewport) {
  // Include anchors just outside the map so their cards and pins can clip naturally.
  return stationMarkers(view, Math.max(view.width, view.height) + Math.max(...fanBounds.map(bounds => bounds.width)));
}

export function stationOverlayVisibility(rectangle: LabelRectangle, viewport: Pick<Viewport, 'width' | 'height'>) {
  const left = rectangle.x - rectangle.width / 2;
  const top = rectangle.y - rectangle.height / 2;
  const right = left + rectangle.width;
  const bottom = top + rectangle.height;
  if (right <= 0 || bottom <= 0 || left >= viewport.width || top >= viewport.height) return 'outside';
  return left >= 0 && top >= 0 && right <= viewport.width && bottom <= viewport.height ? 'inside' : 'partial';
}

export function stationPinOverlaps(point: Point, layout: PinLayout, cards: readonly LabelRectangle[]) {
  const pin = stationPinRectangle(point, layout);
  return cards.some(card => Math.abs(card.x - pin.x) < (card.width + pin.width) / 2 + 3 &&
    Math.abs(card.y - pin.y) < (card.height + pin.height) / 2 + 3);
}
