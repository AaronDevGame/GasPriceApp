import { Asset } from 'expo-asset';

import { stationLogoAssets, stationLogoCrops } from '@/fuel/station-brands';

import { stationPinBadge, stationPinImage, stationPinLabel, stationPinLayout, stationPinLogo, stationPinSize } from './station-pin';
import type { StationMarker } from './stations';
import classes from './map-renderer.module.css';

export function createStationPin(station: StationMarker, highlighted: boolean) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = classes.stationPin;
  google.maps.OverlayView.preventMapHitsFrom(button);
  renderStationPin(button, station, highlighted);
  return button;
}

export function renderStationPin(button: HTMLButtonElement, station: StationMarker, highlighted: boolean) {
  const { width, height, anchor, pins } = stationPinLayout(station);
  button.replaceChildren();
  button.style.width = `${width}px`;
  button.style.height = `${height}px`;
  button.style.zIndex = highlighted ? '2' : '1';
  button.setAttribute('aria-pressed', String(highlighted));
  const front = pins.at(-1);
  const pinImage = (count: number) => {
    const image = document.createElement('img');
    image.src = Asset.fromModule(stationPinImage(count, highlighted)).uri;
    image.alt = '';
    image.draggable = false;
    image.width = stationPinSize.width;
    image.height = stationPinSize.height;
    return image;
  };
  if (front) {
    for (const { x, y, angle, brand } of pins) {
      const layer = document.createElement('span');
      layer.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${stationPinSize.width}px;height:${stationPinSize.height}px;transform:rotate(${angle}deg)`;
      const background = document.createElement('span');
      const { size, background: diameter } = stationPinLogo;
      background.style.cssText = `position:absolute;display:grid;place-items:center;left:${stationPinLabel.x - diameter / 2}px;top:${stationPinLabel.y - diameter / 2}px;width:${diameter}px;height:${diameter}px;border-radius:50%;background:white`;
      const mark = document.createElement('span');
      mark.style.cssText = `position:relative;display:block;overflow:hidden;width:${size}px;height:${size}px`;
      const logo = document.createElement('img');
      logo.src = Asset.fromModule(stationLogoAssets[brand.logo]).uri;
      logo.alt = '';
      logo.draggable = false;
      logo.style.cssText = `position:absolute;width:${size}px;height:${size}px;left:0;top:0;object-fit:contain`;
      if (brand.logo === 'cleanfuel' || brand.logo === 'ecooil') {
        const crop = stationLogoCrops[brand.logo];
        logo.style.width = `${crop.width * size / 44}px`;
        logo.style.left = `${crop.left * size / 44}px`;
        logo.style.objectFit = 'fill';
      }
      mark.append(logo);
      background.append(mark);
      layer.append(pinImage(1), background);
      button.append(layer);
    }
  } else {
    button.append(pinImage(station.count));
  }
  if (station.count > 1) {
    const count = document.createElement('span');
    count.className = front ? classes.stationPinBadge : classes.stationPinCount;
    count.textContent = String(station.count);
    count.style.left = `${anchor.x + (front ? stationPinBadge.offsetX : 0)}px`;
    count.style.top = `${front ? front.y + stationPinBadge.top : stationPinLabel.y - 7}px`;
    count.style.height = `${stationPinBadge.height}px`;
    if (front && highlighted) count.style.backgroundColor = '#175DB4';
    button.append(count);
  }
}
