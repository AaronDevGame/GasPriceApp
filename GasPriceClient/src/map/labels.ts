import { boundsCenter, project } from './geometry';
import { areaPrices, fuelCardAreas, fuelCardEdgeIndicatorsEnabled, fuelCardPointOverride, mapLevel, maxOffscreenCardDistance } from './hierarchy';
import { cityLabelControls, cityPinSize, placeMobileCityLabels, type CityLabelControl, type CityLabelPosition } from './mobile-city-labels';
import type { Bounds, CityPrices, MapSnapshot, Point, PriceRange, Viewport } from './types';

export const mapLabelColors = {
  selected: { background: '#2C211B', border: '#FF8A3D' },
  neutral: { background: '#101419', border: '#65778E' },
  unavailableText: '#E7EBF0',
  skeleton: { background: 'rgba(17, 31, 48, 0.92)', border: '#7997B5' },
};
export const mapLabelCard = { borderWidth: 2, borderRadius: 7, lineHeight: 16, padding: 4, contentPaddingX: 8, contentPaddingY: 5, loadingPaddingY: 3 };
export const mapLabelShimmer = {
  durationMs: 1400,
  gradient: 'linear-gradient(105deg, transparent 20%, rgba(175, 212, 239, 0.28) 50%, transparent 80%)',
};
export const mapLabelNozzle = { size: 14, gap: 4 };
export const regionPriceGap = 12;
export const regionFuelColors = { gasoline: '#85E3A4', diesel: '#FFD36A' };
export const edgeMarker = {
  diameter: 60, minDiameter: 48, tailLength: 12, tailHalfWidth: 7, tailOverlap: 3,
  fontSize: 9, nameFontSize: 8, lineHeight: 11, padding: 4, columnWidth: 24, nozzleSize: 11,
};

export const rangeText = (value: PriceRange | null) => value
  ? `₱${value.minPrice.toFixed(2)}–₱${value.maxPrice.toFixed(2)}/L` : '—';
export const reportDate = (value: string) => new Date(`${value}T00:00:00+08:00`).toLocaleDateString('en-PH', {
  month: 'short', day: 'numeric', timeZone: 'Asia/Manila',
});
export function adjustmentSummaries(adjustments: NonNullable<import('./types').CityPrices['adjustments']>) {
  const groups = new Map<string, { fuel: string; date: string; amount: number; companies: Set<string> }>();
  for (const change of adjustments) {
    const key = `${change.fuel}:${change.effectiveDate}:${change.changePerLiter}`;
    if (!groups.has(key)) groups.set(key, { fuel: change.fuel, date: change.effectiveDate, amount: change.changePerLiter, companies: new Set() });
    groups.get(key)!.companies.add(change.oilCompany ?? 'All companies');
  }
  return [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || a.fuel.localeCompare(b.fuel));
}
export function cityPriceLabel(report: CityPrices) {
  if (report.priceKind === 'estimated') return `Estimated${report.asOf ? ` · ${reportDate(report.asOf)}` : ''}`;
  const dates = report.weekStart && report.weekEnd ? `${reportDate(report.weekStart)}–${reportDate(report.weekEnd)}` : report.weekEnd ? reportDate(report.weekEnd) : '';
  return `DOE reported${dates ? ` · ${dates}` : ''}${report.isOutdated ? ' · Outdated' : ''}`;
}
export function priceLabel(price: ReturnType<typeof areaPrices>) {
  if (!price.reported) return 'No recent report';
  if (price.report) return cityPriceLabel(price.report);
  return `${price.estimated ? 'Includes estimates' : 'DOE reported'}${price.outdated ? ' · Outdated reports' : ''}`;
}
const fuelNames = { gasoline: 'RON 91', diesel: 'Diesel' };
const mapFuels = ['gasoline', 'diesel'] as const;
export type MapLabel = {
  id: string; name: string; edgeName: string;
  priceRows: { fuel: typeof mapFuels[number]; text: string; edgeText: string; fuelLabel?: string }[];
  horizontalPrices?: boolean;
  pending: boolean; coverage: string; accessibilityLabel: string; outdated: boolean;
  center: Point; labelPoint: Point; bounds: Bounds; width: number; height: number; fontSize: number;
};
export type LabelRectangle = { x: number; y: number; width: number; height: number };
type LabelSize = Pick<Viewport, 'width' | 'height'>;
type EdgeLabelPosition = LabelRectangle & { tailAngle: number; opacity: number; scale: number };
type LabelPosition = LabelRectangle & { atEdge: boolean; tailAngle?: number; opacity?: number; scale?: number;
  pin?: boolean; leader?: CityLabelPosition['leader'] };
const cardInset = 8;
const edgeMarkerInset = 4;
const labelGap = 8;
const edgeMarkerFootprint = edgeMarker.diameter + 2 * (edgeMarker.tailLength - edgeMarker.tailOverlap);
function clampMarkerCenter([x, y]: Point, viewport: LabelSize, footprint: number): Point {
  const inset = edgeMarkerInset + footprint / 2;
  return [
    Math.max(inset, Math.min(x, viewport.width - inset)),
    Math.max(inset, Math.min(y, viewport.height - inset)),
  ];
}
function touchesCardMargin([x, y]: Point, viewport: LabelSize, width: number, height: number) {
  return x <= cardInset + width / 2 || x >= viewport.width - cardInset - width / 2 ||
    y <= cardInset + height / 2 || y >= viewport.height - cardInset - height / 2;
}

function cardIsVisible({ x, y, width, height }: LabelRectangle, viewport: LabelSize) {
  return x + width / 2 > 0 && x - width / 2 < viewport.width &&
    y + height / 2 > 0 && y - height / 2 < viewport.height;
}

function cardFitsViewport({ x, y, width, height }: LabelRectangle, viewport: LabelSize) {
  return x - width / 2 >= 0 && x + width / 2 <= viewport.width &&
    y - height / 2 >= 0 && y + height / 2 <= viewport.height;
}

export function edgeLabelPosition(preferred: Point, position: LabelRectangle,
  viewport: LabelSize): EdgeLabelPosition | undefined {
  if (cardIsVisible(position, viewport)) return;
  const { x, y, width, height } = position;
  const gapX = Math.max(0, -x - width / 2, x - width / 2 - viewport.width);
  const gapY = Math.max(0, -y - height / 2, y - height / 2 - viewport.height);
  const distance = Math.hypot(gapX, gapY);
  if (distance >= maxOffscreenCardDistance) return;
  const remaining = 1 - distance / maxOffscreenCardDistance;
  const opacity = remaining * remaining * (3 - 2 * remaining);
  const { diameter, minDiameter } = edgeMarker;
  const scale = (minDiameter + (diameter - minDiameter) * opacity) / diameter;
  const footprint = edgeMarkerFootprint;
  if (viewport.width < footprint + 2 * edgeMarkerInset || viewport.height < footprint + 2 * edgeMarkerInset) return;

  const [px, py] = preferred;
  const [cx, cy] = clampMarkerCenter(preferred, viewport, footprint);
  const tailAngle = Math.atan2(py - cy, px - cx);
  return { x: cx, y: cy, width: diameter, height: diameter, tailAngle, opacity, scale };
}

function overlapsLabel(x: number, y: number, width: number, height: number, placed: readonly LabelRectangle[]) {
  return placed.some(other =>
    Math.abs(other.x - x) < (other.width + width) / 2 + labelGap && Math.abs(other.y - y) < (other.height + height) / 2 + labelGap);
}
export function labelPosition(label: MapLabel, viewport: LabelSize, projectPoint: (point: Point) => Point | null,
  placed: readonly LabelRectangle[]): LabelPosition | null {
  const { width, height, labelPoint } = label;
  if (viewport.width <= 0 || viewport.height <= 0) return null;
  const preferred = projectPoint(labelPoint);
  if (!preferred) return null;

  const centered = { x: preferred[0], y: preferred[1], width, height };
  if (!cardIsVisible(centered, viewport)) {
    if (!fuelCardEdgeIndicatorsEnabled) return null;
    const edge = edgeLabelPosition(preferred, centered, viewport);
    return edge ? { ...edge, atEdge: true } : null;
  }
  const atEdge = touchesCardMargin(preferred, viewport, width, height);
  if (!atEdge && overlapsLabel(centered.x, centered.y, width, height, placed)) return null;
  return { ...centered, atEdge };
}

function placeFallbackPins(labels: readonly MapLabel[], viewport: LabelSize,
  projectPoint: (point: Point) => Point | null, obstacles: readonly LabelRectangle[],
  positions: Map<string, LabelPosition>) {
  const occupied = [...obstacles, ...Array.from(positions.values(), position =>
    position.tailAngle === undefined ? position : { ...position, width: edgeMarkerFootprint, height: edgeMarkerFootprint })];
  for (const label of labels) {
    const anchor = projectPoint(label.labelPoint);
    if (!anchor) continue;
    const [x, y] = anchor;
    const pin = { x, y, width: cityPinSize, height: cityPinSize, atEdge: false, pin: true };
    if (!cardFitsViewport(pin, viewport) || overlapsLabel(x, y, pin.width, pin.height, occupied)) continue;
    positions.set(label.id, pin);
    occupied.push(pin);
  }
  return positions;
}

export function placeDesktopProvinceLabels(labels: readonly MapLabel[], viewport: LabelSize,
  projectPoint: (point: Point) => Point | null, obstacles: readonly LabelRectangle[]) {
  const positions = new Map<string, LabelPosition>();
  const placed: LabelRectangle[] = [];
  const suppressed: MapLabel[] = [];
  for (const label of labels) {
    const position = labelPosition(label, viewport, projectPoint, []);
    if (!position) continue;
    const fullCard = position.tailAngle === undefined;
    if (fullCard && overlapsLabel(position.x, position.y, position.width, position.height, placed)) {
      suppressed.push(label);
      continue;
    }
    positions.set(label.id, position);
    if (fullCard) placed.push(position);
  }
  return placeFallbackPins(suppressed, viewport, projectPoint, obstacles, positions);
}

export function placeDesktopCityLabels(labels: readonly MapLabel[], viewport: LabelSize,
  projectPoint: (point: Point) => Point | null, obstacles: readonly CityLabelControl[],
  collisionHidden = new Set<string>(), selected: string | null = null) {
  const positions = new Map<string, LabelPosition>();
  const cards: LabelRectangle[] = [];
  const suppressed: MapLabel[] = [];
  const circles: { label: MapLabel; position: LabelPosition }[] = [];
  for (const label of labels) {
    const position = labelPosition(label, viewport, projectPoint, []);
    if (!position) continue;
    if (position.tailAngle !== undefined) {
      circles.push({ label, position });
      continue;
    }
    if (overlapsLabel(position.x, position.y, position.width, position.height, cards)) {
      collisionHidden.add(label.id);
      suppressed.push(label);
      continue;
    }
    // Let shown cards slide out, but wait for room before revealing a collision-hidden card.
    if (label.id !== selected && collisionHidden.has(label.id) && !cardFitsViewport(position, viewport)) {
      suppressed.push(label);
      continue;
    }
    collisionHidden.delete(label.id);
    positions.set(label.id, position);
    cards.push(position);
  }

  // Edge circles and fallback pins do not reserve space for each other.
  placeFallbackPins(suppressed, viewport, projectPoint, obstacles, positions);
  if (!circles.length) return positions;
  const footprint = edgeMarkerFootprint;
  const circleObstacles = obstacles.filter(obstacle => !obstacle.attributionReserve);
  for (const { label, position } of circles) {
    const anchor = projectPoint(label.labelPoint);
    if (!anchor) continue;
    const { x, y } = position;
    const crossedSide = anchor[0] + label.width / 2 <= 0 || anchor[0] - label.width / 2 >= viewport.width;
    const crossedTopOrBottom = anchor[1] + label.height / 2 <= 0 || anchor[1] - label.height / 2 >= viewport.height;
    const free = ([cx, cy]: Point) => !overlapsLabel(cx, cy, footprint, footprint, circleObstacles);
    let center: Point | undefined = [x, y];
    if (!free(center)) {
      const alternatives = circleObstacles.flatMap(other => {
        const dx = (other.width + footprint) / 2 + labelGap;
        const dy = (other.height + footprint) / 2 + labelGap;
        const points: Point[] = [];
        if (crossedSide) points.push([x, other.y - Math.ceil(dy)], [x, other.y + Math.ceil(dy)]);
        if (crossedTopOrBottom) points.push([other.x - Math.ceil(dx), y], [other.x + Math.ceil(dx), y]);
        return points.map(point => clampMarkerCenter(point, viewport, footprint));
      });
      alternatives.sort(([ax, ay], [bx, by]) => Math.hypot(ax - x, ay - y) - Math.hypot(bx - x, by - y));
      center = alternatives.find(free);
    }
    if (!center) continue;
    const [cx, cy] = center;
    positions.set(label.id, { ...position, x: cx, y: cy, tailAngle: Math.atan2(anchor[1] - cy, anchor[0] - cx) });
  }
  return positions;
}

export function mapLabels(snapshot: MapSnapshot, selected: string | null): MapLabel[] {
  const viewport = snapshot.viewport;
  if (!viewport) return [];
  if (!snapshot.index) return [];
  const level = mapLevel(snapshot.index, viewport);
  const areas = fuelCardAreas(snapshot.index, viewport);
  const sorted = areas.map(area => {
    const price = areaPrices(area, snapshot);
    const pending = !price.gasoline && !price.diesel && area.members.some(city => snapshot.pendingPriceIds.has(city.id));
    return { area, price, pending };
  }).sort((a, b) =>
    Number(b.area.id === selected) - Number(a.area.id === selected) ||
    Number(!!(b.price.gasoline || b.price.diesel)) - Number(!!(a.price.gasoline || a.price.diesel)) ||
    Number(b.pending) - Number(a.pending) || a.area.id.localeCompare(b.area.id));
  return sorted.map(({ area, price, pending }) => {
    const name = area.name;
    const city = area.members[0];
    let edgeName = '';
    if (fuelCardEdgeIndicatorsEnabled) {
      edgeName = area.id === city.id && city.level === 'City'
        ? name.replace(/\bCity\s+of\s+/i, '').replace(/\s+City$/i, '') : name;
    }
    const fontSize = 11;
    const isSelected = area.id === selected;
    const region = level === 'region';
    const prices = mapFuels.flatMap(fuel => {
      const range = price[fuel];
      if (!range) return [];
      const amount = isSelected ? rangeText(range) : `₱${range.minPrice.toFixed(2)}`;
      return [{ fuel, amount, edgeText: fuelCardEdgeIndicatorsEnabled ? `₱${Math.round(range.minPrice)}` : '' }];
    });
    const compact = !isSelected && prices.length > 0;
    const priceRows = prices.map(({ fuel, amount, edgeText }) => ({
      fuel, edgeText, text: !region && isSelected && prices.length === 1 ? `${fuelNames[fuel]} ${amount}` : amount,
      fuelLabel: region ? (fuel === 'gasoline' ? 'Gasoline' : 'Diesel') : undefined,
    }));
    const coverage = pending || compact ? '' : [priceLabel(price), !prices.length ? '' : level === 'city' ? (price.complete ? '' : 'Incomplete') :
      `${price.reported}/${price.total} cities with prices${price.complete ? '' : ' · incomplete'}`].filter(Boolean).join('\n');
    const accessibilityLabel = pending ? `${name}, loading fuel prices` :
      [name, ...prices.map(({ fuel, amount }) => compact ?
        `${fuelNames[fuel]} lowest price ${amount} per liter` : `${fuelNames[fuel]} ${amount}`), coverage].filter(Boolean).join(', ');
    const coverageLines = coverage ? coverage.split('\n') : [];
    const textWidth = (line: string) => line.length * fontSize * 0.64;
    const priceWidths = priceRows.map(({ fuelLabel, text }) => mapLabelNozzle.gap + textWidth(text) +
      (fuelLabel ? textWidth(fuelLabel) : mapLabelNozzle.size));
    const pairedWidth = priceWidths.reduce((total, width) => total + width, regionPriceGap);
    const horizontalPrices = region && priceRows.length === 2 && pairedWidth + 18 <= viewport.width - 16;
    const priceLines = horizontalPrices ? 1 : priceRows.length;
    const height = pending ? 24 : 14 + (1 + priceLines + coverageLines.length) * 16;
    const contentWidth = Math.max(textWidth(name), ...coverageLines.map(textWidth),
      horizontalPrices ? pairedWidth : Math.max(0, ...priceWidths));
    const width = Math.min(viewport.width - 16, pending ? contentWidth + 18 : Math.max(130, contentWidth + 18));
    const pointOverride = fuelCardPointOverride(area);
    return { id: area.id, priceRows, horizontalPrices, pending, coverage, accessibilityLabel, outdated: !!price.report?.isOutdated, name, edgeName, height, fontSize,
      center: pointOverride ?? boundsCenter(area.bbox), labelPoint: pointOverride ?? area.labelPoint, bounds: area.bbox, width };
  });
}

export function placeLabels(labels: readonly MapLabel[], viewport: Viewport | null) {
  if (!viewport) return [];
  const projectPoint = (point: Point) => project(point, viewport);
  const positions = placeAnchoredLabels(labels, viewport, projectPoint);
  return labels.flatMap(label => {
    const position = positions.get(label.id);
    return position ? [{ ...label, position }] : [];
  });
}

function placeAnchoredLabels(labels: readonly MapLabel[], viewport: LabelSize, projectPoint: (point: Point) => Point | null) {
  const positions = new Map<string, LabelPosition>();
  const placed: LabelRectangle[] = [];
  for (const label of labels) {
    const position = labelPosition(label, viewport, projectPoint, placed);
    if (!position) continue;
    if (!position.atEdge) placed.push(position);
    positions.set(label.id, position);
  }
  return positions;
}

export function placeFuelMapLabels({ labels, viewport, projectPoint, level, compact = false, selected, sizes,
  locationControlWidth, hasZoomControl, collisionHidden }: {
  labels: readonly MapLabel[]; viewport: LabelSize; projectPoint: (point: Point) => Point | null;
  level: ReturnType<typeof mapLevel>; compact?: boolean; selected: string | null;
  sizes: ReadonlyMap<string, LabelSize>; locationControlWidth: number; hasZoomControl: boolean;
  collisionHidden: Set<string>;
}) {
  if (compact || level !== 'city') {
    collisionHidden.clear();
  } else if (collisionHidden.size) {
    const currentIds = new Set(labels.map(label => label.id));
    for (const id of collisionHidden) {
      if (!currentIds.has(id)) collisionHidden.delete(id);
    }
  }
  const measured = labels.map(label => ({ ...label, ...sizes.get(label.id) }));
  const controls = cityLabelControls(viewport, locationControlWidth, hasZoomControl);
  if (level === 'city') {
    if (!compact) {
      // An estimate can hide neighboring cards and leave them hidden after measurement.
      return placeDesktopCityLabels(measured.filter(label => sizes.has(label.id)),
        viewport, projectPoint, controls, collisionHidden, selected);
    }
    return new Map<string, LabelPosition>(Array.from(
      placeMobileCityLabels(measured, viewport, projectPoint, selected, sizes, controls),
      ([id, position]) => [id, { ...position, atEdge: false }],
    ));
  }
  if (level === 'province' && !compact) return placeDesktopProvinceLabels(measured, viewport, projectPoint, controls);
  return placeAnchoredLabels(measured, viewport, projectPoint);
}

export function mapLabelLayer(position: LabelPosition) {
  return position.pin ? 1 : position.tailAngle !== undefined ? 2 : position.atEdge ? 3 : 4;
}
