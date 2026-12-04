import { Asset } from 'expo-asset';

import { stationLogoAssets, stationLogoCrops } from '@/fuel/station-brands';

import { stationPinBadge, stationPinImage, stationPinLabel, stationPinLayers, stationPinLayout, stationPinLogo, stationPinSize } from './station-pin';
import type { StationMarker } from './stations';
import classes from './map-renderer.module.css';

export function createStationPin(station: StationMarker, highlighted: boolean, frontId?: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = classes.stationPin;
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
    image.width = stationPinSize.width;
    image.height = stationPinSize.height;
    return image;
  };
  if (layered) {
    for (const { x, y, angle, brand } of pins) {
      const layer = document.createElement('span');
      layer.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${stationPinSize.width}px;height:${stationPinSize.height}px;transform:rotate(${angle}deg)`;
      const image = pinImage(1);
      if (!brand) {
        layer.appendChild(image);
        button.appendChild(layer);
        continue;
      }
      const background = document.createElement('span');
      const { size, background: diameter } = stationPinLogo;
      background.style.cssText = `position:absolute;display:grid;place-items:center;left:${stationPinLabel.x - diameter / 2}px;top:${stationPinLabel.y - diameter / 2}px;width:${diameter}px;height:${diameter}px;border-radius:50%;background:white`;
      const mark = document.createElement('span');
      mark.className = classes.stationLogo;
      mark.style.width = `${size}px`;
      mark.style.height = `${size}px`;
      const logo = document.createElement('img');
      logo.src = Asset.fromModule(stationLogoAssets[brand.logo]).uri;
      logo.alt = '';
      logo.draggable = false;
      if (brand.logo === 'cleanfuel' || brand.logo === 'ecooil') {
        const crop = stationLogoCrops[brand.logo];
        logo.style.width = `${crop.width * size / 44}px`;
        logo.style.left = `${crop.left * size / 44}px`;
        logo.style.objectFit = 'fill';
      }
      mark.append(logo);
      background.append(mark);
      layer.append(image, background);
      button.append(layer);
    }
  } else {
    button.append(pinImage(station.count));
  }
  if (station.count > 1) {
    const count = document.createElement('span');
    count.className = layered ? classes.stationPinBadge : classes.stationPinCount;
    count.textContent = String(station.count);
    count.style.left = `${badge.x}px`;
    count.style.top = `${badge.y}px`;
    count.style.height = `${stationPinBadge.height}px`;
    if (layered && highlighted) count.style.backgroundColor = '#175DB4';
    button.append(count);
  }
}
