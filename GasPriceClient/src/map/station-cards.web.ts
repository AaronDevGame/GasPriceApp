import { placeStationCards } from './station-card-layout';
import { stationCard, type StationCard, type StationPricing } from './station-prices';
import { isSelectedStation, type StationMarker } from './stations';
import type { Point, Viewport } from './types';
import classes from './map-renderer.module.css';

export type StationCardFrame = {
  root: HTMLElement;
  viewport: Viewport;
  projectPoint(point: Point): Point | null;
  origin: Point;
  userPosition?: Point | null;
  zoomControl: boolean;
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
  for (const name of card.names) {
    const heading = document.createElement('span');
    heading.className = classes.stationName;
    heading.textContent = name;
    element.appendChild(heading);
  }
  const status = document.createElement('span');
  status.className = classes.stationStatus;
  status.textContent = card.status;
  element.appendChild(status);
  for (const { label, price } of card.rows ?? []) {
    const row = document.createElement('span');
    row.className = classes.stationPriceRow;
    const grade = document.createElement('span');
    grade.textContent = label;
    const value = document.createElement('strong');
    value.textContent = price;
    row.append(grade, value);
    element.appendChild(row);
  }
  const tail = document.createElement('span');
  tail.className = classes.stationTail;
  tail.setAttribute('aria-hidden', 'true');
  element.appendChild(tail);
  element.style.width = `${card.width}px`;
  element.style.height = `${card.height}px`;
  return { element, tail };
}

export function createStationCards() {
  const entries = new Map<string, { card: StationCard; element: HTMLElement; tail: HTMLElement }>();
  let data: StationPricing | undefined;
  let positions: ReturnType<typeof placeStationCards> | undefined;
  return ({ root, viewport, projectPoint, origin, userPosition, zoomControl }: StationCardFrame,
    stations: Iterable<StationMarker>, pricing: StationPricing | undefined, locationControlWidth: number) => {
    if (!pricing || data?.source?.label !== pricing.source?.label || data?.lookup !== pricing.lookup) {
      for (const { element } of entries.values()) element.remove();
      entries.clear();
      if (!pricing) {
        data = undefined;
        positions = undefined;
        return;
      }
    }
    data = pricing;
    const remaining = new Set(entries.keys());
    for (const station of stations) {
      remaining.delete(station.id);
      const previous = entries.get(station.id);
      if (previous?.card.station === station) continue;
      previous?.element.remove();
      const card = stationCard(station, pricing);
      const { element, tail } = createCard(card, station => data?.open(station));
      root.appendChild(element);
      entries.set(station.id, { card, element, tail });
    }
    for (const id of remaining) {
      entries.get(id)?.element.remove();
      entries.delete(id);
    }
    positions = placeStationCards([...entries.values()].map(({ card }) => card), viewport, projectPoint,
      userPosition, locationControlWidth, zoomControl, positions, pricing.selection);
    for (const [id, { card, element, tail }] of entries) {
      const position = positions.get(id);
      element.hidden = !position;
      const selected = isSelectedStation(card.station, pricing.selection);
      element.classList.toggle(classes.stationCardSelected, selected);
      tail.hidden = selected;
      if (element instanceof HTMLButtonElement) element.setAttribute('aria-pressed', String(selected));
      if (!position) continue;
      const { x, y, length, angle } = position.tail;
      tail.style.left = `${x - length / 2}px`;
      tail.style.top = `${y - 4}px`;
      tail.style.width = `${length}px`;
      tail.style.transform = `rotate(${angle}rad)`;
      element.style.transform = `translate3d(${origin[0] + position.x - position.width / 2}px, ${origin[1] + position.y - position.height / 2}px, 0)`;
    }
  };
}
