import { AREA_FIT_PADDING, boundsCenter, cameraCenter, fitZoom, intersects, midpoint, MAX_ZOOM, OVERVIEW_PADDING, OVERVIEW_ZOOM_OFFSET, project } from './geometry';
import type { Bounds, City, CityPrices, GeographicIndex, LocationFocus, MapSnapshot, Point, PriceRange, Viewport } from './types';

export type MapLevel = 'country' | 'island' | 'region' | 'province' | 'city';
export type MapArea = { id: string; name: string; bbox: Bounds; labelPoint: [number, number]; members: City[] };
export const levelNames: Record<MapLevel, string> = {
  country: 'Nationwide', island: 'Island groups', region: 'Regions', province: 'Provinces / independent cities', city: 'Cities / municipalities',
};
export const mapLevelButtons: { level: MapLevel; label: string }[] = [
  { level: 'country', label: 'Nationwide' }, { level: 'island', label: 'Island groups' },
  { level: 'region', label: 'Regions' }, { level: 'province', label: 'Provinces' }, { level: 'city', label: 'Cities' },
];
const CITY_LEVEL_OFFSET = 5;
const overviewZoom = (index: GeographicIndex, width: number, height: number) => fitZoom(index.bbox, width, height, 35);
// Aim inside each existing zoom band so button navigation and manual zoom agree.
export function zoomForLevel(index: GeographicIndex, viewport: Pick<Viewport, 'width' | 'height'>, level: MapLevel) {
  const offsets: Record<MapLevel, number> = { country: 0.15, island: 1.375, region: 2.75, province: 4.25, city: 5.75 };
  return Math.min(MAX_ZOOM, overviewZoom(index, viewport.width, viewport.height) + offsets[level]);
}
export function metroManilaBounds(index: GeographicIndex): Bounds | undefined {
  return mapAreas(index, 'region').find(area => area.id === 'region:1300000000')?.bbox;
}
export function defaultMapCamera(index: GeographicIndex, size: Pick<Viewport, 'width' | 'height'>, metroBounds?: Bounds, location?: LocationFocus | null) {
  const { width, height } = size;
  if (location) return {
    center: location.center,
    zoom: location.areaBounds && width && height ? fitZoom(location.areaBounds, width, height, AREA_FIT_PADDING) : location.zoom,
  };
  return metroBounds ? {
    center: boundsCenter(metroBounds),
    zoom: Math.max(fitZoom(metroBounds, width, height, AREA_FIT_PADDING), Math.min(MAX_ZOOM, overviewZoom(index, width, height) + CITY_LEVEL_OFFSET + 0.15)),
  } : {
    center: cameraCenter(index.bbox),
    zoom: fitZoom(index.bbox, width, height, OVERVIEW_PADDING) + OVERVIEW_ZOOM_OFFSET,
  };
}
// Relative to the national fit so the hierarchy also works on narrow phone screens.
export function mapLevel(index: GeographicIndex, viewport: Viewport): MapLevel {
  const delta = viewport.zoom - overviewZoom(index, viewport.width, viewport.height);
  return delta < 0.75 ? 'country' : delta < 2 ? 'island' : delta < 3.5 ? 'region' : delta < CITY_LEVEL_OFFSET ? 'province' : 'city';
}
export function areaIdentity(city: City, level: MapLevel): [string, string] {
  if (level === 'country') return ['country:PH', 'Philippines'];
  if (level === 'island') {
    const region = city.regionId.slice(0, 2);
    const name = ['06', '07', '08', '18'].includes(region) ? 'Visayas'
      : ['09', '10', '11', '12', '16', '19'].includes(region) ? 'Mindanao' : 'Luzon';
    return [`island:${name}`, name];
  }
  if (level === 'region') return [`region:${city.regionId}`, city.regionName];
  // Independent cities have no administrative province. Never assign their storage group as one.
  if (level === 'province' && city.provinceId) return [`province:${city.provinceId}`, city.groupName];
  return [city.id, city.name.trim() || city.groupName];
}
export function mapAreas(index: GeographicIndex, level: MapLevel): MapArea[] {
  const areas = new Map<string, MapArea>();
  for (const city of index.cities) {
    const [id, name] = areaIdentity(city, level);
    let area = areas.get(id);
    if (!area) {
      area = { id, name, bbox: [...city.bbox], labelPoint: city.labelPoint, members: [] };
      areas.set(id, area);
    }
    area.members.push(city);
    area.bbox = [Math.min(area.bbox[0], city.bbox[0]), Math.min(area.bbox[1], city.bbox[1]),
      Math.max(area.bbox[2], city.bbox[2]), Math.max(area.bbox[3], city.bbox[3])];
  }
  for (const area of areas.values()) if (area.members.length > 1) {
    area.labelPoint = area.id === 'country:PH' ? [122, 12.5] : area.id === 'island:Luzon' ? [121, 16]
      : area.id === 'island:Visayas' ? [123.3, 11.3] : area.id === 'island:Mindanao' ? [125, 7.5] : midpoint(area.bbox);
  }
  return [...areas.values()];
}
export function visibleAreas(index: GeographicIndex, viewport: Viewport) {
  return mapAreas(index, mapLevel(index, viewport)).filter(area => intersects(area.bbox, viewport.bounds));
}
export const fuelCardEdgeIndicatorsEnabled = false;
export const maxOffscreenCardDistance = 96;
// Cavite City's packaged representative point is on Corregidor. Label its urban peninsula.
const caviteCityLabelPoint: Point = [120.898, 14.481];
export const fuelCardPointOverride = (area: MapArea) => area.id === '0402105000' ? caviteCityLabelPoint : undefined;
export function fuelCardAreas(index: GeographicIndex, viewport: Viewport) {
  // Keep partially visible cards, plus extra candidates when edge indicators are enabled.
  // The vertical allowance also covers wrapped text in short map layouts.
  const edgeAllowance = fuelCardEdgeIndicatorsEnabled ? maxOffscreenCardDistance : 0;
  const horizontal = viewport.width / 2 + edgeAllowance;
  const vertical = Math.max(96, viewport.height / 2) + edgeAllowance;
  return mapAreas(index, mapLevel(index, viewport)).filter(area => {
    if (intersects(area.bbox, viewport.bounds)) return true;
    const [x, y] = project(fuelCardPointOverride(area) ?? area.labelPoint, viewport);
    return x >= -horizontal && x <= viewport.width + horizontal &&
      y >= -vertical && y <= viewport.height + vertical;
  });
}
export function areaPrices(area: MapArea, snapshot: Pick<MapSnapshot, 'prices'>) {
  const reports = area.members.map(city => snapshot.prices.get(city.id))
    .filter((price): price is CityPrices => !!price && Date.parse(price.expiresAtUtc) > Date.now());
  const range = (grade: 'gasoline' | 'diesel'): PriceRange | null => {
    const values = reports.flatMap(report => report[grade] ? [report[grade]!] : []);
    return values.length ? { minPrice: Math.min(...values.map(v => v.minPrice)), maxPrice: Math.max(...values.map(v => v.maxPrice)), currency: 'PHP', unit: 'liter' } : null;
  };
  const values = reports.filter(p => p.gasoline || p.diesel);
  return { gasoline: range('gasoline'), diesel: range('diesel'), reported: values.length,
    estimated: values.filter(p => p.priceKind === 'estimated').length,
    outdated: values.filter(p => p.isOutdated).length,
    report: area.members.length === 1 ? reports[0] : undefined,
    total: area.members.length, complete: reports.length === area.members.length };
}
