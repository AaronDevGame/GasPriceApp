import classes from './map-renderer.module.css';
import { fuelMapAreas } from './map-style';

const tileSize = 10;

export function createAreaDots(map: google.maps.Map, paths: google.maps.LatLngLiteral[][], zooming: boolean) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = classes.areaDots;
  canvas.style.setProperty('--area-dots-opacity', zooming ? '0.8' : '0.6');
  const tile = document.createElement('canvas');
  tile.width = tile.height = tileSize * 2;
  const tileContext = tile.getContext('2d');
  if (!tileContext) return;

  tileContext.scale(2, 2);
  tileContext.fillStyle = fuelMapAreas.selected.fill;
  for (const [x, y] of [[1.25, 2.5], [6.25, 2.5], [3.75, 7.5], [8.75, 7.5]]) {
    tileContext.beginPath();
    tileContext.arc(x, y, 1, 0, 2 * Math.PI);
    tileContext.fill();
  }
  const context = canvas.getContext('2d');
  const dots = context?.createPattern(tile, 'repeat');
  if (!context || !dots) return;

  const host = map.getDiv();
  const drawPattern = (projection: google.maps.MapCanvasProjection, origin: google.maps.Point,
    width: number, height: number, scale: number) => {
    const fill = new Path2D();
    for (const ring of paths) {
      if (ring.length < 3) continue;
      const first = projection.fromLatLngToDivPixel(ring[0]);
      if (!first) continue;
      fill.moveTo(first.x - origin.x, first.y - origin.y);
      for (let i = 1; i < ring.length; i++) {
        const point = projection.fromLatLngToDivPixel(ring[i]);
        if (point) fill.lineTo(point.x - origin.x, point.y - origin.y);
      }
      fill.closePath();
    }
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, width, height);
    dots.setTransform(new DOMMatrix().translate(-origin.x % tileSize, -origin.y % tileSize).scale(0.5));
    context.fillStyle = dots;
    // The same opposite ring winding used by Maps keeps holes clear.
    context.fill(fill);
  };
  class AreaDots extends google.maps.OverlayView {
    onAdd() { this.getPanes()?.mapPane.appendChild(canvas); }

    draw() {
      const width = host.clientWidth, height = host.clientHeight;
      const projection = this.getProjection();
      if (!width || !height || !projection) return;
      const topLeft = projection.fromContainerPixelToLatLng(new google.maps.Point(0, 0));
      if (!topLeft) return;
      const origin = projection.fromLatLngToDivPixel(topLeft);
      if (!origin) return;

      const scale = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvas.style.left = `${origin.x}px`;
      canvas.style.top = `${origin.y}px`;

      drawPattern(projection, origin, width, height, scale);
    }

    onRemove() { canvas.remove(); }
  }
  const overlay = new AreaDots();
  overlay.setMap(map);
  return overlay;
}
