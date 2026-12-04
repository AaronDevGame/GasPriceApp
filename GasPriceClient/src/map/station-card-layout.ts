import type { LabelRectangle } from './labels';
import { stationOverlayVisibility, stationPinLayout, stationPinRectangle } from './station-pin';
import type { StationCard } from './station-prices';
import { isSelectedStation, stationPinPoint, type StationMarker } from './stations';
import type { Point, Viewport } from './types';

type Placement = LabelRectangle & { side: number; visible: boolean };

export function placeStationCards(cards: readonly StationCard[], stations: readonly StationMarker[], viewport: Pick<Viewport, 'width' | 'height'>,
  sizes: ReadonlyMap<string, Pick<LabelRectangle, 'width' | 'height'>>, projectPoint: (point: Point) => Point | null, userPosition: Point | null | undefined,
  previous?: ReadonlyMap<string, Placement>, selection?: StationMarker | null) {
  const obstacles: LabelRectangle[] = [];
  if (userPosition) obstacles.push({ x: userPosition[0], y: userPosition[1], width: 16, height: 16 });
  const pins = new Map<string, { point: Point; pin: LabelRectangle }>();
  for (const station of stations) {
    const point = projectPoint(stationPinPoint(station));
    if (!point) continue;
    const pin = stationPinRectangle(point, stationPinLayout(station));
    pins.set(station.id, { point, pin });
    obstacles.push(pin);
  }
  const positions = cards.flatMap(card => {
    const placement = pins.get(card.station.id);
    if (!placement) return [];
    const { point: [x], pin } = placement;
    const priority = isSelectedStation(card.station, selection) ? 2 : Number(card.hasPreviewPrices);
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
      const rectangle = { x: cx, y: cy, width: w, height: h };
      // Resolve overlaps in the projected map plane before clipping. A nearby pin
      // or card still occupies the same space when it crosses the viewport edge.
      if (obstacles.some(other =>
        Math.abs(cx - other.x) < (w + other.width) / 2 + 4 &&
        Math.abs(cy - other.y) < (h + other.height) / 2 + 4)) continue;
      const visible = stationOverlayVisibility(rectangle, viewport) !== 'outside';
      placed.set(card.station.id, { ...rectangle, side, visible });
      obstacles.push(rectangle);
      break;
    }
  }
  return placed;
}
