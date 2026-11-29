import * as Location from 'expo-location';
import type { Coordinates } from './api';
import type { LocationPermission, LocationRequestMode } from './location-error';

export async function requestLocation(prompt: LocationRequestMode = true, onPermission?: (state: LocationPermission) => void): Promise<Coordinates | null> {
  const permission = await (prompt === true ? Location.requestForegroundPermissionsAsync() : Location.getForegroundPermissionsAsync());
  onPermission?.(permission.granted ? 'granted' : permission.status === 'undetermined' && permission.canAskAgain ? 'prompt' : 'blocked');
  if (!permission.granted) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const position = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Location timed out')), 20000); }),
  ]).finally(() => clearTimeout(timer));
  return { latitude: position.coords.latitude, longitude: position.coords.longitude };
}
