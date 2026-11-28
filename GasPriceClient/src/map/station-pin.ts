import type { LabelRectangle } from './labels';
import type { Point } from './types';

const singlePin: number = require('./data/station-pin-single.svg');
const clusterPin: number = require('./data/station-cluster.svg');
const single = { image: singlePin, width: 40, height: 36, anchor: { x: 20, y: 34 } };
const cluster = { image: clusterPin, width: 34, height: 34, anchor: { x: 17, y: 17 } };

export const stationPin = (count: number) => count > 1 ? cluster : single;

export function stationPinOverlaps([x, y]: Point, count: number, cards: readonly LabelRectangle[]) {
  const { width, height, anchor } = stationPin(count);
  const centerX = x - anchor.x + width / 2;
  const centerY = y - anchor.y + height / 2;
  return cards.some(card => Math.abs(card.x - centerX) < (card.width + width) / 2 + 3 &&
    Math.abs(card.y - centerY) < (card.height + height) / 2 + 3);
}
