import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/auth/auth-provider';
import { ApiError, errorMessage } from '@/auth/http';
import { getHistory, refreshLocation, type Area, type Coordinates, type DoeFuelPriceFeed, type FeedItem, type PricePoint } from './api';
import { requestLocation } from './location';
import { locationErrorMessage, type LocationPermission, type LocationRequestMode } from './location-error';
import { useSetHeaderLocation } from './header-prices';

export function useFuelPrices(startupEnabled = true) {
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
  const [outsideCoverage, setOutsideCoverage] = useState(false);
  const lastResolvedArea = useRef<Area | null>(null);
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

  const loadLocal = useCallback(async (position: Coordinates, ticket: number, onLocated?: () => void) => {
    const next = await refreshLocation(position, (area, estimate) => {
      if (ticket !== version.current) return;
      setOutsideCoverage(false);
      setUserCoordinates(position);
      lastResolvedArea.current = area;
      setResolvedArea(area);
      setHeaderLocation(area, estimate);
      onLocated?.();
    });
    if (ticket !== version.current) return;
    const local = next.feed.items.find(item => item.isLocal) ?? null;
    setHeaderLocation(next.area, local);
    publishLocal(local, ticket);
    setDoePrices(next.doePrices);
    setLocationNote(local ? '' :
      'No saved prices are available near your location yet.');
  }, [publishLocal, setHeaderLocation]);

  const locate = useCallback(async (ticket: number, prompt: LocationRequestMode, onLocated?: () => void) => {
    if (prompt === true) setLocationNote('Waiting for location permission…');
    const permission: { state: LocationPermission } = { state: 'prompt' };
    let position: Coordinates | null;
    try {
      position = await requestLocation(prompt, state => {
        permission.state = state;
        if (ticket === version.current) setLocationPermission(state);
      });
    } catch (failure) {
      if (ticket === version.current) {
        if (!lastResolvedArea.current) setHeaderLocation(null);
        setLocationNote(locationErrorMessage(failure));
      }
      return;
    }
    if (ticket !== version.current) return;
    if (!position) {
      setHeaderLocation(null);
      lastResolvedArea.current = null;
      setResolvedArea(null);
      publishLocal(null, ticket);
      setDoePrices(null);
      setUserCoordinates(null);
      setLocationNote(permission.state === 'blocked'
        ? 'Location access is blocked. Allow location in your browser or device settings, then refresh.'
        : 'Use your location to see prices near you.');
      return;
    }
    setLocationNote('Location received. Updating prices near you…');
    try {
      await loadLocal(position, ticket, onLocated);
    } catch (failure) {
      if (ticket !== version.current) return;
      if (failure instanceof ApiError && failure.code === 'outside_fuel_coverage') {
        setOutsideCoverage(true);
        setUserCoordinates(null);
        lastResolvedArea.current = null;
        setResolvedArea(null);
        setHeaderLocation(null);
        publishLocal(null, ticket);
        setDoePrices(null);
        return;
      }
      setUserCoordinates(position);
      if (!lastResolvedArea.current) setHeaderLocation(null);
      setError(errorMessage(failure));
      setLocationNote('Your location was received, but local prices could not be updated. Try refreshing prices.');
    }
  }, [loadLocal, publishLocal, setHeaderLocation]);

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
    if (!authenticated || !startupEnabled) return;
    if (checkedPermission.current) return cancel;
    void run(async ticket => {
      // Give the screen a chance to render before starting the location check.
      await new Promise(resolve => setTimeout(resolve, 300));
      if (ticket !== version.current) return;
      await locate(ticket, 'startup');
      if (ticket !== version.current) return;
      checkedPermission.current = true;
      setInitialLocationPending(false);
    });
    return cancel;
  }, [authenticated, startupEnabled, run, locate, cancel]);

  const refresh = () => {
    if (!authenticated || authError) return restore();
    return run(ticket => locate(ticket, false));
  };
  const useLocation = (onLocated?: () => void) => {
    if (!outsideCoverage) return run(ticket => locate(ticket, true, onLocated));
  };
  const signOut = async () => {
    cancel();
    await logout();
  };
  return { localItem, doePrices, updates, historyError, userCoordinates: outsideCoverage ? null : userCoordinates, resolvedArea,
    initialLocationPending: authLoading || (authenticated && initialLocationPending),
    busy: busy || authLoading, error: authError ?? error,
    locationNote: outsideCoverage
      ? 'GasUp covers fuel prices in the Philippines. Choose a Philippine city to browse prices.'
      : locationNote,
    locationPermission, outsideCoverage, authenticated, refresh, useLocation, signOut };
}
