export const fuelMapBackground = '#1A2029';
const selectedArea = { stroke: '#FF8A3D', fill: '#FF8A3D', strokeWidth: 1.75 };

export const fuelMapAreas = {
  selected: { ...selectedArea, opacity: 0.12 },
  outline: { ...selectedArea, opacity: 0 },
  drilling: { ...selectedArea, opacity: 0.28 },
  neutral: { stroke: '#65778E', fill: '#526176', opacity: 0.06, strokeWidth: 1 },
};

export const fuelMapBaseStyle = [
  { elementType: 'geometry', stylers: [{ color: fuelMapBackground }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#C0CAD8' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: fuelMapBackground }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#526176' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry.fill', stylers: [{ color: '#202833' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ visibility: 'on' }, { color: '#263B36' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#343F4E' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#222A35' }] },
  { featureType: 'road.arterial', elementType: 'geometry.fill', stylers: [{ color: '#526176' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#65778E' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#223D52' }] },
];
