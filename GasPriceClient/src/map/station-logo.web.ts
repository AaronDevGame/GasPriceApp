import { Asset } from 'expo-asset';

import { stationLogoAssets, stationLogoCrops } from '@/fuel/station-brands';

export function createMapStationLogo(brand: keyof typeof stationLogoAssets, size: number, circular = false) {
  const frame = document.createElement('span');
  frame.style.cssText = `flex:none;position:relative;overflow:hidden;width:${size}px;height:${size}px;`;
  if (circular) frame.style.borderRadius = '50%';

  const image = document.createElement('img');
  image.src = Asset.fromModule(stationLogoAssets[brand]).uri;
  image.alt = '';
  image.draggable = false;
  image.width = size;
  image.height = size;
  image.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;max-width:none;object-fit:contain;';
  if (brand === 'cleanfuel' || brand === 'ecooil') {
    const crop = stationLogoCrops[brand];
    image.style.width = `${crop.width * size / 44}px`;
    image.style.left = `${crop.left * size / 44}px`;
    image.style.objectFit = 'fill';
  }
  frame.appendChild(image);
  return frame;
}
