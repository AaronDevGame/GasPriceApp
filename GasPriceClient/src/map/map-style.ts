const selectedArea = { stroke: '#FF8A3D', fill: '#FF8A3D', strokeWidth: 1.75 };

export const fuelMapAreas = {
  selected: { ...selectedArea, opacity: 0.12 },
  outline: { ...selectedArea, opacity: 0 },
  drilling: { ...selectedArea, opacity: 0.28 },
  neutral: { stroke: '#65778E', fill: '#526176', opacity: 0.06, strokeWidth: 1 },
};

function basemap(palette: {
  land: string; developed: string; water: string; park: string; label: string; boundary: string;
  street: string; arterial: string; highway: string; roadEdge: string;
}) {
  return {
    background: palette.land,
    styles: [
      { elementType: 'geometry', stylers: [{ color: palette.land }] },
      { elementType: 'labels.text.fill', stylers: [{ color: palette.label }] },
      { elementType: 'labels.text.stroke', stylers: [{ color: palette.land }] },
      { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: palette.boundary }] },
      { featureType: 'landscape.man_made', elementType: 'geometry.fill', stylers: [{ color: palette.developed }] },
      { featureType: 'poi', stylers: [{ visibility: 'off' }] },
      { featureType: 'poi.park', elementType: 'geometry', stylers: [{ visibility: 'on' }, { color: palette.park }] },
      { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: palette.street }] },
      { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: palette.roadEdge }] },
      { featureType: 'road.arterial', elementType: 'geometry.fill', stylers: [{ color: palette.arterial }] },
      { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: palette.highway }] },
      { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
      { featureType: 'transit', stylers: [{ visibility: 'off' }] },
      { featureType: 'water', elementType: 'geometry', stylers: [{ color: palette.water }] },
    ],
  };
}

const light = basemap({
  land: '#F5F0E3', developed: '#F0EADC', water: '#85CCE0', park: '#B3D698', label: '#335779', boundary: '#90A6B3',
  street: '#8FB5CC', arterial: '#6D99B5', highway: '#527E9F', roadEdge: '#FBF6E9',
});

const dark = basemap({
  land: '#141E2D', developed: '#1A2738', water: '#1B4E58', park: '#265044', label: '#ADC3D7', boundary: '#486279',
  street: '#466681', arterial: '#6288A5', highway: '#7FA6BF', roadEdge: '#122032',
});

export function fuelMapTheme(preference: string | null | undefined) {
  return preference === 'dark' ? dark : light;
}
