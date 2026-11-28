import type { Coordinates } from './api';
import { LocationError, type LocationPermission } from './location-error';

export async function requestLocation(prompt = true, onPermission?: (state: LocationPermission) => void): Promise<Coordinates | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) throw new LocationError('unsupported');
  if (globalThis.isSecureContext === false) throw new LocationError('insecure');
  if (!prompt) {
    // Some browsers cannot query geolocation permission. Wait for a tap in that case.
    const permission = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => undefined);
    onPermission?.(permission?.state === 'denied' ? 'blocked' : permission?.state ?? 'prompt');
    if (permission?.state !== 'granted') return null;
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      position => {
        onPermission?.('granted');
        resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      },
      error => {
        if (error.code === error.PERMISSION_DENIED) {
          onPermission?.('blocked');
          resolve(null);
        }
        else reject(new LocationError(error.code === error.TIMEOUT ? 'timeout' : 'unavailable'));
      },
      { enableHighAccuracy: false, timeout: 20000, maximumAge: 60000 },
    );
  });
}
