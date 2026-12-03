import type { LabelRectangle } from './labels';
import { cityLabelControls } from './mobile-city-labels';
import { stationPinLayout, stationPinRectangle } from './station-pin';
import type { StationCard } from './station-prices';
import { isSelectedStation, type StationMarker } from './stations';
import type { Point, Viewport } from './types';

type Placement = LabelRectangle & { side: number; visible: boolean };

export function placeStationCards(cards: readonly StationCard[], stations: readonly StationMarker[], viewport: Pick<Viewport, 'width' | 'height'>,
  sizes: ReadonlyMap<string, Pick<LabelRectangle, 'width' | 'height'>>, projectPoint: (point: Point) => Point | null, userPosition: Point | null | undefined, locationControlWidth: number,
  hasZoomControl: boolean, previous?: ReadonlyMap<string, Placement>, selection?: StationMarker | null) {
  const { width, height } = viewport;
  const controls = cityLabelControls(viewport, locationControlWidth, hasZoomControl);
  const obstacles: LabelRectangle[] = [];
  if (userPosition) obstacles.push({ x: userPosition[0], y: userPosition[1], width: 16, height: 16 });
  const pins = new Map<string, { point: Point; pin: LabelRectangle }>();
  for (const station of stations) {
    const { id, lng, lat } = station;
    const point = projectPoint([lng, lat]);
    if (!point) continue;
    const pin = stationPinRectangle(point, stationPinLayout(station));
    pins.set(id, { point, pin });
    obstacles.push(pin);
  }
  const positions = cards.flatMap(card => {
    const placement = pins.get(card.station.id);
    if (!placement) return [];
    const { point: [x, y], pin } = placement;
    if (x < 0 || x > width || y < 0 || y > height) return [];
    const priority = isSelectedStation(card.station, selection) ? 2 : Number(!!card.rows);
    return [{ card, x, pin, priority }];
  }).sort((a, b) => b.priority - a.priority);
  const placed = new Map<string, Placement>();
  for (const { card, x, pin } of positions) {
    const size = sizes.get(card.station.id);
    if (!size) continue;
    const { width: w, height: h } = size;
    const gap = 6;
    const horizontal = pin.width / 2 + w / 2 + gap;
    const vertical = pin.y;
    const above = vertical - (pin.height + h) / 2 - gap;
    const below = vertical + (pin.height + h) / 2 + gap;
    // Keep a corner near the pin tip whenever there is room below it.
    const candidates = [[x - w / 2 + 10, below], [x + w / 2 - 10, below], [x, above],
      [pin.x + horizontal, vertical], [pin.x - horizontal, vertical],
      [pin.x + horizontal, above], [pin.x - horizontal, above], [pin.x + horizontal, below], [pin.x - horizontal, below]];
    const preferred = previous?.get(card.station.id)?.side;
    const order = candidates.map((_, side) => side).filter(side => side !== preferred);
    if (preferred !== undefined) order.unshift(preferred);
    for (const side of order) {
      const [cx, cy] = candidates[side];
      const left = cx - w / 2;
      const top = cy - h / 2;
      const crossesEdge = left < 0 || top < 0 || left + w > width || top + h > height;
      const intersectsViewport = left < width && top < height && left + w > 0 && top + h > 0;
      const overlaps = (other: LabelRectangle) => Math.abs(cx - other.x) < (w + other.width) / 2 + 4 &&
        Math.abs(cy - other.y) < (h + other.height) / 2 + 4;
      const blocked = obstacles.some(overlaps);
      const coveredByControl = controls.some(overlaps);
      if (blocked && !crossesEdge && !coveredByControl) continue;
      // The viewport clips the card at its pin-relative position. Remember even
      // a hidden edge placement so the next frame doesn't make it flip sides.
      const position = { x: cx, y: cy, width: w, height: h, side, visible: intersectsViewport && !blocked && !coveredByControl };
      placed.set(card.station.id, position);
      if (position.visible) obstacles.push(position);
      break;
    }
  }
  return placed;
}
