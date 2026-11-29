import type { Coordinates } from './api';
import { LocationError, type LocationPermission, type LocationRequestMode } from './location-error';

const startupLocationKey = 'gaspriceapp.location-startup-attempted';
let startupAttempted = false;

async function browserPermission() {
  try {
    return (await navigator.permissions?.query({ name: 'geolocation' }))?.state;
  } catch {
    return undefined;
  }
}

function claimStartupPrompt() {
  if (startupAttempted) return false;
  startupAttempted = true;
  try {
    if (localStorage.getItem(startupLocationKey) || localStorage.getItem('gaspriceapp.location-welcome-seen')) return false;
    localStorage.setItem(startupLocationKey, '1');
  } catch { /* Remember the attempt in memory when browser storage is unavailable. */ }
  return true;
}

export async function requestLocation(prompt: LocationRequestMode = true, onPermission?: (state: LocationPermission) => void): Promise<Coordinates | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) throw new LocationError('unsupported');
  if (globalThis.isSecureContext === false) throw new LocationError('insecure');
  let startupPrompt = false;
  if (prompt !== true) {
    const permission = await browserPermission();
    onPermission?.(permission === 'denied' ? 'blocked' : permission ?? 'prompt');
    startupPrompt = prompt === 'startup' && permission !== 'granted' && permission !== 'denied' && claimStartupPrompt();
    if (permission !== 'granted' && !startupPrompt) return null;
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      position => {
        onPermission?.('granted');
        resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      },
      error => {
        if (error.code === error.PERMISSION_DENIED) {
          // Browsers can report a dismissed prompt as PERMISSION_DENIED even when access remains undecided.
          void browserPermission().then(permission => {
            onPermission?.(permission === 'denied' ? 'blocked' : permission === 'prompt' && startupPrompt ? 'dismissed' : 'prompt');
            resolve(null);
          });
        }
        else reject(new LocationError(error.code === error.TIMEOUT ? 'timeout' : 'unavailable'));
      },
      { enableHighAccuracy: false, timeout: 20000, maximumAge: 60000 },
    );
  });
}
