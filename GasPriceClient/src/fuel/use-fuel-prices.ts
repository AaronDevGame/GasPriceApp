import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/auth/auth-provider';
import { errorMessage } from '@/auth/http';
import { getHistory, refreshLocation, type Area, type Coordinates, type DoeFuelPriceFeed, type FeedItem, type PricePoint } from './api';
import { requestLocation } from './location';
import { locationErrorMessage, type LocationPermission } from './location-error';
import { useSetHeaderLocation } from './header-prices';

export function useFuelPrices() {
  const { session, loading: authLoading, error: authError, restore, logout } = useAuth();
  const setHeaderLocation = useSetHeaderLocation();
  const [localItem, setLocalItem] = useState<FeedItem | null>(null);
  const [doePrices, setDoePrices] = useState<DoeFuelPriceFeed | null>(null);
  const [updates, setUpdates] = useState<PricePoint[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locationNote, setLocationNote] = useState('Use your location to see prices near you.');
  const [userCoordinates, setUserCoordinates] = useState<Coordinates | null>(null);
  const [resolvedArea, setResolvedArea] = useState<Area | null>(null);
  const [initialLocationPending, setInitialLocationPending] = useState(true);
  const [locationPermission, setLocationPermission] = useState<LocationPermission>('prompt');
  const coordinates = useRef<Coordinates | undefined>(undefined);
  const version = useRef(0);
  const running = useRef(false);
  const checkedPermission = useRef(false);
  const authenticated = session?.state === 'authenticated';

  const publishLocal = useCallback((next: FeedItem | null, ticket: number) => {
    if (ticket !== version.current) return;
    setLocalItem(next);
    setUpdates([]);
    setHistoryError(false);
    if (next) void getHistory(next).then(
      points => { if (ticket === version.current) setUpdates(points); },
      () => { if (ticket === version.current) setHistoryError(true); },
    );
  }, []);

  const loadLocal = useCallback(async (position: Coordinates, ticket: number) => {
    const next = await refreshLocation(position, (area, estimate) => {
      if (ticket !== version.current) return;
      setResolvedArea(area);
      setHeaderLocation(area, estimate);
    });
    if (ticket !== version.current) return;
    const local = next.feed.items.find(item => item.isLocal) ?? null;
    setHeaderLocation(next.area, local);
    publishLocal(local, ticket);
    setDoePrices(next.doePrices);
    setLocationNote(local ? '' :
      'No saved prices are available near your location yet.');
  }, [publishLocal, setHeaderLocation]);

  const locate = useCallback(async (ticket: number, prompt: boolean, onLocated?: () => void) => {
    if (prompt) setLocationNote('Waiting for location permission…');
    const permission: { state: LocationPermission } = { state: 'prompt' };
    let position: Coordinates | null;
    try {
      position = await requestLocation(prompt, state => {
        permission.state = state;
        if (ticket === version.current) setLocationPermission(state);
      });
    } catch (failure) {
      if (ticket === version.current) {
        setHeaderLocation(null);
        setResolvedArea(null);
        setUserCoordinates(null); coordinates.current = undefined; setLocationNote(locationErrorMessage(failure));
      }
      return;
    }
    if (ticket !== version.current) return;
    if (!position) {
      setHeaderLocation(null);
      setResolvedArea(null);
      setUserCoordinates(null);
      coordinates.current = undefined;
      setLocationNote(permission.state === 'blocked'
        ? 'Location access is blocked. Allow location in your browser or device settings, then refresh.'
        : 'Use your location to see prices near you.');
      return;
    }
    coordinates.current = position;
    setUserCoordinates(position);
    onLocated?.();
    setLocationNote('Location received. Updating prices near you…');
    try {
      await loadLocal(position, ticket);
    } catch (failure) {
      if (ticket === version.current) {
        setError(errorMessage(failure));
        setLocationNote('Your location was received, but local prices could not be updated. Try refreshing prices.');
      }
    }
  }, [loadLocal, setHeaderLocation]);

  const run = useCallback(async (operation: (ticket: number) => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    const ticket = ++version.current;
    setBusy(true);
    setError(null);
    try { await operation(ticket); } catch (failure) {
      if (ticket === version.current) {
        setError(errorMessage(failure));
        setLocationNote('Local prices could not be updated. Try refreshing.');
      }
    } finally {
      if (ticket === version.current) { running.current = false; setBusy(false); }
    }
  }, []);

  const cancel = useCallback(() => {
    version.current++;
    running.current = false;
    setBusy(false);
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    if (checkedPermission.current) return cancel;
    void run(async ticket => {
      // Give the screen a chance to render before checking for an existing location grant.
      await new Promise(resolve => setTimeout(resolve, 300));
      if (ticket !== version.current) return;
      await locate(ticket, false);
      if (ticket !== version.current) return;
      checkedPermission.current = true;
      setInitialLocationPending(false);
    });
    return cancel;
  }, [authenticated, run, locate, cancel]);

  const refresh = () => {
    if (!authenticated || authError) return restore();
    return run(async ticket => {
      if (coordinates.current) {
        await loadLocal(coordinates.current, ticket);
      } else if (locationPermission === 'blocked') {
        await locate(ticket, false);
      }
    });
  };
  const useLocation = (onLocated?: () => void) => run(ticket => locate(ticket, true, onLocated));
  const signOut = async () => {
    cancel();
    await logout();
  };
  return { localItem, doePrices, updates, historyError, userCoordinates, resolvedArea,
    initialLocationPending: authLoading || (authenticated && initialLocationPending),
    busy: busy || authLoading, error: authError ?? error,
    locationNote, locationPermission, authenticated, refresh, useLocation, signOut };
}
