import { Asset } from 'expo-asset';

import { stationLogoAssets, stationLogoCrops, stationMapBrand } from '@/fuel/station-brands';

import { mapLabelFuelColors } from './labels';
import { cityCardInset } from './mobile-city-labels';
import { placeStationCards } from './station-card-layout';
import { stationCard, stationCardContentKey, stationHasCard, stationPairMinWidth, type StationCard, type StationPricing } from './station-prices';
import { isSelectedStation, type StationMarker } from './stations';
import type { Point, Viewport } from './types';
import classes from './map-renderer.module.css';

export type StationCardFrame = {
  root: HTMLElement;
  viewport: Viewport;
  projectPoint(point: Point): Point | null;
  origin: Point;
  userPosition?: Point | null;
};

function createCard(card: StationCard, open: StationPricing['open']) {
  const element = document.createElement(card.interactive ? 'button' : 'div');
  element.className = classes.stationCard;
  element.title = card.names.join(' · ');
  if (element instanceof HTMLButtonElement) {
    element.type = 'button';
    element.addEventListener('click', () => open(card.station));
    google.maps.OverlayView.preventMapHitsFrom(element);
  }
  const { pair } = card;
  if (pair?.heading) {
    element.classList.toggle(classes.stationPairCompact, true);
    const title = document.createElement('span');
    title.textContent = pair.heading;
    title.style.color = mapLabelFuelColors.gasoline;
    element.appendChild(title);
  } else if (pair) {
    const headings = document.createElement('span');
    headings.className = classes.stationPairRow;
    headings.appendChild(document.createElement('span'));
    for (const { label, fuel } of pair.columns) {
      const title = document.createElement('span');
      title.textContent = label;
      title.style.color = mapLabelFuelColors[fuel];
      headings.appendChild(title);
    }
    element.appendChild(headings);
  }
  const members = card.station.members ?? [card.station];
  for (const [index, { id, name }] of members.entries()) {
    const heading = document.createElement('span');
    heading.className = classes.stationHeading;
    const logo = stationMapBrand(name, id)?.logo;
    if (logo) {
      const mark = document.createElement('span');
      mark.className = classes.stationLogo;
      const image = document.createElement('img');
      image.src = Asset.fromModule(stationLogoAssets[logo]).uri;
      image.alt = '';
      if (logo === 'cleanfuel' || logo === 'ecooil') {
        const crop = stationLogoCrops[logo];
        image.style.width = `${crop.width * 14 / 44}px`;
        image.style.left = `${crop.left * 14 / 44}px`;
        image.style.objectFit = 'fill';
      }
      mark.appendChild(image);
      heading.appendChild(mark);
    }
    const label = document.createElement('span');
    label.className = classes.stationName;
    label.textContent = name;
    heading.appendChild(label);
    if (pair) {
      const row = document.createElement('span');
      row.className = classes.stationPairRow;
      row.appendChild(heading);
      for (const price of pair.prices[index]) {
        const value = document.createElement('strong');
        value.textContent = price;
        row.appendChild(value);
      }
      element.appendChild(row);
    } else {
      element.appendChild(heading);
    }
  }
  if (card.status) {
    const status = document.createElement('span');
    status.className = classes.stationStatus;
    status.textContent = card.status;
    element.appendChild(status);
  }
  for (const { label, price, fuel } of card.rows ?? []) {
    const row = document.createElement('span');
    row.className = classes.stationPriceRow;
    const grade = document.createElement('span');
    grade.textContent = label;
    grade.style.color = mapLabelFuelColors[fuel];
    const value = document.createElement('strong');
    value.textContent = price;
    row.append(grade, value);
    element.appendChild(row);
  }
  return element;
}

export function createStationCards() {
  const entries = new Map<string, { card: StationCard; contentKey: string; element: HTMLElement; measured?: { mapWidth: number; width: number; height: number } }>();
  let data: StationPricing | undefined;
  let compactPair: boolean | undefined;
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
    const nextCompactPair = maxWidth < stationPairMinWidth;
    const contentChanged = data?.source !== pricing.source || data?.lookup !== pricing.lookup ||
      data?.priceFor !== pricing.priceFor || compactPair !== nextCompactPair;
    data = pricing;
    compactPair = nextCompactPair;
    const remaining = new Set(entries.keys());
    for (const station of stations) {
      if (!stationHasCard(station)) continue;
      remaining.delete(station.id);
      const previous = entries.get(station.id);
      if (previous?.card.station === station && !contentChanged) continue;
      const card = stationCard(station, pricing, compactPair);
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
      element.classList.toggle(classes.stationCardSelected, selected);
      if (element instanceof HTMLButtonElement) element.setAttribute('aria-pressed', String(selected));
      if (!position?.visible) continue;
      visible = true;
      element.style.transform = `translate3d(${origin[0] + position.x - position.width / 2}px, ${origin[1] + position.y - position.height / 2}px, 0)`;
    }
    return visible;
  };
}
