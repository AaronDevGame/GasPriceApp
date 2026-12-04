import { Asset } from 'expo-asset';

import { createMapStationLogo } from './station-logo.web';
import { stationPinBadge, stationPinImage, stationPinLabel, stationPinLayers, stationPinLayout, stationPinLogo, stationPinSize } from './station-pin';
import type { StationMarker } from './stations';

export function createStationPin(station: StationMarker, highlighted: boolean, frontId?: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.style.cssText = 'appearance:none;position:absolute;top:0;left:0;border:0;background:none;padding:0;pointer-events:auto;cursor:pointer;';
  google.maps.OverlayView.preventMapHitsFrom(button);
  renderStationPin(button, station, highlighted, frontId);
  return button;
}

export function renderStationPin(button: HTMLButtonElement, station: StationMarker, highlighted: boolean, frontId?: string) {
  const layout = stationPinLayout(station);
  const { width, height, badge } = layout;
  const pins = stationPinLayers(layout, frontId);
  button.replaceChildren();
  button.style.width = `${width}px`;
  button.style.height = `${height}px`;
  button.style.zIndex = highlighted ? '3' : station.pinPoint ? '2' : '1';
  button.setAttribute('aria-pressed', String(highlighted));
  const layered = pins.length > 0;
  const pinImage = (count: number) => {
    const image = document.createElement('img');
    image.src = Asset.fromModule(stationPinImage(count, highlighted)).uri;
    image.alt = '';
    image.draggable = false;
    image.style.pointerEvents = 'none';
    image.width = stationPinSize.width;
    image.height = stationPinSize.height;
    return image;
  };
  if (layered) {
    for (const { x, y, angle, brand } of pins) {
      const layer = document.createElement('span');
      layer.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${stationPinSize.width}px;height:${stationPinSize.height}px;transform:rotate(${angle}deg);pointer-events:none;`;
      const image = pinImage(1);
      if (!brand) {
        layer.appendChild(image);
        button.appendChild(layer);
        continue;
      }
      const background = document.createElement('span');
      const { size, background: diameter } = stationPinLogo;
      background.style.cssText = `position:absolute;display:grid;place-items:center;left:${stationPinLabel.x - diameter / 2}px;top:${stationPinLabel.y - diameter / 2}px;width:${diameter}px;height:${diameter}px;border-radius:50%;background:white`;
      background.append(createMapStationLogo(brand.logo, size, true));
      layer.append(image, background);
      button.append(layer);
    }
  } else {
    button.append(pinImage(station.count));
  }
  if (station.count > 1) {
    const count = document.createElement('span');
    count.style.cssText = 'position:absolute;display:grid;place-items:center;transform:translateX(-50%);color:white;font:700 10px/1 system-ui,sans-serif;pointer-events:none;';
    if (layered) count.style.cssText += 'box-sizing:border-box;min-width:14px;padding:0 3px;border:1px solid white;border-radius:999px;background:#34383f;';
    count.textContent = String(station.count);
    count.style.left = `${badge.x}px`;
    count.style.top = `${badge.y}px`;
    count.style.height = `${stationPinBadge.height}px`;
    if (layered && highlighted) count.style.backgroundColor = '#175DB4';
    button.append(count);
  }
}
