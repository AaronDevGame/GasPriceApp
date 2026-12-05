import type { DoePreviousPrice } from '@/fuel/api';

import type { DrivingRoute, RankedRoutes } from './driving-route';
import type { MapDrillDown } from './hierarchy';
import type { StationPricing } from './station-prices';
import type { StationExpansion, StationMarker } from './stations';

export type Bounds = [number, number, number, number]; // west, south, east, north
export type Point = [number, number]; // longitude, latitude
export type City = {
  id: string; name: string; level: 'City' | 'Mun'; cityClass: string | null;
  regionId: string; regionName: string; provinceId: string | null; groupId: string; groupName: string;
  bbox: Bounds; labelPoint: Point; fileId: string;
};
export type GeographicIndex = {
  version: string; countryCode: 'PH'; defaultCityId: string; bbox: Bounds;
  attribution: string; licenseUrl: string;
  cities: City[]; files: { id: string; bbox: Bounds; cityIds: string[] }[];
};
export type PolygonGeometry = { type: 'Polygon'; coordinates: Point[][] } |
  { type: 'MultiPolygon'; coordinates: Point[][][] };
export type Feature = { type: 'Feature'; id: string; properties: { cityId: string } | { areaId: string }; geometry: PolygonGeometry };
export type BoundaryFile = { type: 'FeatureCollection'; features: Feature[] };
export type PriceRange = { minPrice: number; maxPrice: number; currency: 'PHP'; unit: 'liter' };
export type CompanyPrice = {
  oilCompany: string; fuelGrade: string; minPricePerLiter: number; maxPricePerLiter: number;
};
export type CityPrices = {
  cityId: string; scope: 'city'; status: 'available' | 'partial' | 'unavailable'; gasolineGrade: 'RON 91';
  gasoline: PriceRange | null; diesel: PriceRange | null; expiresAtUtc: string;
  gasoline95?: PriceRange | null;
  priceKind?: 'doe_reported' | 'estimated' | 'unavailable'; isOutdated?: boolean;
  weekStart?: string | null; weekEnd?: string | null; asOf?: string | null;
  monitoringEnd?: string | null;
  sourceUrls?: string[]; reportedGasoline?: PriceRange | null; reportedDiesel?: PriceRange | null;
  reportedGasoline95?: PriceRange | null;
  estimatedCompanyPrices?: (CompanyPrice & { previousPrice?: DoePreviousPrice })[];
  adjustments?: { fuel: string; oilCompany: string | null; effectiveDate: string; effectiveAtUtc: string;
    changePerLiter: number; sourceUrls: string[] }[];
};
export type PriceFeed = {
  boundaryVersion: string; gasolineGrade: 'RON 91'; dieselGrade: 'DIESEL'; generatedAtUtc: string;
  expiresAtUtc: string; items: CityPrices[];
};
export type Viewport = { bounds: Bounds; zoom: number; width: number; height: number };
export type MapSnapshot = {
  index: GeographicIndex | null; cities: City[]; features: Feature[];
  prices: ReadonlyMap<string, CityPrices>; pendingPriceIds: ReadonlySet<string>; viewport: Viewport | null;
  drillDown?: MapDrillDown;
  loading: boolean; detail: boolean; error: string | null;
};
export type LocationFocus = { center: Point; zoom: number; areaBounds?: Bounds; animate?: boolean };
export type ZoomFocus = { zoom: number; center?: Point; animate?: boolean };
export type MapRendererProps = {
  metroBounds?: Bounds;
  locationControlWidth: number;
  showsTraffic: boolean;
  hideAreaBoundaries?: boolean;
  areaZooming?: boolean;
  outlineOnlySelection?: boolean;
  selectionOutline?: Feature;
  zoomFocus?: ZoomFocus | null;
  locationFocus?: LocationFocus | null;
  userPoint?: Point | null;
  route?: DrivingRoute;
  rankedRoutes?: RankedRoutes;
  stationPricing?: StationPricing;
  stationExpansion?: StationExpansion;
  onStationPinPress(station: StationMarker, viewport: Viewport): void;
  onCameraGesture?(): void;
  onAreaPress(id: string): void;
  snapshot: MapSnapshot; selected: string | null; focusBounds?: Bounds | null; active?: boolean;
  onMove(viewport?: Viewport): void; onIdle(viewport: Viewport, focus?: ZoomFocus | null): void; onSelect(id: string): void;
};
