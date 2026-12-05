import type { LabelRectangle, MapLabel } from './labels';
import type { Point, Viewport } from './types';

type Size = Pick<Viewport, 'width' | 'height'>;
type ProjectPoint = (point: Point) => Point | null;
export type CityLabelPosition = LabelRectangle & { pin: boolean; leader?: { anchor: Point; length: number; angle: number } };
export type CityLabelControl = LabelRectangle & { attributionReserve?: true };

export const locationControl = { left: 12, top: 12, height: 48, gap: 8 };
export const cityCardInset = 8;
export const cityPinSize = 28;
export const cityPinDotSize = 16;
export const cityPinOutline = '#F5F8FF';
const cardGap = 6;
const attributionHeight = 24;
const maxPinOffset = 56;
const pinSize = { width: cityPinSize, height: cityPinSize };

export function cityLabelControls(viewport: Size, locationControlWidth: number, zoom: boolean): CityLabelControl[] {
  const { width, height } = viewport;
  const controls: CityLabelControl[] = [{
    x: width / 2, y: height - attributionHeight / 2, width, height: attributionHeight, attributionReserve: true,
  }];
  if (locationControlWidth) controls.push({
    x: locationControl.left + locationControlWidth / 2, y: locationControl.top + locationControl.height / 2,
    width: locationControlWidth, height: locationControl.height,
  });
  if (zoom) controls.push({ x: width - 28, y: height - attributionHeight - 50, width: 56, height: 100 });
  return controls;
}

function overlaps(a: LabelRectangle, b: LabelRectangle, gap: number) {
  return Math.abs(a.x - b.x) < (a.width + b.width) / 2 + gap &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2 + gap;
}

function nearbyPositions([x, y]: Point, { width, height }: Size, around: LabelRectangle, gap: number): Point[] {
  const { x: cx, y: cy } = around;
  const dx = (width + around.width) / 2 + gap, dy = (height + around.height) / 2 + gap;
  return [[cx - dx, y], [cx + dx, y], [x, cy - dy], [x, cy + dy]];
}

export function nearbyAreaPin(anchor: Point, viewport: Size, occupied: readonly LabelRectangle[], inset = 0) {
  const margin = inset + cityPinSize / 2;
  if (viewport.width < 2 * margin || viewport.height < 2 * margin) return;
  const clamp = ([x, y]: Point): Point => [
    Math.max(margin, Math.min(x, viewport.width - margin)),
    Math.max(margin, Math.min(y, viewport.height - margin)),
  ];
  const distance = ([x, y]: Point) => Math.hypot(x - anchor[0], y - anchor[1]);
  const rectangle = ([x, y]: Point) => ({ x, y, ...pinSize });
  const preferred = clamp(anchor);
  const pin = rectangle(preferred);
  if (distance(preferred) > maxPinOffset) return;
  const blockers = occupied.filter(other => overlaps(pin, other, cardGap));
  if (!blockers.length) return pin;

  return blockers.flatMap(other => nearbyPositions(preferred, pinSize, other, cardGap + 1))
    .map(clamp)
    .filter(point => distance(point) <= maxPinOffset)
    .sort((a, b) => distance(a) - distance(b))
    .map(rectangle)
    .find(position => !occupied.some(other => overlaps(position, other, cardGap)));
}

function withLeader(position: LabelRectangle, anchor: Point, pin: boolean): CityLabelPosition {
  const dx = position.x - anchor[0], dy = position.y - anchor[1];
  const length = Math.hypot(dx, dy);
  const anchorCovered = Math.abs(dx) <= position.width / 2 && Math.abs(dy) <= position.height / 2;
  return { ...position, pin, leader: length > 0 && (pin || !anchorCovered)
    ? { anchor, length, angle: Math.atan2(dy, dx) } : undefined };
}

export function placeMobileCityLabels(labels: readonly MapLabel[], viewport: Size, projectPoint: ProjectPoint,
  selected: string | null, sizes: ReadonlyMap<string, Size>, controls: readonly LabelRectangle[]) {
  const { width, height } = viewport;
  const positions = new Map<string, CityLabelPosition>();
  if (width < cityPinSize + 2 * cityCardInset || height < cityPinSize + 2 * cityCardInset) return positions;
  const priority = (label: MapLabel) => label.id === selected ? 0 :
    label.priceRows.length ? (label.outdated ? 2 : 1) : label.pending ? 3 : 4;
  const ordered = [...labels].sort((a, b) => priority(a) - priority(b));
  const center: Point = [width / 2, height / 2];
  const rectangle = ([x, y]: Point, size: Size) => ({ x, y, ...size });
  const clamp = ([x, y]: Point, size: Size, inset: number): Point => [
    Math.max(inset + size.width / 2, Math.min(x, width - inset - size.width / 2)),
    Math.max(inset + size.height / 2, Math.min(y, height - inset - size.height / 2)),
  ];
  const clearOfControls = (position: LabelRectangle) => !controls.some(control => overlaps(position, control, cardGap));
  const distance = ([x, y]: Point, [cx, cy]: Point) => (x - cx) ** 2 + (y - cy) ** 2;
  const findPin = (anchor: Point) => {
    const preferred = clamp(anchor, pinSize, cityCardInset);
    const pin = rectangle(preferred, pinSize);
    if (clearOfControls(pin)) return pin;
    const obstacles = controls.filter(control => overlaps(pin, control, cardGap));
    return [preferred,
      ...obstacles.flatMap(obstacle => nearbyPositions(preferred, pinSize, obstacle, cardGap)),
    ].map(point => clamp(point, pinSize, cityCardInset))
      .sort((a, b) => distance(a, anchor) - distance(b, anchor))
      .map(point => rectangle(point, pinSize))
      .find(clearOfControls);
  };
  const cards: LabelRectangle[] = [];
  const centeredCards: LabelRectangle[] = [];
  const pendingPins: { id: string; anchor: Point }[] = [];
  for (const { id, labelPoint, bounds } of ordered) {
    const nw = projectPoint([bounds[0], bounds[3]]);
    const se = projectPoint([bounds[2], bounds[1]]);
    const point = projectPoint(labelPoint);
    if (!point || !nw || !se || nw[0] > width || se[0] < 0 || nw[1] > height || se[1] < 0) continue;
    const anchor = clamp(point, { width: 0, height: 0 }, 0);
    const onScreen = anchor[0] === point[0] && anchor[1] === point[1];
    const pin = findPin(anchor);
    if (!pin) continue;
    const size = sizes.get(id);
    let card: LabelRectangle | undefined;
    if (size && (onScreen || id === selected) && size.width <= width - 2 * cityCardInset &&
      size.height <= height - 2 * cityCardInset) {
      const preferred = clamp(anchor, size, cityCardInset);
      const anchored = rectangle(preferred, size);
      const fits = (position: LabelRectangle) => clearOfControls(position) && !cards.some(other => overlaps(position, other, cardGap));
      const alternatives = nearbyPositions(anchor, size, pin, cardGap)
        .map(point => clamp(point, size, cityCardInset))
        .sort((a, b) => distance(a, center) - distance(b, center))
        .map(point => rectangle(point, size));
      const nearEdge = anchored.x !== anchor[0] || anchored.y !== anchor[1] || !clearOfControls(anchored);
      const candidates = nearEdge ? [...alternatives, anchored] : [anchored, ...alternatives];
      if (nearEdge || !centeredCards.some(other => overlaps(anchored, other, cardGap))) {
        card = candidates.find(fits);
      }
      if (card && !nearEdge) centeredCards.push(anchored);
    }
    if (card) {
      cards.push(card);
      positions.set(id, withLeader(card, anchor, false));
    } else {
      pendingPins.push({ id, anchor });
    }
  }
  const occupied = [...controls, ...cards];
  for (const { id, anchor } of pendingPins) {
    const pin = nearbyAreaPin(anchor, viewport, occupied, cityCardInset);
    if (!pin) continue;
    occupied.push(pin);
    positions.set(id, withLeader(pin, anchor, true));
  }
  return positions;
}
