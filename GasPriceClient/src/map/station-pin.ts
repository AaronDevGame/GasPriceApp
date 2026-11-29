import type { LabelRectangle } from './labels';
import type { Point } from './types';

const singlePin: number = require('./data/station-pin-single.svg');
const pairPin: number = require('./data/station-pin-pair.svg');
const stackedPin: number = require('./data/station-pin-stacked.svg');

const selectedPins = [
  require('./data/station-pin-single-selected.svg') as number,
  require('./data/station-pin-pair-selected.svg') as number,
  require('./data/station-pin-stacked-selected.svg') as number,
];

export const stationPin = { width: 40, height: 36, anchor: { x: 20, y: 34 } };
export const stationPinLabel = { x: 20, y: 13 };

export function stationPinImage(count: number, selected = false) {
  if (selected) return selectedPins[Math.min(3, Math.max(1, count)) - 1];
  if (count >= 3) return stackedPin;
  return count === 2 ? pairPin : singlePin;
}

export function stationPinOverlaps([x, y]: Point, cards: readonly LabelRectangle[]) {
  const { width, height, anchor } = stationPin;
  const centerX = x - anchor.x + width / 2;
  const centerY = y - anchor.y + height / 2;
  return cards.some(card => Math.abs(card.x - centerX) < (card.width + width) / 2 + 3 &&
    Math.abs(card.y - centerY) < (card.height + height) / 2 + 3);
}
