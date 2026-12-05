import { AREA_FIT_PADDING, boundsCenter, cameraCenter, fitZoom, intersects, midpoint, MAX_ZOOM, OVERVIEW_PADDING, OVERVIEW_ZOOM_OFFSET, project, STATION_STREET_ZOOM, world } from './geometry';
import type { Bounds, City, CityPrices, GeographicIndex, LocationFocus, MapSnapshot, Point, PriceRange, Viewport } from './types';

export type MapLevel = 'country' | 'island' | 'region' | 'province' | 'city';
export type MapDrillDown = { parentId?: string; parentLevel: MapLevel; parentZoom: number; level: MapLevel; zoom: number; cityFocused?: boolean };
export type MapArea = { id: string; name: string; bbox: Bounds; labelPoint: [number, number]; members: City[] };
export const levelNames: Record<MapLevel, string> = {
  country: 'Nationwide', island: 'Island groups', region: 'Regions', province: 'Provinces', city: 'Cities / municipalities',
};
export const mapLevelButtons: { level: MapLevel; label: string }[] = [
  { level: 'country', label: 'Nationwide' }, { level: 'island', label: 'Island groups' },
  { level: 'region', label: 'Regions' }, { level: 'province', label: 'Provinces' }, { level: 'city', label: 'Cities' },
];
export const nextMapLevel = (level: MapLevel) =>
  mapLevelButtons[mapLevelButtons.findIndex(item => item.level === level) + 1]?.level;
const CITY_LEVEL_OFFSET = 5;
const minimumCityZoom = 10;
const maximumProvinceBrowseZoom = 11;
const nationwideDrillZoomStep = 0.35;
const luzonRegionCamera = { center: [121.68, 14.35] as Point, zoom: 6.2 };
const overviewZoom = (index: GeographicIndex, width: number, height: number) => fitZoom(index.bbox, width, height, 35);
// Aim inside each existing zoom band so button navigation and manual zoom agree.
export function zoomForLevel(index: GeographicIndex, viewport: Pick<Viewport, 'width' | 'height'>, level: MapLevel) {
  const offsets: Record<MapLevel, number> = { country: 0.15, island: 1.375, region: 2.75, province: 4.25, city: 5.75 };
  const zoom = Math.min(MAX_ZOOM, overviewZoom(index, viewport.width, viewport.height) + offsets[level]);
  return level === 'city' ? Math.max(minimumCityZoom, zoom) : zoom;
}
export function cityBrowseCamera(index: GeographicIndex, viewport: Viewport) {
  const center = boundsCenter(viewport.bounds);
  // Match map providers that support only whole zoom levels.
  const zoom = Math.round(zoomForLevel(index, viewport, 'city'));
  return { center: cityBrowseCenter(index.cities, center, zoom, viewport), zoom };
}
function cityBrowseCenter(cities: City[], center: Point, zoom: number, viewport: Pick<Viewport, 'width' | 'height'>) {
  const [centerX, centerY] = world(center);
  const scale = 256 * 2 ** zoom;
  let nearest = center;
  let distance = Infinity;
  for (const city of cities) {
    const point = fuelCardPointOverride(city) ?? city.labelPoint;
    const [x, y] = world(point);
    const dx = Math.abs(x - centerX) * scale;
    const dy = Math.abs(y - centerY) * scale;
    // Leave room for a readable card around its anchor.
    if (dx < viewport.width / 3 && dy < viewport.height / 3) return center;
    const candidateDistance = Math.hypot(dx, dy);
    if (candidateDistance < distance) {
      nearest = point;
      distance = candidateDistance;
    }
  }
  return nearest;
}
export function areaCamera(area: Pick<MapArea, 'id' | 'bbox'>, viewport: Pick<Viewport, 'width' | 'height' | 'zoom'>, parentLevel: MapLevel) {
  if (area.id === 'island:Luzon') return luzonRegionCamera;
  const center = boundsCenter(area.bbox);
  const fittedZoom = fitZoom(area.bbox, viewport.width, viewport.height, AREA_FIT_PADDING);
  if (parentLevel === 'province') {
    return { center, zoom: Math.min(maximumProvinceBrowseZoom, fittedZoom) };
  }
  // Move closer from Nationwide while keeping the island groups in view.
  const zoom = parentLevel === 'country' ? Math.min(MAX_ZOOM, Math.max(fittedZoom, viewport.zoom + nationwideDrillZoomStep)) : fittedZoom;
  return { center, zoom };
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
    zoom: Math.max(minimumCityZoom, fitZoom(metroBounds, width, height, AREA_FIT_PADDING),
      Math.min(MAX_ZOOM, overviewZoom(index, width, height) + CITY_LEVEL_OFFSET + 0.15)),
  } : {
    center: cameraCenter(index.bbox),
    zoom: fitZoom(index.bbox, width, height, OVERVIEW_PADDING) + OVERVIEW_ZOOM_OFFSET,
  };
}
// Relative to the national fit so the hierarchy also works on narrow phone screens.
export function mapLevel(index: GeographicIndex, viewport: Viewport, drillDown?: MapDrillDown): MapLevel {
  const overview = overviewZoom(index, viewport.width, viewport.height);
  // Use the fitted zoom as the center of the requested level's band. Areas at the
  // same administrative level can have very different sizes.
  const delta = drillDown
    ? viewport.zoom - drillDown.zoom + zoomForLevel(index, viewport, drillDown.level) - overview
    : viewport.zoom - overview;
  if (drillDown?.parentLevel === 'country' && delta < 2) {
    // The small zoom into Islands must leave room to return to Nationwide at the starting zoom.
    const returnZoom = Math.min(overview + 0.75, (drillDown.parentZoom + drillDown.zoom) / 2);
    return viewport.zoom < returnZoom ? 'country' : 'island';
  }
  if (delta < 0.75) return 'country';
  if (delta < 2) return 'island';
  if (delta < 3.5) return 'region';
  // An explicit Cities view can start below the normal threshold on small maps.
  const cityZoom = drillDown?.level === 'city' && drillDown.zoom < minimumCityZoom ? drillDown.zoom - 0.25 : minimumCityZoom;
  return delta < CITY_LEVEL_OFFSET || viewport.zoom < cityZoom ? 'province' : 'city';
}
export function showMapStations(index: GeographicIndex, viewport: Viewport, drillDown?: MapDrillDown) {
  // Give users room to pick a city at the province browse zoom before adding station pins.
  const choosingCity = drillDown?.level === 'city' && !drillDown.cityFocused && viewport.zoom < drillDown.zoom + 0.5;
  return !choosingCity && mapLevel(index, viewport, drillDown) === 'city';
}
export function showMapStationCards(index: GeographicIndex, viewport: Viewport, drillDown?: MapDrillDown) {
  return viewport.zoom >= STATION_STREET_ZOOM && showMapStations(index, viewport, drillDown);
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
  if (level === 'province' && city.provinceId) {
    const name = city.groupName.trim();
    return [`province:${city.provinceId}`, /\bprovince\b/i.test(name) ? name : `${name} Province`];
  }
  return [city.id, city.name.trim() || city.groupName];
}
export function mapAreas(index: GeographicIndex, level: MapLevel): MapArea[] {
  const areas = new Map<string, MapArea>();
  for (const city of index.cities) {
    if (level === 'province' && !city.provinceId) continue;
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
const provinceBrowseId = (city: City) => `province:${city.provinceId ?? city.groupId}`;

export function provinceBrowseBounds(index: GeographicIndex, province: MapArea): Bounds {
  return index.cities.filter(city => provinceBrowseId(city) === province.id).reduce<Bounds>((bounds, city) => [
    Math.min(bounds[0], city.bbox[0]), Math.min(bounds[1], city.bbox[1]),
    Math.max(bounds[2], city.bbox[2]), Math.max(bounds[3], city.bbox[3]),
  ], province.bbox);
}

export function viewportAreas(index: GeographicIndex, viewport: Viewport, drillDown?: MapDrillDown) {
  const level = mapLevel(index, viewport, drillDown);
  if (!drillDown?.parentId || mapLevelButtons.findIndex(item => item.level === level) <=
    mapLevelButtons.findIndex(item => item.level === drillDown.parentLevel)) return mapAreas(index, level);
  return mapAreas(index, level).filter(area => {
    const city = area.members[0];
    // Province browse includes geographically grouped cities, while province prices use administrative members.
    if (drillDown.parentLevel === 'province') return provinceBrowseId(city) === drillDown.parentId;
    return areaIdentity(city, drillDown.parentLevel)[0] === drillDown.parentId;
  });
}
export function visibleAreas(index: GeographicIndex, viewport: Viewport, drillDown?: MapDrillDown) {
  return viewportAreas(index, viewport, drillDown).filter(area => intersects(area.bbox, viewport.bounds));
}
export const fuelCardEdgeIndicatorsEnabled = false;
export const maxOffscreenCardDistance = 96;
// Cavite City's packaged representative point is on Corregidor. Label its urban peninsula.
const caviteCityLabelPoint: Point = [120.898, 14.481];
export const fuelCardPointOverride = (area: Pick<MapArea, 'id'>) => area.id === '0402105000' ? caviteCityLabelPoint : undefined;
export function fuelCardAreas(index: GeographicIndex, viewport: Viewport, drillDown?: MapDrillDown) {
  // Keep partially visible cards, plus extra candidates when edge indicators are enabled.
  // The vertical allowance also covers wrapped text in short map layouts.
  const edgeAllowance = fuelCardEdgeIndicatorsEnabled ? maxOffscreenCardDistance : 0;
  const horizontal = viewport.width / 2 + edgeAllowance;
  const vertical = Math.max(96, viewport.height / 2) + edgeAllowance;
  return viewportAreas(index, viewport, drillDown).filter(area => {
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
