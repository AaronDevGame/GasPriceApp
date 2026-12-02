import type { LabelRectangle } from './labels';
import { cityLabelControls } from './mobile-city-labels';
import { stationPin } from './station-pin';
import type { StationCard } from './station-prices';
import { isSelectedStation, type StationMarker } from './stations';
import type { Point, Viewport } from './types';

// Connect the nearest card edge to the visible pin, including clamped and diagonal placements.
function stationCardTail(left: number, top: number, width: number, height: number, pinX: number, pinY: number) {
  const x = Math.max(left + 8, Math.min(pinX, left + width - 8));
  const y = Math.max(top + 8, Math.min(pinY, top + height - 8));
  const startX = pinX < left ? left : pinX > left + width ? left + width : x;
  const startY = pinY < top ? top : pinY > top + height ? top + height : y;
  const dx = pinX - startX;
  const dy = pinY - startY;
  const distance = Math.hypot(dx, dy);
  const length = Math.max(4, distance - (dy < 0 ? 17 : 10));
  return { x: startX - left + dx / distance * length / 2,
    y: startY - top + dy / distance * length / 2, length, angle: Math.atan2(dy, dx) };
}

type Placement = LabelRectangle & { side: number; tail: { x: number; y: number; length: number; angle: number } };

export function placeStationCards(cards: readonly StationCard[], viewport: Pick<Viewport, 'width' | 'height'>,
  projectPoint: (point: Point) => Point | null, userPosition: Point | null | undefined, locationControlWidth: number,
  hasZoomControl: boolean, previous?: ReadonlyMap<string, Placement>, selection?: StationMarker | null) {
  const { width, height } = viewport;
  const obstacles: LabelRectangle[] = cityLabelControls(viewport, locationControlWidth, hasZoomControl);
  if (userPosition) obstacles.push({ x: userPosition[0], y: userPosition[1], width: 16, height: 16 });
  const positions = cards.flatMap(card => {
    const { lng, lat } = card.station;
    const point = projectPoint([lng, lat]);
    if (!point || point[0] < 0 || point[0] > width || point[1] < 0 || point[1] > height) return [];
    const [x, y] = point;
    obstacles.push({ x, y: y - stationPin.anchor.y + stationPin.height / 2, width: stationPin.width, height: stationPin.height });
    const priority = isSelectedStation(card.station, selection) ? 2 : Number(!!card.rows);
    return [{ card, x, y, priority }];
  }).sort((a, b) => b.priority - a.priority);
  const placed = new Map<string, Placement>();
  for (const { card, x, y } of positions) {
    const { width: w, height: h } = card;
    const horizontal = stationPin.width / 2 + w / 2 + 4;
    const vertical = y - stationPin.anchor.y + stationPin.height / 2;
    const above = y - stationPin.anchor.y - h / 2 - 8;
    const below = y + h / 2 + 8;
    const candidates = [[x, above], [x, below], [x + horizontal, vertical], [x - horizontal, vertical],
      [x + horizontal, above], [x - horizontal, above], [x + horizontal, below], [x - horizontal, below]];
    const preferred = previous?.get(card.station.id)?.side;
    const order = candidates.map((_, side) => side).filter(side => side !== preferred);
    if (preferred !== undefined) order.unshift(preferred);
    for (const side of order) {
      const [cx, cy] = candidates[side];
      // Keep the card tied to its pin while leaving room for labels close to the map edge.
      const left = side < 2 ? Math.max(4, Math.min(cx - w / 2, width - w - 4)) : cx - w / 2;
      const top = side === 2 || side === 3 ? Math.max(4, Math.min(cy - h / 2, height - h - 4)) : cy - h / 2;
      const position = { x: left + w / 2, y: top + h / 2, width: w, height: h, side };
      if (left < 4 || top < 4 || left + w > width - 4 || top + h > height - 4 ||
        obstacles.some(other => Math.abs(position.x - other.x) < (w + other.width) / 2 + 4 &&
          Math.abs(position.y - other.y) < (h + other.height) / 2 + 4)) continue;
      placed.set(card.station.id, { ...position, tail: stationCardTail(left, top, w, h, x, vertical) });
      obstacles.push(position);
      break;
    }
  }
  return placed;
}
