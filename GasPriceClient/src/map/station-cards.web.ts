import { stationMapBrand } from '@/fuel/station-brands';

import { mapLabelFontWeight, mapLabelFuelColors } from './labels';
import { cityCardInset } from './mobile-city-labels';
import { placeStationCards } from './station-card-layout';
import { createMapStationLogo } from './station-logo.web';
import { stationCard, stationCardContentKey, stationHasCard, type StationCard, type StationPricing } from './station-prices';
import { isSelectedStation, type StationMarker } from './stations';
import type { Point, Viewport } from './types';

export type StationCardFrame = {
  root: HTMLElement;
  viewport: Viewport;
  projectPoint(point: Point): Point | null;
  origin: Point;
  userPosition?: Point | null;
};

function createCard(card: StationCard, open: StationPricing['open']) {
  const element = document.createElement('button');
  element.style.cssText = 'appearance:none;width:max-content;position:absolute;top:0;left:0;box-sizing:border-box;' +
    'padding:4px 6px;border:1px solid #65778e;border-radius:9px;background:#101419;color:#f0f4fa;' +
    `font:${mapLabelFontWeight.regular} 11px/14px system-ui,sans-serif;text-align:left;pointer-events:auto;cursor:pointer;`;
  element.title = card.names.join(' · ');
  element.type = 'button';
  element.addEventListener('click', () => open(card.station));
  google.maps.OverlayView.preventMapHitsFrom(element);
  for (const { id, name } of card.station.members ?? [card.station]) {
    const heading = document.createElement('span');
    heading.style.cssText = 'display:flex;align-items:center;gap:5px;';
    const logo = stationMapBrand(name, id)?.logo;
    if (logo) heading.appendChild(createMapStationLogo(logo, 14));
    const label = document.createElement('span');
    label.style.cssText = `display:block;overflow-wrap:anywhere;min-width:0;font-weight:${mapLabelFontWeight.name};`;
    label.textContent = name;
    heading.appendChild(label);
    element.appendChild(heading);
  }
  if (card.status) {
    const status = document.createElement('span');
    status.style.cssText = 'display:block;overflow-wrap:anywhere;color:#b3c0d0;font-size:10px;';
    status.textContent = card.status;
    element.appendChild(status);
  }
  if (card.rows.length) {
    const prices = document.createElement('span');
    prices.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:center;gap:2px 8px;font-variant-numeric:tabular-nums;';
    for (const { label, price, fuel } of card.rows) {
      const column = document.createElement('span');
      column.style.cssText = 'display:flex;flex-direction:column;align-items:center;white-space:nowrap;';
      const grade = document.createElement('span');
      grade.textContent = label;
      grade.style.color = mapLabelFuelColors[fuel];
      const value = document.createElement('span');
      value.textContent = price;
      value.style.fontWeight = mapLabelFontWeight.price;
      column.append(grade, value);
      prices.appendChild(column);
    }
    element.appendChild(prices);
  }
  return element;
}

export function createStationCards() {
  const entries = new Map<string, { card: StationCard; contentKey: string; element: HTMLButtonElement; measured?: { mapWidth: number; width: number; height: number } }>();
  let data: StationPricing | undefined;
  let positions: ReturnType<typeof placeStationCards> | undefined;
  return ({ root, viewport, projectPoint, origin, userPosition }: StationCardFrame,
    stations: readonly StationMarker[], pricing: StationPricing | undefined) => {
    if (!pricing) {
      for (const { element } of entries.values()) element.remove();
      entries.clear();
      data = undefined;
      positions = undefined;
      return false;
    }
    const maxWidth = Math.max(0, viewport.width - 2 * cityCardInset);
    const contentChanged = data?.source !== pricing.source || data?.lookup !== pricing.lookup ||
      data?.priceFor !== pricing.priceFor;
    data = pricing;
    const remaining = new Set(entries.keys());
    for (const station of stations) {
      if (!stationHasCard(station)) continue;
      remaining.delete(station.id);
      const previous = entries.get(station.id);
      if (previous?.card.station === station && (station.count > 1 || !contentChanged)) continue;
      const card = stationCard(station, pricing);
      const contentKey = stationCardContentKey(card);
      if (previous?.card.station === station && previous.contentKey === contentKey) continue;
      previous?.element.remove();
      const element = createCard(card, station => data?.open(station));
      root.appendChild(element);
      entries.set(station.id, { card, contentKey, element });
    }
    for (const id of remaining) {
      entries.get(id)?.element.remove();
      entries.delete(id);
    }
    const pending = [...entries.values()].filter(entry => entry.measured?.mapWidth !== viewport.width);
    for (const { element } of pending) {
      element.hidden = false;
      element.style.maxWidth = `${maxWidth}px`;
    }
    for (const entry of pending) {
      const { width, height } = entry.element.getBoundingClientRect();
      entry.measured = { mapWidth: viewport.width, width: Math.ceil(width), height: Math.ceil(height) };
    }
    const sizes = new Map<string, { width: number; height: number }>();
    for (const [id, { measured }] of entries) {
      if (measured) sizes.set(id, measured);
    }
    positions = placeStationCards([...entries.values()].map(({ card }) => card), stations, viewport, sizes, projectPoint,
      userPosition, positions, pricing.selection);
    let visible = false;
    for (const [id, { card, element }] of entries) {
      const position = positions.get(id);
      element.hidden = !position?.visible;
      const selected = isSelectedStation(card.station, pricing.selection);
      element.style.zIndex = selected ? '1' : '';
      element.style.borderColor = selected ? '#ff8a3d' : '#65778e';
      element.setAttribute('aria-pressed', String(selected));
      if (!position?.visible) continue;
      visible = true;
      element.style.transform = `translate3d(${origin[0] + position.x - position.width / 2}px, ${origin[1] + position.y - position.height / 2}px, 0)`;
    }
    return visible;
  };
}
