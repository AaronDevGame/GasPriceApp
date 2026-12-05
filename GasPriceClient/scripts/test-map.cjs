// Deterministic checks against real packaged PH boundaries, with simulated transport and time.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const dataRoot = path.resolve(root, '../GasPriceBackend/Geography/ph-2026q3-v1');
const index = JSON.parse(fs.readFileSync(path.join(dataRoot, 'index.json'), 'utf8'));
const imus = index.cities.find(city => /imus/i.test(city.name));
const manila = index.cities.find(city => city.id === index.defaultCityId);
const bacoor = index.cities.find(city => /bacoor/i.test(city.name));
assert(imus && manila && bacoor);
function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function harness(overrides = {}) {
  let now = Date.parse('2026-11-10T00:00:00Z'), id = 0;
  const timers = new Map(), calls = { index: 0, files: [], prices: [] };
  class Clock extends Date { static now() { return now; } }
  const feed = ids => ({ boundaryVersion: index.version, gasolineGrade: 'RON 91', dieselGrade: 'DIESEL',
    generatedAtUtc: new Date(now).toISOString(), expiresAtUtc: new Date(now + 21600000).toISOString(), items: ids.map(cityId => ({
      cityId, scope: 'city', status: 'available', gasolineGrade: 'RON 91', gasoline: { minPrice: 58.2, maxPrice: 62.4, currency: 'PHP', unit: 'liter' },
      diesel: { minPrice: 50, maxPrice: 55, currency: 'PHP', unit: 'liter' }, expiresAtUtc: new Date(now + 21600000).toISOString(),
    })) });
  const api = {
    index: async () => { calls.index++; return structuredClone(index); },
    boundary: async (version, file) => { calls.files.push(file); if (overrides.boundary) return overrides.boundary(version, file); return JSON.parse(fs.readFileSync(path.join(dataRoot, file + '.geojson'), 'utf8')); },
    prices: async (version, ids) => { calls.prices.push([...ids]); return overrides.prices ? overrides.prices(version, ids, feed) : feed(ids); },
  };
  const modules = new Map();
  const load = name => {
    if (modules.has(name)) return modules.get(name);
    const exports = {}; modules.set(name, exports);
    const source = fs.readFileSync(path.join(root, 'src/map', name + '.ts'), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInNewContext(code, { exports, Date: Clock, Map, Set, Promise, URL, URLSearchParams, console, process: { env: {} }, ...overrides.globals,
      setTimeout: (fn, delay = 0) => { const key = ++id; timers.set(key, { fn, at: now + delay }); return key; }, clearTimeout: key => timers.delete(key),
      require: spec => {
        if (spec === './api') return { mapApi: api };
        if (spec === '@/fuel/api') return { getDoePriceBrowse: overrides.doeBrowse ?? (async () => ({ selected: null })) };
        if (spec.startsWith('@/map/')) return load(spec.slice('@/map/'.length));
        if (spec.startsWith('@/fuel/')) return load('../fuel/' + spec.slice('@/fuel/'.length));
        if (spec.endsWith('.json')) return require(path.resolve(root, 'src/map', spec));
        if (spec === 'expo-asset') return { Asset: { fromModule: uri => ({ uri }) } };
        if (spec.endsWith('.svg') || spec.endsWith('.png')) return spec;
        if (spec.endsWith('.module.css')) return {};
        return load(spec.replace('./', ''));
      },
    }, { filename: name });
    if (name === 'hierarchy' && overrides.edgeIndicators) exports.fuelCardEdgeIndicatorsEnabled = true;
    return exports;
  };
  const cache = new (load('cache').MapDataCache)(api, () => now);
  const Controller = load('controller').MapController;
  const flush = async () => { for (let i = 0; i < 35; i++) await Promise.resolve(); };
  const advance = async ms => {
    now += ms;
    for (const [key, task] of [...timers]) if (task.at <= now) { timers.delete(key); task.fn(); }
    await flush();
  };
  return { cache, calls, feed, Controller, load, flush, advance, timers, now: () => now };
}
// Exercise the actual map component lifecycle with its real cache/controller and fake camera/React.
function lifecycle(h, initial = {}, requestLocation = async () => null, localStorage) {
  const props = { active: true, ...initial }, cells = [], effects = [], visibility = new Set(), controllers = [];
  let cursor = 0, dirty = true, tree, focused = true, visible = true, handle, playerId = 1;
  const equal = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const memo = (fn, deps) => { const i = cursor++; if (!cells[i] || !equal(cells[i].deps, deps)) cells[i] = { deps, value: fn() }; return cells[i].value; };
  const react = {
    useState(initial) { const i = cursor++; if (!(i in cells)) cells[i] = typeof initial === 'function' ? initial() : initial;
      return [cells[i], next => { const value = typeof next === 'function' ? next(cells[i]) : next;
        if (!Object.is(value, cells[i])) { cells[i] = value; dirty = true; } }]; },
    useRef: value => memo(() => ({ current: value }), []), useMemo: memo,
    useCallback: (fn, deps) => memo(() => fn, deps), useImperativeHandle: (_ref, create) => { handle = create(); },
    useEffect(fn, deps) { const i = cursor++; if (!cells[i] || !equal(cells[i].deps, deps)) effects.push(() => {
      cells[i]?.cleanup?.(); cells[i] = { deps, cleanup: fn() }; }); },
  };
  function compile(file) {
    const exports = {};
    const code = ts.transpileModule(fs.readFileSync(path.join(root, 'src', file), 'utf8'), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
    } }).outputText;
    vm.runInNewContext(code, { exports, require: requireModule, Date, Map, Set, Promise, AbortController, setTimeout, clearTimeout, localStorage }); return exports;
  }
  function requireModule(spec) {
    if (spec === 'react') return react;
    if (spec === 'expo-router') return { useIsFocused: () => focused };
    if (spec === 'expo-image') return { Image: 'Image' };
    if (spec.endsWith('.svg')) return spec;
    if (spec === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
    if (spec === 'react-native') return { View: 'View', ScrollView: 'ScrollView', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator', Linking: {}, Platform: { OS: 'web' }, StyleSheet: { create: v => v },
      useWindowDimensions: () => ({ width: 400 }) };
    if (spec === '@/auth/auth-provider') return { useAuth: () => ({ session: { state: 'authenticated', playerId } }) };
    if (spec === '@/auth/foreground') return { isAppForeground: () => visible,
      subscribeToAppVisibility: fn => { visibility.add(fn); return () => visibility.delete(fn); } };
    if (spec === '@/components/app-icon') return { AppIcon: 'AppIcon' };
    if (spec === '@/components/dashboard.styles') return compile('components/dashboard.styles.ts');
    if (spec === '@/components/navigation-pill.styles') return compile('components/navigation-pill.styles.ts');
    if (spec === '@/components/themed-text') return { ThemedText: 'Text' };
    if (spec === '@/constants/theme') return { Fonts: {}, WebHeaderAccent: '#AF410B', WebHeaderMutedText: '#526380', WebHeaderText: '#1B345A' };
    if (spec === './controller') return { MapController: class extends h.Controller { constructor() { super(h.cache); controllers.push(this); } } };
    if (spec === './cache') return { mapCache: h.cache };
    if (spec === './location-pulse') return { LocationPulse: 'LocationPulse' };
    if (spec === './location-search-shimmer') return { LocationSearchShimmer: 'LocationSearchShimmer' };
    if (spec === './map-renderer') return { __esModule: true, default: 'MapRenderer' };
    if (spec === './station-price-cards') return { StationPriceDetails: 'StationPriceDetails' };
    if (spec === './nearby-fuel-comparison') return { __esModule: true, default: 'NearbyFuelComparison' };
    if (spec === '@/fuel/location') return { requestLocation };
    if (spec === '@/fuel/fuel-price-colors') return compile('fuel/fuel-price-colors.ts');
    if (spec === '@/fuel/selection') return compile('fuel/selection.ts');
    return h.load(spec.replace('@/map/', '').replace('./', ''));
  }
  const Component = compile('map/fuel-map.tsx').default;
  const render = () => { cursor = 0; dirty = false; tree = Component(props); while (effects.length) effects.shift()(); };
  async function settle() {
    for (let i = 0; i < 80; i++) { if (dirty) render(); await Promise.resolve(); }
    assert(!dirty, 'Map component should settle without an update loop');
  }
  function nodes() { const all = []; const visit = node => { if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return; all.push(node); visit(node.props?.children); }; visit(tree); return all; }
  return { props, controllers, settle, nodes,
    camera: () => nodes().find(node => node.type === 'MapRenderer'),
    refresh: () => handle.refresh(),
    focus(value) { focused = value; dirty = true; },
    session(value) { playerId = value; dirty = true; },
    visibility(value) { if (value !== visible) { visible = value; [...visibility].forEach(fn => fn(value)); } },
    change(next) { Object.assign(props, next); dirty = true; },
    dispose() { cells.forEach(cell => cell?.cleanup?.()); },
  };
}
(async () => {
  // No viewport exists before MapRenderer mounts: start must publish a warm index
  // without relying on a network/cache mutation notification to bootstrap the view.
  const warm = harness();
  await warm.cache.loadIndex();
  const warmController = new warm.Controller(warm.cache);
  const warmSnapshots = [];
  warmController.subscribe(() => warmSnapshots.push(warmController.getSnapshot()));
  await warmController.start();
  assert.equal(warm.calls.index, 1, 'Warm startup must reuse the public index');
  assert.equal(warmController.snapshot.index?.countryCode, 'PH', 'Warm startup must mount MapRenderer without a viewport');
  assert.equal(warmController.snapshot.loading, false);
  assert(warmSnapshots.some(snapshot => snapshot.index?.cities.length === 1642));
  warmController.dispose();
  // Mirrors useFocusEffect cleanup/recreation after auth changes or tab refocus,
  // including Strict Mode cleanup before a shared cold request completes.
  for (const authenticated of [false, true, false, true]) {
    const focused = new warm.Controller(warm.cache);
    focused.setAuthenticated(authenticated);
    const observed = [];
    const unsubscribe = focused.subscribe(() => observed.push(focused.getSnapshot()));
    const started = focused.start();
    assert.equal(focused.snapshot.index?.countryCode, 'PH', 'Focus startup hydrates synchronously');
    await started;
    assert.equal(focused.snapshot.index?.cities.length, 1642);
    assert.equal(focused.snapshot.viewport, null, 'Renderer bootstrap must not need a camera event');
    assert.equal(focused.snapshot.loading, false);
    const count = observed.length;
    unsubscribe(); focused.dispose();
    await focused.start();
    assert.equal(observed.length, count, 'Disposed focus controllers cannot notify the screen');
  }
  assert.equal(warm.calls.index, 1, 'Auth/refocus lifecycle must reuse the same index');
  const shared = harness();
  const abandoned = new shared.Controller(shared.cache);
  const replacement = new shared.Controller(shared.cache);
  const abandonedSnapshots = [];
  abandoned.subscribe(() => abandonedSnapshots.push(abandoned.getSnapshot()));
  const abandonedStart = abandoned.start();
  abandoned.dispose();
  const stoppedCount = abandonedSnapshots.length;
  await Promise.all([abandonedStart, replacement.start()]);
  assert.equal(shared.calls.index, 1, 'Concurrent focus controllers share one cold request');
  assert.equal(replacement.snapshot.index?.countryCode, 'PH');
  assert.equal(abandonedSnapshots.length, stoppedCount);
  replacement.dispose();
  console.log('PASS cold/shared/warm index bootstrap, subscription delivery, auth/refocus/remount lifecycle and disposal');
  const h = harness({ edgeIndicators: true });
  await Promise.all([h.cache.loadIndex(), h.cache.loadIndex()]);
  assert.equal(h.calls.index, 1);
  await Promise.all([h.cache.loadBoundaries([imus]), h.cache.loadBoundaries([imus, bacoor])]);
  assert.equal(h.calls.files.filter(file => file === imus.fileId).length, 1);
  assert(h.cache.feature(imus.id));
  await Promise.all([h.cache.loadPrices([imus]), h.cache.loadPrices([imus])]);
  assert.equal(h.calls.prices.length, 1);
  assert(h.cache.price(imus.id));
  const controller = new h.Controller(h.cache);
  controller.setAuthenticated(true);
  await controller.start();
  const viewport = { bounds: imus.bbox, zoom: 12, width: 900, height: 600 };
  controller.idle(viewport);
  assert(controller.snapshot.features.some(feature => feature.id === imus.id));
  assert(controller.snapshot.prices.has(imus.id), 'Revisiting Imus must synchronously reuse cached prices');
  const before = h.calls.prices.length;
  controller.select(imus.id);
  assert.equal(h.calls.prices.length, before, 'Selection uses the same cache');
  await h.advance(749);
  assert.equal(h.calls.prices.length, before, 'No request before settling');
  controller.move();
  await h.advance(1);
  assert.equal(h.calls.prices.length, before, 'Movement cancels queued viewport work');
  await h.advance(21600001);
  assert.equal(h.cache.price(imus.id), undefined, 'Expired prices are not shown');
  controller.idle(viewport, true); await h.advance(0);
  assert(h.calls.prices.length > before && h.cache.price(imus.id));
  controller.dispose();
  console.log('PASS real Imus geometry, shared pan/tap caches, in-flight deduplication, debounce, movement and expiry');

  const statusGate = deferred();
  const statusHarness = harness({ prices: (_version, ids, feed) => statusGate.promise.then(() => feed(ids)) });
  const statusUI = lifecycle(statusHarness);
  const statusText = () => statusUI.nodes().filter(node => node.type === 'Text')
    .map(node => [node.props.children].flat().join(''));
  await statusUI.settle();
  statusUI.camera().props.onIdle(viewport);
  await statusHarness.advance(750);
  await statusUI.settle();
  assert(statusText().includes('Updating map…'));
  assert(!statusText().some(text => text.includes('Zoom or choose a level')));
  statusGate.resolve();
  await statusHarness.flush();
  await statusUI.settle();
  assert(!statusText().includes('Updating map…'));
  assert(statusText().some(text => text.includes('Zoom or choose a level')));
  statusUI.dispose();

  let locationRequests = 0;
  const trafficUI = lifecycle(harness(), { locationPermission: 'dismissed', onRequestLocation: () => { locationRequests++; } });
  const mapButton = label => trafficUI.nodes().find(node => node.props.accessibilityLabel === label)?.props;
  const camera = () => trafficUI.camera().props;
  const cityView = { ...viewport, zoom: 12 };
  const streetView = { ...viewport, zoom: 16 };
  const [trafficLng, trafficLat] = imus.labelPoint;
  await trafficUI.settle();
  assert.equal(mapButton('Traffic'), undefined, 'The map has no manual traffic switch');
  camera().onIdle(cityView);
  mapButton('Allow location').onPress();
  trafficUI.change({ locationPermission: 'granted', userCoordinates: { latitude: trafficLat, longitude: trafficLng } });
  await trafficUI.settle();
  assert.equal(locationRequests, 1);
  assert.equal(camera().showsTraffic, false, 'Granting location leaves traffic off at city scale');
  mapButton('My location').onPress();
  camera().onMove({ ...cityView, zoom: 13 });
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, false, 'Traffic waits through early camera frames');
  camera().onIdle(streetView);
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, true, 'My location activates traffic at street scale');
  trafficUI.focus(false);
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, false, 'Traffic is suspended when the map loses focus');
  trafficUI.focus(true);
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, true, 'Returning to the same street view restores traffic');
  camera().onMove({ ...streetView, zoom: 14.1 });
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, true, 'Traffic stays on above the cutoff');
  camera().onMove({ ...streetView, zoom: 14 });
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, false, 'Traffic turns off before the city overview');
  camera().onIdle(streetView);
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, true, 'Zooming back into My location restores traffic');
  mapButton('My location').onPress();
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, true, 'My location restores traffic even when already zoomed in');
  mapButton('Show cities').onPress();
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, false, 'Map navigation disables traffic immediately');
  camera().onIdle(cityView);
  camera().onIdle(streetView);
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, false, 'Zooming in again after geographic navigation leaves traffic disabled');
  mapButton('My location').onPress();
  await trafficUI.settle();
  camera().onSelect(bacoor.id);
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, false, 'Choosing another place disables traffic');
  mapButton('My location').onPress();
  await trafficUI.settle();
  mapButton('My city').onPress();
  await trafficUI.settle();
  assert.equal(camera().showsTraffic, false, 'My city disables traffic');
  trafficUI.dispose();
  console.log('PASS traffic follows My location, street zoom, geographic navigation and map focus');

  const browserValues = new Map();
  const browserStorage = {
    getItem: key => browserValues.get(key) ?? null,
    setItem: (key, value) => browserValues.set(key, value),
    removeItem: key => browserValues.delete(key),
  };
  const position = { latitude: trafficLat, longitude: trafficLng };
  const grantedLocation = { locationPermission: 'granted', userCoordinates: position };
  const browserMap = props => lifecycle(harness(), props, undefined, browserStorage);
  const pressMapButton = (ui, label) => ui.nodes().find(node => node.props.accessibilityLabel === label).props.onPress();
  const abroad = browserMap({ locationPermission: 'granted', outsideCoverage: true,
    onRequestLocation: () => assert.fail('My location must be disabled outside coverage') });
  await abroad.settle();
  const abroadButton = label => abroad.nodes().find(node => node.props.accessibilityLabel === label).props;
  assert.equal(abroadButton('My location').disabled, true);
  assert.equal(abroadButton('My location').accessibilityState.disabled, true);
  pressMapButton(abroad, 'My location');
  assert.equal(abroadButton('My city').disabled, false, 'Philippine city browsing remains available');
  abroad.change({ ...grantedLocation, outsideCoverage: false });
  await abroad.settle();
  assert.equal(abroadButton('My location').disabled, false);
  abroad.dispose();
  console.log('PASS My location is disabled outside coverage and re-enabled after a Philippine fix');
  const firstVisit = browserMap(grantedLocation);
  await firstVisit.settle();
  assert.equal(firstVisit.camera().props.locationFocus.zoom, 12, 'A first visit starts at city scale');
  pressMapButton(firstVisit, 'My location');
  await firstVisit.settle();
  firstVisit.camera().props.stationPricing.open({ id: 'station', count: 2 });
  await firstVisit.settle();
  assert.deepEqual([...browserValues.values()], ['1'], 'Only the view preference is stored');
  firstVisit.dispose();

  const reopened = browserMap({ initialLocationPending: true });
  await reopened.settle();
  assert.equal(reopened.camera(), undefined, 'Wait for the browser to supply a position');
  const movedPosition = { ...position, longitude: trafficLng + 0.001 };
  reopened.change({ ...grantedLocation, userCoordinates: movedPosition, initialLocationPending: false });
  await reopened.settle();
  assert.equal(reopened.camera().props.locationFocus.zoom, 16, 'Reopening restores street scale');
  assert.deepEqual([...reopened.camera().props.locationFocus.center], [movedPosition.longitude, movedPosition.latitude]);
  reopened.camera().props.onIdle(streetView);
  await reopened.settle();
  assert.equal(reopened.camera().props.showsTraffic, true, 'Restoring My location also restores street traffic');
  reopened.change(grantedLocation);
  await reopened.settle();
  assert.equal(reopened.camera().props.locationFocus.zoom, 16, 'A refreshed fix keeps street scale');
  assert.deepEqual([...reopened.camera().props.locationFocus.center], [position.longitude, position.latitude]);
  reopened.dispose();

  const denied = browserMap({ locationPermission: 'blocked' });
  await denied.settle();
  assert.equal(denied.camera().props.locationFocus, null, 'Blocked access falls back without showing a position');
  assert.equal(denied.camera().props.userPoint, undefined);
  denied.change({ locationPermission: 'prompt', onRequestLocation: onLocated => {
    onLocated();
    denied.change(grantedLocation);
  } });
  await denied.settle();
  pressMapButton(denied, 'Allow location');
  await denied.settle();
  assert.equal(denied.camera().props.locationFocus.zoom, 16, 'Granting access again restores My location');
  denied.camera().props.onIdle(streetView);
  await denied.settle();
  pressMapButton(denied, 'Show cities');
  await denied.settle();
  assert(denied.camera().props.zoomFocus, 'Choosing a geographic level still moves the camera');
  assert.equal(browserValues.size, 0, 'Choosing a geographic level clears the saved preference');
  pressMapButton(denied, 'My location');
  await denied.settle();
  pressMapButton(denied, 'My city');
  await denied.settle();
  denied.dispose();

  const afterCity = browserMap(grantedLocation);
  await afterCity.settle();
  assert.equal(afterCity.camera().props.locationFocus.zoom, 12, 'Reopening after My city retains the city scale');
  afterCity.dispose();
  console.log('PASS browser reopening and updated fixes restore My location until geographic navigation');

  const routeRequests = [];
  const routeHarness = harness({ globals: {
    process: { env: { EXPO_PUBLIC_GEOAPIFY_ROUTING_API_KEY: 'test-key' } },
    fetch: (url, { signal }) => {
      const result = deferred();
      routeRequests.push({ url: new URL(url), signal, result });
      return result.promise;
    },
  } });
  const [lng, lat] = imus.labelPoint;
  const station = { id: 'shell-test', name: 'Shell', count: 1, lat: lat + 0.01, lng };
  const routeUI = lifecycle(routeHarness, {}, async () => ({ latitude: lat, longitude: lng }));
  await routeUI.settle();
  routeUI.camera().props.onIdle(viewport);
  await routeUI.settle();
  const mapProps = () => routeUI.camera().props;
  const stationDetails = () => routeUI.nodes().find(node => node.type === 'StationPriceDetails')?.props;
  const colocated = ['Jetti', 'Total', 'Flying V'].map(name => ({ id: name, name, lng, lat }));
  for (const count of [2, 3]) {
    const group = { ...colocated[0], id: 'group:Jetti', count, members: colocated.slice(0, count) };
    const pinView = { ...viewport, zoom: 15 };
    const previousZoom = mapProps().zoomFocus;
    const previousExpansion = mapProps().stationExpansion;
    mapProps().stationPricing.open(group);
    await routeUI.settle();
    assert.equal(stationDetails().station, group, 'The grouped card opens all station details');
    assert.equal(mapProps().zoomFocus, previousZoom, 'The grouped card leaves the camera alone');
    assert.equal(mapProps().stationExpansion, previousExpansion, 'The grouped card leaves the pins grouped');
    mapProps().onStationPinPress(group, pinView);
    await routeUI.settle();
    assert.equal(stationDetails(), undefined, 'A grouped pin closes details');
    assert(mapProps().zoomFocus.zoom > pinView.zoom, 'A grouped pin zooms in');
    const expansion = mapProps().stationExpansion;
    assert.equal(expansion.pins.length, count, 'Each member gets its own pin');
    const { stationPinPoint } = routeHarness.load('stations');
    assert.equal(new Set(expansion.pins.map(pin => stationPinPoint(pin)[0])).size, count,
      'Even stations at the same coordinates get separate tap targets');
    const pin = expansion.pins.at(-1);
    const expansionZoom = mapProps().zoomFocus;
    mapProps().stationPricing.open(pin);
    await routeUI.settle();
    assert.equal(stationDetails().station, pin);
    assert.equal(mapProps().zoomFocus, expansionZoom, 'Opening a single card leaves the camera alone');
    assert.equal(mapProps().stationExpansion, expansion, 'Opening a single card keeps the expanded pins');
    mapProps().onStationPinPress(pin, { ...pinView, zoom: expansionZoom.zoom });
    await routeUI.settle();
    assert.equal(stationDetails().station, pin);
    assert.deepEqual(Array.from(mapProps().zoomFocus.center), [lng, lat], 'A single pin focuses the real station location');
    assert.equal(mapProps().stationExpansion, expansion);
  }
  mapProps().onStationPinPress(station, { ...viewport, zoom: 15 });
  await routeUI.settle();
  assert.equal(mapProps().zoomFocus.zoom, 17, 'A single pin zooms in to street detail');
  assert.equal(stationDetails().station, station, 'A single pin opens station details');
  routeUI.camera().props.stationPricing.open(station);
  await routeUI.settle();
  const routePending = stationDetails().getDirections(station);
  await routeUI.settle();
  assert.equal(stationDetails().directions.loading, true);
  const { url, result } = routeRequests[0];
  assert.equal(url.searchParams.get('waypoints'), `${lat},${lng}|${station.lat},${station.lng}`);
  assert.equal(url.searchParams.get('mode'), 'drive');
  assert.equal(url.searchParams.get('units'), 'metric');
  const routeResponse = { ok: true, json: async () => ({ features: [{
    properties: { distance: 1234, time: 240 },
    geometry: { type: 'MultiLineString', coordinates: [[[lng, lat], [lng + 0.001, lat], [lng, station.lat]]] },
  }] }) };
  result.resolve(routeResponse);
  await routePending;
  await routeUI.settle();
  const route = routeUI.camera().props.route;
  assert.equal(route.segments[0].length, 3, 'Send the road path to the map renderer');
  assert.equal(routeHarness.load('driving-route').drivingRouteSummary(route), '1,234 m · Est. 4 min by car');
  assert.equal(stationDetails().directions.route, route);
  const oldRoute = stationDetails().getDirections(station);
  await routeUI.settle();
  stationDetails().close();
  assert.equal(routeRequests[1].signal.aborted, true, 'Closing station details cancels the latest route lookup');
  routeRequests[1].result.resolve(routeResponse);
  await oldRoute;
  await routeUI.settle();
  assert.equal(routeUI.camera().props.route, undefined, 'A late response cannot restore a closed route');
  routeUI.dispose();
  console.log('PASS station directions request location, render the road path and trip summary, and discard closed routes');

  const dragGate = deferred();
  const panning = harness({ prices: (_version, ids, feed) => panning.calls.prices.length === 2 ? dragGate.promise.then(() => feed(ids)) : feed(ids) });
  const panningUI = lifecycle(panning);
  await panningUI.settle();
  const panCamera = panningUI.camera().props;
  const manilaViewport = { ...viewport, bounds: manila.bbox };
  const bacoorViewport = { ...viewport, bounds: bacoor.bbox };
  const panDavao = index.cities.find(city => city.name === 'City of Davao');
  const davaoViewport = { ...viewport, bounds: panDavao.bbox };
  const panningController = panningUI.controllers[0];
  const labelLayout = panning.load('labels');
  const panLabels = (snapshot, selected) => labelLayout.placeLabels(labelLayout.mapLabels(snapshot, selected), snapshot.viewport);
  panCamera.onIdle(viewport);
  assert.equal(panLabels(panningController.snapshot, imus.id)[0].pending, true, 'The rectangle appears before the first request');
  await panning.advance(750);
  await panning.advance(800);
  const settledFiles = panning.calls.files.length;
  panCamera.onMove(manilaViewport);
  assert.equal(panLabels(panningController.snapshot, manila.id)[0].accessibilityLabel, `${manila.name}, loading fuel prices`);
  await panning.flush();
  assert.equal(panning.calls.prices.length, 2, 'The first uncached viewport loads before the camera settles');
  assert(panning.calls.prices[1].includes(manila.id));
  assert.equal(panning.calls.files.length, settledFiles, 'Dragging does not start boundary downloads');
  panCamera.onMove(davaoViewport);
  await panning.advance(100);
  assert(panningController.snapshot.pendingPriceIds.has(panDavao.id), 'A new rectangle appears while a previous request is in flight');
  assert.equal(panning.calls.prices.length, 2);
  panCamera.onMove(manilaViewport);
  await panning.advance(100);
  dragGate.resolve();
  await panning.flush();
  assert(panningController.snapshot.prices.has(manila.id), 'New prices publish before releasing the drag');
  assert.equal(panLabels(panningController.snapshot, manila.id)[0].pending, false, 'Cached prices replace the skeleton');
  panCamera.onMove(viewport);
  panCamera.onMove(bacoorViewport);
  await panning.advance(599);
  assert.equal(panning.calls.prices.length, 2);
  await panning.advance(1);
  assert.deepEqual(panningUI.controllers[0].snapshot.viewport.bounds, bacoor.bbox, 'The throttle uses the latest viewport');
  assert(panning.calls.prices.slice(2).every(ids => !ids.includes(manila.id)), 'Panning reuses fresh prices');
  const panPriceRequests = panning.calls.prices.length;
  panCamera.onMove(davaoViewport);
  panCamera.onIdle(bacoorViewport);
  await panning.advance(800);
  assert.deepEqual(panningUI.controllers[0].snapshot.viewport.bounds, bacoor.bbox, 'Idle cancels queued drag work');
  assert.equal(panning.calls.prices.length, panPriceRequests, 'The settled viewport reuses prices loaded during the drag');
  assert(panningUI.controllers[0].snapshot.prices.has(bacoor.id));
  panCamera.onMove(bacoorViewport);
  panCamera.onMove(davaoViewport);
  panCamera.onIdle(davaoViewport);
  await panning.advance(750);
  assert(panning.calls.prices[panPriceRequests].includes(panDavao.id), 'Idle loads prices for a viewport skipped during the drag');
  panningUI.dispose();
  console.log('PASS immediate price skeletons, leading drag fetch, throttled requests and settled reconciliation');

  const gate = deferred();
  const slow = harness({ prices: (_version, ids, feed) => gate.promise.then(() => feed(ids)) });
  const ctl = new slow.Controller(slow.cache); ctl.setAuthenticated(true); await ctl.start();
  ctl.idle({ ...viewport, bounds: imus.bbox }, true); await slow.advance(0);
  ctl.idle({ ...viewport, bounds: manila.bbox }, true); await slow.advance(0);
  await slow.advance(799); assert.equal(slow.calls.prices.length, 1, 'Distinct requests share the endpoint cooldown');
  await slow.advance(1); assert.equal(slow.calls.prices.length, 2);
  gate.resolve(); await slow.flush();
  assert.deepEqual(Array.from(ctl.snapshot.viewport.bounds), manila.bbox);
  assert(!ctl.snapshot.features.some(feature => feature.id === imus.id), 'Old requests cannot replace the current visible polygons');
  assert(!ctl.snapshot.prices.has(imus.id), 'Old response cannot restore the old view');
  ctl.dispose();
  const logoutGate = deferred();
  const logout = harness({ prices: (_version, ids, feed) => logoutGate.promise.then(() => feed(ids)) });
  await logout.cache.loadIndex(); const pending = logout.cache.loadPrices([imus]);
  logout.cache.clearPrices(); logoutGate.resolve(); await pending;
  assert.equal(logout.cache.price(imus.id), undefined, 'Old authorized work cannot repopulate cache after logout');
  console.log('PASS stale viewport completion and logout invalidation');

  // Foreground UI must stay active until its real map work settles.
  const foregroundGate = deferred();
  const foreground = harness({ prices: async (_v, ids, feed) => {
    await foregroundGate.promise; return feed(ids);
  } });
  const returning = new foreground.Controller(foreground.cache);
  returning.setAuthenticated(true); await returning.start();
  await returning.refreshAndWait(); // Returning before the first camera event is harmless.
  returning.idle({ ...viewport, bounds: imus.bbox }, true);
  let refreshFinished = false;
  const foregroundRequest = returning.refreshAndWait().then(() => { refreshFinished = true; });
  await foreground.flush();
  assert.equal(returning.snapshot.loading, true);
  assert.equal(refreshFinished, false, 'Foreground spinner must wait for prices');
  foregroundGate.resolve(); await foregroundRequest;
  assert.equal(returning.snapshot.loading, false);
  assert.equal(refreshFinished, true);
  assert.equal(foreground.calls.prices.length, 1, 'Foreground refresh replaces pending debounce work');
  returning.dispose(); await returning.refreshAndWait();
  console.log('PASS foreground refresh awaits map loading and tolerates missing viewport/disposal');


  const broken = harness({ boundary: async () => { throw new Error('offline'); } });
  const partial = new broken.Controller(broken.cache); partial.setAuthenticated(true); await partial.start();
  partial.idle(viewport, true); await broken.advance(0);
  assert(partial.snapshot.error && partial.snapshot.prices.size > 0, 'Boundary failure must not block batch prices');
  const boundaryAttempts = broken.calls.files.length, priceAttempts = broken.calls.prices.length;
  partial.idle(viewport, true); await broken.advance(0);
  assert.equal(broken.calls.files.length, boundaryAttempts, 'Boundary failures cannot retry on every camera event');
  await broken.advance(60000); assert(broken.calls.files.length > boundaryAttempts);
  assert.equal(broken.calls.prices.length, priceAttempts, 'Boundary retries reuse valid price data');
  partial.dispose();
  const invalid = harness({ prices: (_version, ids, feed) => ({ ...feed(ids), gasolineGrade: 'RON 95' }) });
  const invalidController = new invalid.Controller(invalid.cache);
  invalidController.setAuthenticated(true); await invalidController.start();
  invalidController.idle(viewport, true);
  assert(invalidController.snapshot.pendingPriceIds.has(imus.id));
  await invalid.advance(0);
  assert.equal(invalidController.snapshot.pendingPriceIds.size, 0, 'A failed request clears the skeleton during backoff');
  assert(invalidController.snapshot.error);
  await assert.rejects(invalid.cache.loadPrices([imus]));
  invalidController.dispose();
  const scoped = harness({ prices: (_version, ids, feed) => { const result = feed(ids); result.items[0].scope = 'province'; return result; } });
  await scoped.cache.loadIndex(); await assert.rejects(scoped.cache.loadPrices([imus]));
  const missing = harness({ prices: (_version, ids, feed) => { const result = feed(ids); result.items.forEach(item => Object.assign(item, { status: 'unavailable', gasoline: null, diesel: null })); return result; } });
  await missing.cache.loadIndex(); await missing.cache.loadPrices([imus]); await missing.cache.loadPrices([imus]);
  assert.equal(missing.calls.prices.length, 1, 'Unavailable results are cached too');
  console.log('PASS independent failure recovery, grade/scope validation and unavailable-result caching');

  const sixHours = 21600000;
  const timed = harness();
  const timedController = new timed.Controller(timed.cache); timedController.setAuthenticated(true); await timedController.start();
  timedController.idle(viewport, true); await timed.advance(0);
  let updates = 0; timedController.subscribe(() => { updates++; });
  assert.equal(timed.timers.size, 1, 'Stationary view has one deadline timer');
  const beforeIdle = updates;
  await timed.advance(15000); await timed.advance(285000);
  assert.equal(updates, beforeIdle, 'No 15-second cache checks or five-minute price reads');
  assert.equal(timed.calls.prices.length, 1);
  await timed.advance(sixHours - 300000);
  assert.equal(timed.calls.prices.length, 2, 'Automatic read occurs at the six-hour expiry');
  timedController.dispose(); assert.equal(timed.timers.size, 0);

  const early = harness({ prices: (_v, ids, feed) => {
    const result = feed(ids); result.items.forEach(item => { item.expiresAtUtc = new Date(early.now() + 120000).toISOString(); }); return result;
  } });
  const earlyController = new early.Controller(early.cache); earlyController.setAuthenticated(true); await earlyController.start();
  earlyController.idle(viewport, true); await early.advance(0); await early.advance(119999);
  assert.equal(early.calls.prices.length, 1); await early.advance(1); assert.equal(early.calls.prices.length, 2);
  earlyController.dispose();
  await missing.advance(300000); await missing.cache.loadPrices([imus]); assert.equal(missing.calls.prices.length, 1);
  await missing.advance(sixHours - 300000); await missing.cache.loadPrices([imus]); assert.equal(missing.calls.prices.length, 2);
  console.log('PASS next-expiry scheduling, six-hour available/unavailable caches, earlier deadlines and no idle device polling');

  let fail = false;
  const backoff = harness({ prices: (_v, ids, feed) => { if (fail) throw new Error('offline'); return feed(ids); } });
  const retryController = new backoff.Controller(backoff.cache); retryController.setAuthenticated(true); await retryController.start();
  retryController.idle(viewport, true); await backoff.advance(0); await backoff.advance(2000);
  fail = true; await retryController.refreshAndWait();
  assert(backoff.cache.price(imus.id), 'Failed refresh retains unexpired prices');
  for (const [delay, requests] of [[60000, 3], [120000, 4], [240000, 5]]) {
    retryController.idle(viewport, true); await backoff.advance(0);
    await retryController.refreshAndWait();
    assert.equal(backoff.calls.prices.length, requests - 1, 'Panning/return events cannot bypass failure backoff');
    await backoff.advance(delay - 1); assert.equal(backoff.calls.prices.length, requests - 1);
    await backoff.advance(1); assert.equal(backoff.calls.prices.length, requests);
  }
  await backoff.advance(300000); assert.equal(backoff.calls.prices.length, 5);
  retryController.setActive(false); assert.equal(backoff.timers.size, 0);
  await backoff.advance(sixHours); assert.equal(backoff.calls.prices.length, 5);
  fail = false; retryController.setActive(true); await retryController.refreshAndWait();
  assert.equal(backoff.calls.prices.length, 6); retryController.dispose();
  console.log('PASS bounded 1/2/4-minute then six-hour failure backoff, cached-data retention and suspended retries');

  const live = harness(); const ui = lifecycle(live, { initialLocationPending: true,
    userCoordinates: { latitude: 14.43, longitude: 120.94 } }); await ui.settle();
  assert.equal(ui.camera().props.locationFocus.zoom, 12, 'A GPS fix starts the map at city scale while the city lookup finishes');
  const nationwide = { bounds: index.bbox, zoom: live.load('geometry').fitZoom(index.bbox, 1200, 560, 35), width: 1200, height: 560 };
  ui.camera().props.onIdle(nationwide); await live.advance(750); await ui.settle();
  assert.equal(live.calls.prices.length, 1); assert.equal(live.calls.prices[0].length, index.cities.length);
  await live.advance(2000); ui.visibility(false); await ui.settle();
  assert.equal(live.timers.size, 0); ui.visibility(true);
  // The location flow can finish before the async map activation callback resumes.
  ui.change({ initialLocationPending: false }); await ui.settle(); await live.advance(0); await ui.settle();
  ui.change({ userCoordinates: { latitude: 14.43, longitude: 120.94 }, userLocation: { city: 'Imus', province: 'Cavite' }, initialLocationPending: false });
  await ui.settle(); ui.camera().props.onIdle(viewport); await live.advance(750); await ui.settle();
  assert.equal(live.calls.prices.length, 1, 'Nationwide results cover the initial Imus/location-permission camera change');
  assert.equal(ui.controllers.length, 1, 'Location changes do not recreate the map controller');
  await live.advance(2000); ui.visibility(false); await ui.settle();
  await live.advance(sixHours); await ui.settle(); assert.equal(live.calls.prices.length, 1);
  ui.visibility(true); ui.focus(false); ui.focus(true); await ui.settle();
  const manualOverlap = ui.refresh(); await live.flush(); await ui.settle(); await manualOverlap;
  assert.equal(live.calls.prices.length, 2, 'Overlapping foreground/focus/manual events share one refresh');
  assert(live.calls.prices[1].includes(imus.id));
  await live.advance(2000); ui.focus(false); await ui.settle(); assert.equal(live.timers.size, 0);
  await live.advance(300000); assert.equal(live.calls.prices.length, 2);
  ui.focus(true); await ui.settle(); assert.equal(live.calls.prices.length, 3, 'Returning to screen bypasses still-valid prices');
  await live.advance(2000); ui.change({ active: false }); await ui.settle();
  assert.equal(live.timers.size, 0); ui.visibility(false); ui.visibility(true); await ui.settle(); assert.equal(live.calls.prices.length, 3);
  ui.change({ active: true }); await ui.settle(); assert.equal(live.calls.prices.length, 4, 'Returning from Company list forces current map prices');
  ui.dispose(); assert.equal(live.timers.size, 0);
  console.log('PASS real map lifecycle: permission/local flow, background/tab/focus pause, actual forced return reads and event deduplication');

  const cameraRace = harness(); await cameraRace.cache.loadIndex(); await cameraRace.cache.loadPrices(index.cities);
  const racing = new cameraRace.Controller(cameraRace.cache); racing.setAuthenticated(true); await racing.start();
  racing.idle(viewport, true); await cameraRace.advance(0); await cameraRace.advance(2000);
  const forcedBeforeIdle = racing.refreshAndWait();
  racing.idle(viewport, true); // Supersede the refresh before its cached index await completes.
  await cameraRace.advance(0); await forcedBeforeIdle; await cameraRace.flush();
  assert.equal(cameraRace.calls.prices.length, 2, 'Camera idle cannot downgrade a forced return refresh into cache reuse');
  racing.dispose();
  // Refresh the current view but retain other cities for ordinary panning.
  const retain = harness(); await retain.cache.loadIndex(); await retain.cache.loadPrices([imus, manila]);
  await retain.advance(2000); await Promise.all([retain.cache.loadPrices([imus], true), retain.cache.loadPrices([imus], true)]);
  assert.equal(retain.calls.prices.length, 2); assert.deepEqual(retain.calls.prices[1], [imus.id]);
  await retain.cache.loadPrices([manila]); assert.equal(retain.calls.prices.length, 2);
  const oldFeed = retain.feed([imus.id]); oldFeed.generatedAtUtc = '2026-11-09T00:00:00Z'; oldFeed.items[0].gasoline.minPrice = 1;
  // The cache receives an older generated timestamp on a later refresh: it must retain the newer value.
  const original = retain.cache.price(imus.id).gasoline.minPrice;
  const old = harness({ prices: (_v, ids, feed) => old.calls.prices.length > 1 ? oldFeed : feed(ids) });
  await old.cache.loadIndex(); await old.cache.loadPrices([imus]); await old.advance(2000); await old.cache.loadPrices([imus], true);
  assert.equal(old.cache.price(imus.id).gasoline.minPrice, original);
  const staleFeed = harness({ prices: (_v, ids, feed) => {
    const result = feed(ids); result.items.forEach(item => { item.expiresAtUtc = '2026-11-09T00:00:00Z'; }); return result;
  } });
  await staleFeed.cache.loadIndex();
  await assert.rejects(staleFeed.cache.loadPrices([imus]));
  await assert.rejects(staleFeed.cache.loadPrices([imus]));
  assert.equal(staleFeed.calls.prices.length, 1, 'Already-expired server results cannot cause immediate request loops');
  const oldFailure = deferred();
  const identities = harness({ prices: (_v, ids, feed) => identities.calls.prices.length === 1 ? oldFailure.promise : feed(ids) });
  identities.cache.setSession('first'); await identities.cache.loadIndex();
  const firstIdentity = identities.cache.loadPrices([imus]); await identities.flush();
  identities.cache.setSession('second'); const secondIdentity = identities.cache.loadPrices([imus]);
  await identities.flush(); await identities.advance(800); await secondIdentity;
  oldFailure.reject(new Error('abandoned identity')); await firstIdentity;
  await identities.advance(2000); await identities.cache.loadPrices([imus], true);
  assert.equal(identities.calls.prices.length, 3, 'An old-session failure cannot install backoff for the new identity');
  let unavailableIdentity = true;
  const sessionFailure = harness({ prices: (_v, ids, feed) => {
    if (unavailableIdentity) throw new Error('first identity offline'); return feed(ids);
  } });
  const identityUI = lifecycle(sessionFailure); await identityUI.settle();
  identityUI.camera().props.onIdle(viewport); await sessionFailure.advance(750); await identityUI.settle();
  assert.equal(sessionFailure.calls.prices.length, 1);
  unavailableIdentity = false; identityUI.session(2); await identityUI.settle();
  await sessionFailure.advance(0); await sessionFailure.advance(800); await identityUI.settle();
  assert.equal(sessionFailure.calls.prices.length, 2, 'Controller backoff must not carry over to a new identity');
  identityUI.dispose();
  console.log('PASS forced in-flight sharing, unaffected city reuse, stale-response/backoff and session isolation');

  const geometry = h.load('geometry');
  const polygon = { type: 'Feature', id: 'fixture', geometry: { type: 'Polygon', coordinates: [
    [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [4, 6], [6, 6], [6, 4], [4, 4]],
  ] } };
  assert.equal(geometry.featureIntersects(polygon, [4.5, 4.5, 5.5, 5.5]), false, 'Viewport inside a hole is excluded');
  assert.equal(geometry.featureIntersects(polygon, [9, 2, 11, 3]), true);
  assert.equal(geometry.rectangleInside(polygon, [3, 3, 7, 7]), false, 'Labels cannot cover a hole');
  assert.equal(geometry.rectangleInside(polygon, [1, 1, 2, 2]), true);
  assert(geometry.fitZoom(index.bbox, 400, 600) < geometry.fitZoom(imus.bbox, 400, 600));
  // The overview centers the country and starts closer than its padded fit on all canvases,
  // while allowing users to pan or zoom out beyond that initial framing.
  const navigationBounds = geometry.cameraBounds(index.bbox);
  assert.deepEqual(Array.from(geometry.cameraBounds([110, 5, 130, 25])), [109, 3, 135, 27],
    'Navigation limits west padding to 5% while retaining 25% east and 10% vertical room');
  for (const areaBounds of [imus.bbox, manila.bbox, index.bbox]) {
    const center = geometry.world(geometry.boundsCenter(areaBounds));
    const nw = geometry.world([areaBounds[0], areaBounds[3]]), se = geometry.world([areaBounds[2], areaBounds[1]]);
    assert(Math.abs(center[0] - (nw[0] + se[0]) / 2) < 1e-10, 'Selected areas have equal horizontal margins');
    assert(Math.abs(center[1] - (nw[1] + se[1]) / 2) < 1e-10, 'Selected areas have equal vertical margins');
  }
  const cameraCenter = geometry.world(geometry.cameraCenter(index.bbox));
  const northwest = geometry.world([index.bbox[0], index.bbox[3]]);
  const southeast = geometry.world([index.bbox[2], index.bbox[1]]);
  assert(Math.abs(cameraCenter[0] - (northwest[0] + (southeast[0] - northwest[0]) * 0.6)) < 1e-10,
    'Camera frames east of the bounding-box midpoint so the main islands move left');
  assert(Math.abs(cameraCenter[1] - (northwest[1] + southeast[1]) / 2) < 1e-10);
  for (const [width, height] of [[320, 560], [400, 600], [1200, 560]]) {
    const fittedZoom = geometry.fitZoom(index.bbox, width, height, geometry.OVERVIEW_PADDING);
    const initialZoom = fittedZoom + geometry.OVERVIEW_ZOOM_OFFSET;
    assert(2 ** (initialZoom - fittedZoom) > 1.3, 'Initial overview renders the country at least 30% larger');
    const scale = 256 * 2 ** fittedZoom;
    assert((width - (southeast[0] - northwest[0]) * scale) / 2 >= geometry.OVERVIEW_PADDING - 1e-8);
    assert((height - (southeast[1] - northwest[1]) * scale) / 2 >= geometry.OVERVIEW_PADDING - 1e-8);
    assert(geometry.fitZoom(navigationBounds, width, height, 0) < initialZoom);
    assert.equal(h.load('hierarchy').mapLevel(index, { bounds: index.bbox, width, height, zoom: initialZoom }), 'country');
  }
  assert(navigationBounds[0] < index.bbox[0] && navigationBounds[1] < index.bbox[1]);
  assert(navigationBounds[2] > index.bbox[2] && navigationBounds[3] > index.bbox[3]);
  const { rangeText, mapLabels, placeLabels: layout, labelPosition, placeDesktopCityLabels, placeDesktopProvinceLabels,
    placeFuelMapLabels } = h.load('labels');
  const placeLabels = (snapshot, selected) => layout(mapLabels(snapshot, selected), snapshot.viewport);
  assert.equal(rangeText(h.feed([imus.id]).items[0].gasoline), '₱58.20–₱62.40/L');
  assert.equal(rangeText(null), '—');
  const feature = { ...polygon, geometry: { type: 'Polygon', coordinates: [polygon.geometry.coordinates[0]] } };
  const city = { ...imus, id: 'a', bbox: [0, 0, 10, 10], labelPoint: [5, 5] };
  const price = h.feed([city.id]).items[0];
  const snap = { index: { ...index, bbox: [-180, -80, 180, 80], cities: [city, { ...city, id: 'b' }] }, detail: true, viewport: { bounds: [0, 0, 10, 10], width: 1000, height: 800, zoom: 12 },
    cities: [city, { ...city, id: 'b' }], features: [{ ...feature, id: 'a' }, { ...feature, id: 'b' }],
    pendingPriceIds: new Set(), prices: new Map([['a', price], ['b', { ...price, cityId: 'b' }]]) };
  const labels = placeLabels(snap, 'b');
  assert.equal(labels[0].id, 'b', 'Selection has collision priority');
  assert.equal(labels.length, 1, 'Hide the lower-priority card even when an alternate position would fit');
  assert.deepEqual([labels[0].position.x, labels[0].position.y], Array.from(geometry.project(city.labelPoint, snap.viewport)));
  const clipped = { bounds: [120.925, 14.36, 120.97, 14.393], width: 480, height: 500, zoom: 14 };
  assert(geometry.project(imus.labelPoint, clipped)[1] < 0, 'Original Imus label is offscreen after panning');
  const imusFeature = h.cache.feature(imus.id);
  const imusSnapshot = { index, detail: true, viewport: clipped, cities: [imus], features: [imusFeature], pendingPriceIds: new Set(),
    prices: new Map([[imus.id, h.feed([imus.id]).items[0]]]) };
  const [imusLabel] = placeLabels(imusSnapshot, imus.id);
  assert(imusLabel, 'Keep Imus in the layout while its area is visible');
  assert.deepEqual(imusLabel.center, geometry.boundsCenter(imus.bbox));
  assert(Math.abs(imusLabel.position.tailAngle + Math.PI / 2) < 0.001,
    'Show the native edge indicator pointing up toward the offscreen Imus anchor');
  const imusPrices = imusSnapshot.prices.get(imus.id);
  const [compact] = placeLabels(imusSnapshot, null);
  const neighboringCard = { ...compact, id: 'neighbor', labelPoint: [121, 14.43] };
  for (const [width, height, compactLayout] of [[360, 520, true], [1200, 700, false]]) {
    const fittedZoom = geometry.fitZoom(imus.bbox, width, height, geometry.AREA_FIT_PADDING);
    const positionsAt = (zoom, selected = imus.id) => {
      const viewport = { ...clipped, width, height, zoom };
      return placeFuelMapLabels({ labels: [compact, neighboringCard], viewport, selected, compact: compactLayout,
        level: h.load('hierarchy').mapLevel(index, viewport), sizes: new Map([[imus.id, compact], [neighboringCard.id, neighboringCard]]),
        projectPoint: ([lng]) => [lng === 121 ? width * 0.75 : width * 0.25, height / 2],
        locationControlWidth: 0, hasZoomControl: false, collisionHidden: new Set() });
    };
    assert.equal(positionsAt(fittedZoom).has(imus.id), false, 'Hide the selected card at the fitted zoom');
    assert.equal(positionsAt(fittedZoom + 0.25).has(imus.id), false, 'Keep the selected card hidden when zooming in');
    assert(positionsAt(fittedZoom - 0.25).has(imus.id), 'Restore the selected card when zooming out within Cities');
    assert.equal(positionsAt(h.load('hierarchy').zoomForLevel(index, { width, height }, 'province')).has(imus.id), false,
      'Hide the selected city card at the Provinces level');
    assert(positionsAt(fittedZoom).has(neighboringCard.id), 'Keep neighboring cards visible at the fitted zoom');
    assert(positionsAt(fittedZoom, null).has(imus.id), 'Show the same card when the city is unselected');
  }
  const displayRows = label => Array.from(label.priceRows, ({ fuel, text }) => [fuel, text]);
  assert.deepEqual(displayRows(compact), [
    ['gasoline', `₱${imusPrices.gasoline.minPrice.toFixed(2)}`],
    ['diesel', `₱${imusPrices.diesel.minPrice.toFixed(2)}`],
  ]);
  assert.equal(compact.coverage, '');
  assert.equal(compact.height, 12 + 3 * 16, 'Regular cards use a 1 px border');
  assert.match(compact.accessibilityLabel, /Gasoline lowest price .+ per liter, Diesel lowest price .+ per liter/);
  assert.deepEqual(Array.from(imusLabel.priceRows, row => row.text), [rangeText(imusPrices.gasoline), rangeText(imusPrices.diesel)]);
  assert.equal(imusLabel.coverage, h.load('labels').cityPriceLabel(imusPrices));
  const [withoutPrices] = placeLabels({ ...imusSnapshot, prices: new Map() }, imus.id);
  assert.deepEqual(withoutPrices.center, imusLabel.center, 'Cards without reports center the same area');
  assert.equal(withoutPrices.priceRows.length, 0);
  assert.equal(withoutPrices.coverage, 'No recent report');
  assert.equal(withoutPrices.accessibilityLabel, `${withoutPrices.name}, No recent report`);
  assert.equal(withoutPrices.height, imusLabel.height - 30, 'Omitting both price rows shrinks the card');
  const [unselectedWithoutPrices] = mapLabels({ ...imusSnapshot, prices: new Map() }, null);
  assert.equal(withoutPrices.width, unselectedWithoutPrices.width + 1, 'Selection adds 0.5 px to each side');
  assert.equal(withoutPrices.height, unselectedWithoutPrices.height + 1, 'Selection adds 0.5 px to the top and bottom');
  const { edgeMarker } = h.load('labels');
  const [pendingDuringPan] = mapLabels({ ...imusSnapshot, prices: new Map(), pendingPriceIds: new Set([imus.id]) }, imus.id);
  assert(pendingDuringPan.pending);
  assert.equal(pendingDuringPan.height, 24, 'Loading cards are one line tall with padding');
  assert(pendingDuringPan.width < 130, 'A short city name produces a narrow loading card');
  const panned = { ...clipped, bounds: [120.926, 14.36, 120.971, 14.393] };
  const [updatedDuringPan] = mapLabels({ ...imusSnapshot, viewport: panned }, imus.id);
  assert.equal(updatedDuringPan.labelPoint, pendingDuringPan.labelPoint, 'Keep the preferred anchor as prices arrive during a drag');
  assert.deepEqual(updatedDuringPan.priceRows, imusLabel.priceRows);
  assert.equal(updatedDuringPan.pending, false);
  const [longitude, latitude] = imus.labelPoint;
  const edgeOffset = (imusLabel.width / 2 + 24) * 0.06 / clipped.width;
  const edgeViewport = { ...clipped, bounds: [longitude - edgeOffset - 0.06, latitude - 0.015,
    longitude - edgeOffset, latitude + 0.015] };
  const [edgeCard] = mapLabels({ ...imusSnapshot, viewport: edgeViewport }, imus.id);
  assert.equal(edgeCard.name, 'City of Imus');
  assert.equal(edgeCard.edgeName, 'Imus');
  const edgePosition = labelPosition(edgeCard, edgeViewport, point => geometry.project(point, edgeViewport), []);
  assert.equal(edgePosition.width, edgeMarker.diameter, 'Use a compact circle at the right edge');
  assert.equal(edgePosition.height, edgeMarker.diameter);
  assert(Math.abs(edgePosition.tailAngle) < 0.001, 'Point directly right at the geographic anchor');
  assert.equal(edgePosition.x + edgeMarker.diameter / 2 + edgeMarker.tailLength - edgeMarker.tailOverlap,
    edgeViewport.width - 4, 'Keep the tail 4 px inside the right margin');
  const suspended = harness().load('labels');
  assert.equal(suspended.labelPosition(edgeCard, edgeViewport, point => geometry.project(point, edgeViewport), []), null,
    'Skip the edge indicator by default when the card is fully offscreen');
  assert(suspended.labelPosition({ ...edgeCard, labelPoint: [0, 0] }, edgeViewport, () => [0, 100], []),
    'Keep partially visible price cards while edge indicators are suspended');
  const [roundedCard] = mapLabels({ ...imusSnapshot, viewport: edgeViewport, prices: new Map([[imus.id, {
    ...imusPrices, gasoline: { minPrice: 60.50, maxPrice: 64.25 }, diesel: { minPrice: 81.49, maxPrice: 84 },
  }]]) }, imus.id);
  assert.deepEqual(Array.from(roundedCard.priceRows, ({ fuel, edgeText }) => [fuel, edgeText]),
    [['gasoline', '₱61'], ['diesel', '₱81']], 'Edge prices round to whole pesos in gasoline-to-diesel order');
  assert.match(roundedCard.priceRows[0].text, /₱60\.50–₱64\.25/, 'The full card still shows the exact price range');
  const centeredViewport = { ...clipped, bounds: [longitude - 0.02, latitude - 0.015, longitude + 0.02, latitude + 0.015] };
  const preferredPosition = geometry.project(imus.labelPoint, centeredViewport);
  const returned = labelPosition(edgeCard, centeredViewport, point => geometry.project(point, centeredViewport), []);
  assert.equal(returned.x, preferredPosition[0], 'The overlay returns to the preferred position even before the next price snapshot');
  assert.equal(returned.y, preferredPosition[1]);
  assert.equal(returned.tailAngle, undefined, 'Restore the normal card before the next price snapshot');
  function framePosition(label, projectFrame, placed) {
    const [x, y] = label.labelPoint, [west, screenBottom, east, screenTop] = label.bounds;
    return labelPosition({ ...label, labelPoint: [x, -y], bounds: [west, -screenBottom, east, -screenTop] },
      panned, ([x, y]) => projectFrame([x, -y]), placed);
  }
  const higherPriority = { ...edgeCard, width: 130, height: 60, labelPoint: [100, 150], bounds: [65, 160, 135, 140] };
  const lowerPriority = { ...edgeCard, width: 130, height: 60, labelPoint: [260, 150], bounds: [255, 155, 265, 145] };
  for (const offset of [0, -27, -52, -60, -20]) {
    const projectFrame = ([x, y]) => [x + offset, y];
    const first = framePosition(higherPriority, projectFrame, []);
    const second = framePosition(lowerPriority, projectFrame, first.atEdge ? [] : [first]);
    const atEdge = 100 + offset <= 73;
    assert.equal(first.x, 100 + offset, 'Keep the full card anchored throughout the pan');
    assert.equal(first.tailAngle, undefined);
    assert.equal(second.x, 260 + offset, 'The foreground card keeps its preferred position during overlap');
    assert.equal(first.atEdge, atEdge, 'Identify cards at the edge during the pan');
  }
  const cavite = ['Kawit', 'Noveleta', 'Rosario'].map(name =>
    index.cities.find(city => city.name === name && city.groupName === 'Cavite'));
  const { cityLabelControls, cityPinSize, placeMobileCityLabels } = h.load('mobile-city-labels');
  const mobileFrame = { width: 320, height: 360 };
  const screenLabel = (id, x, y, properties = {}) => ({
    ...edgeCard, id, labelPoint: [x, -y], bounds: [x - 30, -y - 30, x + 30, -y + 30], ...properties,
  });
  const pricedCity = screenLabel('priced', 154, 140);
  const secondPricedCity = screenLabel('second', 147, 117);
  const emptyCity = screenLabel('empty', 155, 163, { priceRows: [], coverage: 'No recent report' });
  const mobileSizes = new Map([
    ['priced', { width: 74, height: 52 }], ['second', { width: 100, height: 52 }],
    ['empty', { width: 110, height: 44 }], ['edge', { width: 110, height: 44 }],
  ]);
  const controls = cityLabelControls(mobileFrame, 48, true);
  const positionCities = (labels, selected = null, offset = 0, scale = 1, frame = mobileFrame) =>
    placeMobileCityLabels(labels, frame, ([x, y]) => [x * scale + offset, -y * scale],
      selected, mobileSizes, cityLabelControls(frame, 48, true));
  const sameLocation = [pricedCity, { ...emptyCity, labelPoint: pricedCity.labelPoint }];
  const overlapping = positionCities(sameLocation);
  assert.equal(overlapping.get('priced').pin, false);
  assert.equal(overlapping.get('empty').pin, true);
  const clearOf = (pin, other) => Math.abs(pin.x - other.x) >= (pin.width + other.width) / 2 ||
    Math.abs(pin.y - other.y) >= (pin.height + other.height) / 2;
  assert(clearOf(overlapping.get('empty'), overlapping.get('priced')), 'Keep the fallback pin outside the winning card');
  assert.deepEqual(Array.from(overlapping.get('empty').leader.anchor), [154, 140],
    'Tie a moved pin to the city name anchor');
  const coincidentPins = placeMobileCityLabels(sameLocation, mobileFrame, ([x, y]) => [x, -y], null, new Map(), controls);
  assert(clearOf(coincidentPins.get('empty'), coincidentPins.get('priced')), 'Keep both pins tappable at a shared anchor');
  const crowded = positionCities([emptyCity, pricedCity, secondPricedCity]);
  assert.equal(crowded.get('priced').pin, false, 'Keep the first priced card in a crowded mobile viewport');
  assert.equal(crowded.get('second').pin, true, 'Keep a second priced city as a pin when its card collides');
  assert.equal(crowded.get('empty').pin, true, 'Keep an overlapping empty report as a tappable pin');
  assert.equal(crowded.get('empty').width, cityPinSize);
  assert.equal(positionCities([pricedCity, secondPricedCity, emptyCity], 'empty').get('empty').pin, false,
    'Selecting an empty report gives it priority over priced cities');
  assert.equal(positionCities([{ ...pricedCity, outdated: true }, secondPricedCity]).get('second').pin, false,
    'Give a recent price priority over an older displayed report');
  const spaced = positionCities([screenLabel('priced', 150, 150), screenLabel('empty', 150, 200)], null, -60, 1.4);
  assert.equal(spaced.get('empty').pin, false, 'Expand a collapsed report once zoom leaves room');

  for (const [x, y] of [[6, 22], [315, 297], [170, 6], [170, 354], [4, 180], [318, 165]]) {
    const edge = positionCities([screenLabel('edge', x, y)]).get('edge');
    assert.equal(edge.pin, false, 'Place the card inward from the edge or control when it fits');
    assert.deepEqual(Array.from(edge.leader.anchor), [x, y], 'Keep the leader tied to the geographic point');
    assert(edge.x - edge.width / 2 >= 8 && edge.x + edge.width / 2 <= mobileFrame.width - 8);
    assert(edge.y - edge.height / 2 >= 8 && edge.y + edge.height / 2 <= mobileFrame.height - 8);
    for (const control of controls) {
      assert(Math.abs(edge.x - control.x) >= (edge.width + control.width) / 2 ||
        Math.abs(edge.y - control.y) >= (edge.height + control.height) / 2, 'Keep cards clear of map controls');
    }
  }
  const resizable = [screenLabel('edge', 48, 30)];
  assert.equal(positionCities(resizable, null, 0, 1, { width: 100, height: 360 }).get('edge').pin, true);
  assert.equal(positionCities(resizable).get('edge').pin, false, 'Expand a pin after a resize');
  const pannedCity = [screenLabel('edge', 25, 180)];
  assert.equal(positionCities(pannedCity, null, -36).get('edge').pin, true);
  assert.equal(positionCities(pannedCity, null, 100).get('edge').pin, false, 'Expand a pin after panning back on screen');

  for (const width of [320, 1024]) {
    for (const level of ['city', 'province']) {
      const placeWebCard = offset => placeFuelMapLabels({
        labels: [screenLabel('edge', 25, 180, { width: 130 })], viewport: { ...mobileFrame, width },
        projectPoint: ([x, y]) => [x + offset, -y], level, selected: null, sizes: mobileSizes,
        locationControlWidth: 48, hasZoomControl: true, collisionHidden: new Set(),
      }).get('edge');
      const card = placeWebCard(-36);
      assert.equal(card.width, 110, 'Use the measured card width in the web layout');
      assert.equal(card.x, -11, 'Let the web card clip at its anchor at any viewport width');
      assert.equal(card.leader, undefined);
      assert(placeWebCard(-80).tailAngle !== undefined, 'Show a web edge circle once the measured card leaves the map');
    }
  }

  const noReportSnapshot = { ...snap, index: { ...index, cities: cavite }, cities: cavite, features: [], prices: new Map() };
  const hiddenCaviteCards = new Set();
  const placeCavite = frame => {
    const labels = mapLabels({ ...noReportSnapshot, viewport: frame }, null);
    const positions = placeDesktopCityLabels(labels, frame, point => geometry.project(point, frame), [], hiddenCaviteCards);
    return labels.filter(label => positions.has(label.id) && !positions.get(label.id).pin)
      .map(label => ({ ...label, position: positions.get(label.id) }));
  };
  for (const [west, south, atEdge, circular] of [
    [120.819, 14.38, false, false],
    [120.819, 14.368, true, false],
    [120.819, 14.363, true, false],
    [120.819, 14.35, true, true],
    [120.819, 14.38, false, false],
    [120.808, 14.38, true, false],
    [120.796, 14.38, true, false],
    [120.780, 14.38, true, false],
    [120.819, 14.38, false, false],
  ]) {
    const frame = { bounds: [west, south, west + 0.105, south + 0.08], width: 360, height: 242, zoom: 14 };
    const cards = placeCavite(frame);
    const kawit = cards.find(card => card.name === 'Kawit');
    assert.equal(kawit.position.atEdge, atEdge);
    assert.equal(kawit.position.tailAngle !== undefined, circular);
    if (!circular) {
      assert(!cards.some(card => card.name === 'Noveleta'), 'Keep Noveleta hidden while Kawit’s full card crosses the edge');
    } else {
      assert(!cards.some(card => card.name === 'Noveleta'), 'Keep the clipped Noveleta card hidden after Kawit becomes a circle');
    }
    assert(cards.some(card => card.name === 'Rosario' && card.position.tailAngle === undefined),
      'Keep Rosario’s card visible throughout Kawit’s edge transition');
    for (const card of cards) {
      assert.equal(card.coverage, 'No recent report');
      if (card.position.tailAngle !== undefined) continue;
      assert.deepEqual([card.position.x, card.position.y], Array.from(geometry.project(card.labelPoint, frame)),
        `Keep ${card.name} at its own anchor as nearby cards reach the edge`);
    }
  }
  const caviteZoom = { bounds: [120.859, 14.412, 120.905, 14.446], width: 360, height: 430, zoom: 15 };
  const zoomedCards = placeCavite(caviteZoom);
  assert(zoomedCards.some(card => card.name === 'Kawit') && zoomedCards.some(card => card.name === 'Noveleta'),
    'Show both city cards again after zoom gives them room');

  const desktop = { width: 480, height: 500 };
  const binan = screenLabel('binan', 80, 40, { width: 100, height: 46 });
  const carmona = screenLabel('carmona', 184, 55, { width: 100, height: 46 });
  const hiddenCarmonaCards = new Set();
  const panCarmona = (dx, dy) => placeDesktopCityLabels([binan, carmona], desktop,
    ([x, y]) => [x + dx, -y + dy], [], hiddenCarmonaCards);
  assert.equal(panCarmona(0, 0).get('carmona')?.pin, true, 'Show Carmona as a dot when Biñan overlaps its card');
  const clippedCarmona = panCarmona(0, -66);
  assert(clippedCarmona.get('binan')?.tailAngle !== undefined, 'Biñan still becomes a circle at the edge');
  assert(!clippedCarmona.has('carmona'), 'Do not show a sliver of Carmona even when the full cards no longer collide');
  assert(panCarmona(0, -79).get('carmona')?.tailAngle !== undefined, 'Show Carmona’s circle once its card is offscreen');
  assert(!panCarmona(0, -66).has('carmona'), 'Keep Carmona’s full card hidden while it is clipped on the return pan');
  assert.equal(panCarmona(-131, 0).get('carmona')?.x, 53, 'Show Carmona when it can fit without a collision');
  assert(!panCarmona(-131, 0).get('carmona')?.pin, 'Restore the full Carmona card when it fits');
  assert.equal(panCarmona(-145, 0).get('carmona')?.x, 39, 'Let the visible Carmona card slide past the edge');

  const mendez = screenLabel('mendez', -65, 220, {
    width: 130, height: 46, bounds: [-100, -270, 30, -170], priceRows: [],
  });
  const tagaytay = screenLabel('tagaytay', 133, 260, { width: 130, height: 62 });
  const otherCircle = screenLabel('other', -65, 220, { width: 130, height: 46, bounds: [-95, -270, 40, -170] });
  const reserved = cityLabelControls(desktop, 48, true);
  const projectDesktop = ([x, y]) => [x, -y];
  const province = screenLabel('province', 184, 100, { width: 100, height: 46 });
  const neighbor = screenLabel('neighbor', 80, 100, { width: 100, height: 46 });
  const duplicateAnchor = { ...province, id: 'duplicate-anchor' };
  const crowdedProvince = { ...neighbor, id: 'crowded' };
  const provinces = placeDesktopProvinceLabels([neighbor, province, duplicateAnchor, crowdedProvince], desktop, projectDesktop, []);
  assert.equal(provinces.get('province')?.pin, true, 'Show a dot for a suppressed province card');
  assert(clearOf(provinces.get(duplicateAnchor.id), provinces.get(province.id)), 'Find a clear spot next to a dot');
  const movedProvince = provinces.get(crowdedProvince.id);
  assert(clearOf(movedProvince, provinces.get(neighbor.id)), 'Find a clear spot next to a province card');
  assert(Math.hypot(movedProvince.x - 80, movedProvince.y - 100) <= 48, 'Keep the moved dot near its province anchor');
  const compactProvinces = placeFuelMapLabels({
    labels: [neighbor, crowdedProvince], viewport: { width: 320, height: 360, zoom: 9 }, projectPoint: projectDesktop,
    level: 'province', compact: true, selected: null, sizes: new Map(), locationControlWidth: 0,
    hasZoomControl: false, collisionHidden: new Set(),
  });
  assert(clearOf(compactProvinces.get(crowdedProvince.id), compactProvinces.get(neighbor.id)),
    'Keep a compact province dot clear of the card that replaced it');
  const provinceSelected = placeDesktopProvinceLabels([province, neighbor], desktop, projectDesktop, []);
  assert(!provinceSelected.get('province')?.pin, 'Give the selected province the full card');
  assert.equal(provinceSelected.get('neighbor')?.pin, true);
  const control = { x: 184, y: 100, width: 20, height: 20 };
  assert(clearOf(placeDesktopProvinceLabels([neighbor, province], desktop, projectDesktop, [control]).get(province.id),
    control), 'Keep dots clear of map controls');
  assert(!placeDesktopProvinceLabels([neighbor, province], desktop, projectDesktop,
    [{ x: 184, y: 100, width: 100, height: 100 }]).has(province.id), 'Hide dots without a nearby clear spot');
  const desktopPositions = placeDesktopCityLabels([mendez, tagaytay, otherCircle], desktop, projectDesktop, reserved);
  const shownTagaytay = desktopPositions.get('tagaytay');
  assert.equal(shownTagaytay?.tailAngle, undefined);
  assert.equal(shownTagaytay?.x, 133, 'Keep Tagaytay at its anchor when the selected Mendez card becomes an edge circle');
  const circleFootprint = edgeMarker.diameter + 2 * (edgeMarker.tailLength - edgeMarker.tailOverlap);
  assert.deepEqual(desktopPositions.get('other'), desktopPositions.get('mendez'), 'Circles can share an edge position');
  const cityDot = screenLabel('city-dot', 90, 220, { width: 130, height: 46 });
  const coveringCard = screenLabel('covering-card', 204, 220, { width: 130, height: 46 });
  const withoutCircle = placeDesktopCityLabels([coveringCard, cityDot], desktop, projectDesktop, []);
  const withCircle = placeDesktopCityLabels([coveringCard, cityDot, mendez], desktop, projectDesktop, []);
  assert.equal(withoutCircle.get(cityDot.id)?.pin, true);
  assert.deepEqual(withCircle.get(cityDot.id), withoutCircle.get(cityDot.id), 'Keep the fallback dot anchored beside an edge circle');
  assert.deepEqual(withCircle.get(mendez.id), placeDesktopCityLabels([mendez], desktop, projectDesktop, []).get(mendez.id),
    'Keep the edge circle anchored when a fallback dot is nearby');
  const edgeCardOverlap = screenLabel('priced-edge', 43, 220, { width: 130, height: 62 });
  const stacked = placeDesktopCityLabels([mendez, edgeCardOverlap], desktop, projectDesktop, []);
  for (const id of [mendez.id, edgeCardOverlap.id]) {
    assert.equal(stacked.get(id)?.x, 43);
    assert.equal(stacked.get(id)?.y, 220, 'Keep a full card and a circle at their overlapping positions');
  }
  for (const label of [mendez, otherCircle]) {
    const circle = desktopPositions.get(label.id);
    assert(circle && circle.tailAngle !== undefined, 'Use a free position for each edge circle');
    assert.equal(circle.x, 4 + circleFootprint / 2, 'A card exiting left keeps its indicator on the left edge');
    assert.equal(circle.y, 220, 'Maintain the city’s projected height on the left edge');
    assert.equal(circle.tailAngle, Math.atan2(-label.labelPoint[1] - circle.y, label.labelPoint[0] - circle.x));
    for (const rect of reserved) {
      assert(Math.abs(circle.x - rect.x) >= (circleFootprint + rect.width) / 2 ||
        Math.abs(circle.y - rect.y) >= (circleFootprint + rect.height) / 2,
      'Keep the full edge indicator, including its tail, clear of other overlays');
    }
  }
  const blocked = placeDesktopCityLabels([mendez, tagaytay], desktop, projectDesktop,
    [{ x: desktop.width / 2, y: desktop.height / 2, ...desktop }]);
  assert(!blocked.has('mendez') && blocked.has('tagaytay'), 'Omit a circle when all placements are blocked');
  const circleInset = 4 + circleFootprint / 2;
  for (const [x, y, axis, expected] of [
    [-65, 220, 'x', circleInset], [545, 220, 'x', desktop.width - circleInset],
    [240, -23, 'y', circleInset], [240, 523, 'y', desktop.height - circleInset],
  ]) {
    const city = screenLabel('trece', x, y, { width: 130, height: 46, bounds: [-100, -550, 560, 50] });
    const controls = cityLabelControls(desktop, 0, false);
    const preferred = placeDesktopCityLabels([city], desktop, projectDesktop, controls).get(city.id);
    assert.equal(preferred?.[axis], expected, 'Use the same viewport inset on all four edges');
    const tall = axis === 'x';
    const obstacle = { ...preferred, width: tall ? 30 : 150, height: tall ? 150 : 30 };
    const moved = placeDesktopCityLabels([city], desktop, projectDesktop, [...controls, obstacle]).get(city.id);
    assert.equal(moved?.[axis], expected, 'A blocked indicator slides along its exit edge');
  }
  for (const [anchor, bounds, direction] of [
    [[-65, 240], [-95, 270, 20, 200], [-1, 0]],
    [[240, -30], [200, 20, 270, -80], [0, -1]],
    [[240, 530], [200, 570, 270, 490], [0, 1]],
    [[-30, -30], [-45, 20, 30, -50], [-1, -1]],
  ]) {
    const marker = framePosition({ ...higherPriority, labelPoint: anchor, bounds }, point => point, []);
    const dx = anchor[0] - marker.x, dy = anchor[1] - marker.y;
    assert.deepEqual([Math.sign(dx), Math.sign(dy)], direction);
    assert(Math.abs(Math.cos(marker.tailAngle) - dx / Math.hypot(dx, dy)) < 0.001 &&
      Math.abs(Math.sin(marker.tailAngle) - dy / Math.hypot(dx, dy)) < 0.001,
    'Rotate the tail toward the off-screen anchor, including at a corner');
    const tailRadius = edgeMarker.diameter / 2 + edgeMarker.tailLength - edgeMarker.tailOverlap;
    const tipX = marker.x + tailRadius * Math.cos(marker.tailAngle);
    const tipY = marker.y + tailRadius * Math.sin(marker.tailAngle);
    const margin = Math.min(tipX, tipY, panned.width - tipX, panned.height - tipY);
    assert(margin >= 4 - 0.001, 'Keep the rotated tip within the map inset');
    if (!direction[0] || !direction[1]) {
      assert(Math.abs(margin - 4) < 0.001, 'Use the same 4 px tip gap on straight edges');
    }
  }
  for (const [anchor, bounds] of [
    [[60, 240], [40, 260, 80, 220]],
    [[420, 240], [400, 260, 440, 220]],
    [[240, 25], [220, 45, 260, 5]],
    [[240, 475], [220, 495, 260, 455]],
  ]) {
    const position = framePosition({ ...higherPriority, labelPoint: anchor, bounds }, point => point, []);
    assert(position.atEdge, 'Detect the full card crossing each map edge');
    assert.deepEqual([position.x, position.y], anchor, 'Keep the card anchored as its edges are clipped');
    assert.equal(position.tailAngle, undefined, 'Keep the full card when its area is visible');
  }
  const { edgeLabelPosition } = h.load('labels');
  const longArea = { ...higherPriority, width: 100, height: 60, bounds: [-1000, -1000, 1000, 1000] };
  for (const [x, y, expected] of [
    [-49, 150, 'card'], [-50, 150, 'circle'], [-145, 150, 'circle'], [-146, 150, 'hidden'],
    [-122, -102, 'hidden'], [-110, -90, 'circle'], [300, -127, 'hidden'],
    [-145, 150, 'circle'], [-49, 150, 'card'],
  ]) {
    const position = labelPosition({ ...longArea, labelPoint: [x, -y] }, panned, ([lng, lat]) => [lng, -lat], []);
    const actual = !position ? 'hidden' : position.tailAngle === undefined ? 'card' : 'circle';
    assert.equal(actual, expected, 'Use the gap from the card even while its long city boundary intersects the map');
  }
  const markerAtGap = gap => {
    const anchor = [-50 - gap, 150];
    return edgeLabelPosition(anchor, { x: anchor[0], y: anchor[1], width: 100, height: 60 }, panned);
  };
  const opacityAtGap = gap => markerAtGap(gap)?.opacity;
  assert.equal(opacityAtGap(0), 1);
  assert.equal(opacityAtGap(48), 0.5);
  assert(opacityAtGap(24) > opacityAtGap(48) && opacityAtGap(72) < opacityAtGap(48));
  assert(opacityAtGap(95) > 0 && opacityAtGap(95) < 0.01);
  assert.equal(opacityAtGap(96), undefined);
  assert.equal(markerAtGap(0).scale, 1);
  assert.equal(markerAtGap(48).scale, 0.9);
  const nearLimit = markerAtGap(95);
  assert(nearLimit.scale > 0.8 && nearLimit.scale < 0.801);
  assert.deepEqual([nearLimit.width, nearLimit.height], [60, 60]);

  for (const { labelPoint: anchor, width, height, circle } of [
    { labelPoint: [-49.75, 150], width: 100, height: 60, circle: false },
    { labelPoint: [-50, 150], width: 100, height: 60, circle: true },
    { labelPoint: [-70, 150], width: 100, height: 60, circle: true },
    { labelPoint: [-44.75, 150], width: 90, height: 60, circle: false },
    { labelPoint: [-45, 150], width: 90, height: 60, circle: true },
    { labelPoint: [200, -29.75], width: 100, height: 60, circle: false },
    { labelPoint: [200, -30], width: 100, height: 60, circle: true },
    { labelPoint: [-9, 0], width: 100, height: 60, circle: false },
    { labelPoint: [-49.75, -29.75], width: 100, height: 60, circle: false },
    { labelPoint: [-49.75, -30], width: 100, height: 60, circle: true },
  ]) {
    const [x, y] = anchor;
    const card = { ...higherPriority, labelPoint: anchor, width, height, bounds: [-100, 180, 250, -20] };
    const position = framePosition(card, point => point, []);
    assert.equal(position.tailAngle !== undefined, circle, 'Switch to an edge circle only after the card has fully left the map');
    assert.equal(!!edgeLabelPosition(anchor, { x, y, width, height }, panned), circle,
      'Use the same visibility rule for native live camera frames');
  }
  const caviteCity = index.cities.find(city => city.name === 'City of Cavite');
  const caviteCityGeometry = JSON.parse(fs.readFileSync(path.join(dataRoot, caviteCity.fileId + '.geojson'), 'utf8'))
    .features.find(feature => feature.id === caviteCity.id);
  const peninsula = { bounds: [120.87, 14.44, 120.93, 14.51], width: 360, height: 450, zoom: 15 };
  const [caviteLabel] = mapLabels({ ...noReportSnapshot, index: { ...index, cities: [caviteCity] }, viewport: peninsula }, caviteCity.id);
  assert(geometry.containsFeature(caviteCityGeometry, caviteLabel.labelPoint));
  assert(caviteLabel.labelPoint[0] >= peninsula.bounds[0], 'Anchor the Cavite City card on the peninsula near Kawit');
  assert.deepEqual(caviteLabel.center, caviteLabel.labelPoint, 'Center card taps on the peninsula also');

  const muntinlupa = index.cities.find(city => city.name === 'City of Muntinlupa');
  const rightEdgeFrame = ([lng, lat], width, gap, zoom) => {
    const pixelsPerDegree = 256 * 2 ** zoom / 360;
    const east = lng - (width / 2 + gap) / pixelsPerDegree;
    return { bounds: [east - 960 / pixelsPerDegree, lat - 0.04, east, lat + 0.04], width: 960, height: 600, zoom };
  };
  const fadeHarness = harness({ edgeIndicators: true });
  const fadeLabels = fadeHarness.load('labels').mapLabels;
  const edgeSelections = [];
  const fadeUI = lifecycle(fadeHarness, { onLocationChange: (_location, cityId) => edgeSelections.push(cityId) });
  await fadeUI.settle();
  const fadeController = fadeUI.controllers[0];
  await fadeHarness.cache.loadPrices([muntinlupa]);
  for (const [selected, width] of [[muntinlupa.id, 134], [null, 100]]) {
    let previousOpacity = 1;
    let previousScale = 1;
    for (const gap of [selected ? 12 : 30, 65, 95, 97]) {
      const frame = rightEdgeFrame(muntinlupa.labelPoint, width, gap, 12);
      assert(!geometry.intersects(muntinlupa.bbox, frame.bounds), 'Muntinlupa has already left the map');
      fadeController.idle(frame);
      const label = fadeLabels(fadeController.snapshot, selected).find(label => label.id === muntinlupa.id);
      assert.equal(label.priceRows.length, 2, 'Keep cached prices throughout the edge transition');
      const circle = placeDesktopCityLabels([{ ...label, width }], frame, point => geometry.project(point, frame),
        cityLabelControls(frame, 48, true)).get(muntinlupa.id);
      if (gap > 96) {
        assert.equal(circle, undefined, 'Remove the circle once the card exceeds the fade distance');
        continue;
      }
      assert(circle?.tailAngle !== undefined, 'Keep the circle after the geographic bounds leave');
      assert(circle.opacity < previousOpacity && circle.scale < previousScale, 'Fade and shrink with card distance');
      previousOpacity = circle.opacity;
      previousScale = circle.scale;
    }
    assert(previousOpacity < 0.001 && Math.abs(previousScale * 60 - 48) < 0.01, 'Approach the target opacity and size');
  }
  fadeController.idle(rightEdgeFrame(muntinlupa.labelPoint, 100, 48, 12));
  await fadeUI.settle();
  fadeUI.camera().props.onSelect(muntinlupa.id);
  assert.deepEqual(edgeSelections, [muntinlupa.id], 'Tapping an edge circle can still select the offscreen city');
  fadeUI.dispose();
  const caviteEdgeFrame = rightEdgeFrame(caviteLabel.labelPoint, caviteLabel.width, 48, 15);
  const caviteEdgeSnapshot = { ...noReportSnapshot, index: { ...index, cities: [caviteCity] }, viewport: caviteEdgeFrame };
  const [caviteEdge] = placeLabels(caviteEdgeSnapshot, caviteCity.id);
  assert(caviteEdge?.position.tailAngle !== undefined, 'Use the peninsula card to place the Cavite City edge circle');
  assert(Math.abs(caviteEdge.position.opacity - 0.5) < 0.001, 'Fade Cavite City based on the peninsula card distance');

  const [noReport] = placeLabels({ ...imusSnapshot, prices: new Map([[imus.id,
    { ...imusPrices, status: 'unavailable', gasoline: null, diesel: null }]]) }, imus.id);
  assert.equal(noReport.pending, false, 'A confirmed empty report has no skeleton');
  assert.equal(noReport.coverage, 'No recent report');
  for (const [missing, fuel, name] of [['gasoline', 'diesel', 'Diesel'], ['diesel', 'gasoline', 'Gasoline']]) {
    const partialSnapshot = { ...imusSnapshot, prices: new Map([[imus.id, { ...imusPrices, [missing]: null }]]) };
    const [partial] = placeLabels(partialSnapshot, imus.id);
    assert.deepEqual(displayRows(partial), [[fuel, rangeText(imusPrices[fuel])]]);
    assert.equal(partial.priceRows[0].fuelLabel, name);
    assert.equal(partial.height, imusLabel.height, 'One fuel column still needs a name and price line');
    const [compactPartial] = placeLabels(partialSnapshot, null);
    assert.deepEqual(displayRows(compactPartial), displayRows(compact).filter(([grade]) => grade === fuel));
    assert.equal(compactPartial.coverage, '');
    assert.equal(compactPartial.height, compact.height);
    assert(compactPartial.width < compact.width, 'Removing one fuel column narrows the card');
  }
  const hierarchy = h.load('hierarchy');
  for (const [width, height] of [[400, 600], [1200, 560]]) {
    const base = geometry.fitZoom(index.bbox, width, height, 35);
    const provinceDrillDown = { parentLevel: 'region', parentZoom: 6.2, level: 'province', zoom: 8.25 };
    const southernLuzon = { bounds: [119.5, 13.25, 123.1, 15.05], width, height };
    const levelsAt = (zoom, drillDown) => hierarchy.mapLevel(index, { ...southernLuzon, zoom }, drillDown);
    assert.equal(levelsAt(9.14, provinceDrillDown), 'province', 'The transition in the recording keeps province cards');
    assert.equal(levelsAt(9.56, provinceDrillDown), 'province', 'Wait for a closer basemap before showing city cards');
    assert.equal(levelsAt(10, provinceDrillDown), 'city', 'Manual zoom reaches Cities at local scale');
    for (const zoom of [10.20, 10.41, 10.62, 10.83, 11.03]) {
      const viewport = { ...southernLuzon, zoom };
      assert.equal(hierarchy.mapLevel(index, viewport, provinceDrillDown), 'city');
      assert(hierarchy.showMapStations(index, viewport, provinceDrillDown), 'Station pins may appear alongside city cards');
      assert(!hierarchy.showMapStationCards(index, viewport, provinceDrillDown), 'Station cards cannot replace city cards at this zoom');
      const labels = mapLabels({ ...snap, index, viewport, drillDown: provinceDrillDown, prices: new Map([[imus.id, imusPrices]]) }, imus.id);
      const positions = placeFuelMapLabels({ labels, viewport, level: 'city', selected: imus.id, compact: width < 900,
        projectPoint: point => geometry.project(point, viewport), sizes: new Map(labels.map(label => [label.id, label])),
        locationControlWidth: 0, hasZoomControl: false, collisionHidden: new Set() });
      assert(labels.some(label => positions.has(label.id) && !positions.get(label.id).pin), 'Cities has visible city cards');
    }
    assert(!hierarchy.showMapStationCards(index, { ...southernLuzon, zoom: 14.49 }, provinceDrillDown));
    assert(hierarchy.showMapStationCards(index, { ...southernLuzon, zoom: 14.5 }, provinceDrillDown), 'Station cards start at street zoom');
    for (const level of ['country', 'island', 'region', 'province', 'city']) {
      const zoom = hierarchy.zoomForLevel(index, { width, height }, level);
      assert.equal(hierarchy.mapLevel(index, { bounds: imus.bbox, width, height, zoom }), level, `Level button must reach ${level} at ${width}px`);
      assert.equal(hierarchy.mapLevel(index, { bounds: imus.bbox, width, height, zoom: Math.round(zoom) }), level, 'Native whole-number zoom must stay within the requested band');
    }
    for (const [offset, expected] of [[0, 'country'], [1, 'island'], [2.5, 'region'], [4, 'province']]) {
      assert.equal(hierarchy.mapLevel(index, { bounds: index.bbox, width, height, zoom: base + offset }), expected);
    }
    assert.equal(levelsAt(Math.max(10, base + 5.5)), 'city');
  }
  assert.equal(hierarchy.mapAreas(index, 'country').length, 1);
  const islands = hierarchy.mapAreas(index, 'island');
  assert.equal(islands.length, 3);
  assert.equal(islands.reduce((sum, area) => sum + area.members.length, 0), index.cities.length);
  assert.equal(hierarchy.areaIdentity(imus, 'province')[1], 'Cavite Province');
  const provinceAreas = hierarchy.mapAreas(index, 'province');
  assert.equal(provinceAreas.length, 82);
  assert(provinceAreas.every(area => area.id.startsWith('province:') && /\bProvince\b/.test(area.name)));
  assert(provinceAreas.some(area => area.name === 'Mountain Province'), 'Keep existing Province suffixes');
  const quezon = provinceAreas.find(area => area.name === 'Quezon Province');
  const lucena = index.cities.find(city => city.name === 'City of Lucena');
  assert(!quezon.members.includes(lucena), 'Quezon’s administrative price rollup excludes Lucena');
  assert(geometry.inBox(lucena.labelPoint, hierarchy.provinceBrowseBounds(index, quezon)));
  const palawan = hierarchy.mapAreas(index, 'province').find(area => area.name === 'Palawan Province');
  const palawanViewport = { width: 390, height: 560, zoom: 7 };
  assert(geometry.fitZoom(palawan.bbox, palawanViewport.width, palawanViewport.height, geometry.AREA_FIT_PADDING) < 10);
  const palawanCamera = hierarchy.areaCamera(palawan, palawanViewport, 'province');
  assert.equal(palawanCamera.zoom, geometry.fitZoom(palawan.bbox, palawanViewport.width, palawanViewport.height,
    geometry.AREA_FIT_PADDING), 'Opening a large province keeps its full extent in view');
  const [palawanX, palawanY] = geometry.world(palawanCamera.center);
  const palawanScale = 256 * 2 ** palawanCamera.zoom;
  assert(palawan.members.some(city => {
    const [x, y] = geometry.world(city.labelPoint);
    return Math.abs(x - palawanX) * palawanScale < palawanViewport.width / 2 &&
      Math.abs(y - palawanY) * palawanScale < palawanViewport.height / 2;
  }), 'The closer camera still frames a city or municipality in the selected province');
  const caviteProvince = hierarchy.mapAreas(index, 'province').find(area => area.name === 'Cavite Province');
  const browseZoom = (width, height) => hierarchy.areaCamera(caviteProvince, { width, height, zoom: 7 }, 'province').zoom;
  assert(browseZoom(320, 640) < browseZoom(1200, 560), 'A narrow map uses a wider view');
  assert(browseZoom(1200, 260) < browseZoom(1200, 560), 'A short map uses a wider view');
  assert.equal(hierarchy.mapAreas(index, 'region').length, 18);
  const country = hierarchy.mapAreas(index, 'country')[0];
  const ranges = hierarchy.areaPrices(country, { prices: new Map([
    [imus.id, h.feed([imus.id]).items[0]],
    [manila.id, { ...h.feed([manila.id]).items[0], gasoline: { minPrice: 40, maxPrice: 90, currency: 'PHP', unit: 'liter' }, diesel: null }],
  ]) });
  assert.equal(ranges.gasoline.minPrice, 40);
  assert.equal(ranges.gasoline.maxPrice, 90);
  assert.equal(ranges.diesel.minPrice, 50, 'Missing diesel reports do not contribute zero');
  assert.equal(ranges.reported, 2);
  assert.equal(ranges.complete, false);
  const estimatedPrice = { ...h.feed([imus.id]).items[0], priceKind: 'estimated', asOf: '2026-11-18',
    weekStart: '2026-11-03', weekEnd: '2026-11-09' };
  const estimatedRange = hierarchy.areaPrices({ members: [imus] }, { prices: new Map([[imus.id, estimatedPrice]]) });
  assert.equal(estimatedRange.estimated, 1);
  assert.match(h.load('labels').priceLabel(estimatedRange), /^Estimated · Nov 18$/);
  const outdatedRange = hierarchy.areaPrices({ members: [imus] }, { prices: new Map([[imus.id,
    { ...estimatedPrice, priceKind: 'doe_reported', isOutdated: true }]]) });
  assert.match(h.load('labels').priceLabel(outdatedRange), /^DOE reported.*Outdated$/);
  const mixedRange = hierarchy.areaPrices(country, { prices: new Map([
    [imus.id, estimatedPrice], [manila.id, { ...h.feed([manila.id]).items[0], priceKind: 'doe_reported' }],
  ]) });
  assert.equal(h.load('labels').priceLabel(mixedRange), 'Includes estimates', 'Aggregate ranges must disclose estimates');
  const premiumOnly = { ...estimatedPrice, gasoline: null, diesel: null,
    gasoline95: { minPrice: 55, maxPrice: 81, currency: 'PHP', unit: 'liter' } };
  const premiumRanges = hierarchy.areaPrices(country, { prices: new Map([[imus.id, premiumOnly]]) });
  assert.equal(premiumRanges.gasoline95.maxPrice, 81, 'An area summary includes premium-only reports');
  assert.equal(premiumRanges.reported, 1);
  assert.equal(h.load('labels').priceLabel(premiumRanges), 'Estimated');
  const overview = { ...snap, index, detail: false, features: [], viewport: { bounds: index.bbox, width: 1200, height: 560,
    zoom: geometry.fitZoom(index.bbox, 1200, 560, 35) } };
  const countryLabels = placeLabels(overview, null);
  assert.equal(countryLabels.length, 1, 'National overview shows a single card');
  assert.equal(countryLabels[0].name, 'Philippines');
  for (const level of ['country', 'island', 'region', 'province', 'city']) {
    const labelsAtWidth = width => {
      const viewport = { ...overview.viewport, width, zoom: hierarchy.zoomForLevel(index, { width, height: 560 }, level) };
      return mapLabels({ ...overview, viewport, prices: new Map([[imus.id, imusPrices]]) }, null);
    };
    const [card] = labelsAtWidth(1200);
    assert.deepEqual(Array.from(card.priceRows, row => row.fuelLabel), ['Gasoline', 'Diesel'], level);
    assert.equal(card.height, 12 + 3 * 16, level);
    const measured = { width: 185, height: 28 };
    const placed = placeFuelMapLabels({ labels: [card], viewport: overview.viewport, level, selected: null,
      projectPoint: () => [600, 280], sizes: new Map([[card.id, measured]]), locationControlWidth: 0,
      hasZoomControl: false, collisionHidden: new Set() }).get(card.id);
    assert.deepEqual([placed.width, placed.height], [measured.width, measured.height], level);
    const [narrowCard] = labelsAtWidth(200);
    assert.equal(narrowCard.id, card.id, level);
    assert.equal(narrowCard.height, card.height, level);
    assert.equal(narrowCard.width, Math.min(card.width, 184), level);
    if (level === 'region') {
      const [first, second, third] = labelsAtWidth(1200);
      const labels = [first, { ...second, labelPoint: first.labelPoint }, third];
      const positions = placeFuelMapLabels({ labels, viewport: overview.viewport, level, selected: null,
        projectPoint: point => point === third.labelPoint ? [950, 280] : [600, 280],
        sizes: new Map(labels.map(label => [label.id, { width: 160, height: 60 }])),
        locationControlWidth: 0, hasZoomControl: false, collisionHidden: new Set() });
      assert.deepEqual([...positions.keys()], labels.map(label => label.id), 'All region cards are rendered');
      assert.equal(positions.get(first.id).opacity, 1, 'The front region card stays fully opaque');
      assert.equal(positions.get(second.id).opacity, 0.5, 'A background region card is shown at 50% opacity');
      assert(positions.get(second.id).y > positions.get(first.id).y, 'A fully covered card gains an exposed tap target');
      assert.equal(positions.get(third.id).opacity, 1, 'A separate region card stays fully opaque');
    }
  }
  const denseCities = Array.from({ length: 30 }, (_, i) => ({ ...city, id: String(i), bbox: [4.99, 4.99, 5.01, 5.01] }));
  const dense = { ...snap, index: { ...snap.index, cities: denseCities }, cities: denseCities,
    prices: new Map(denseCities.map(c => [c.id, { ...price, cityId: c.id }])) };
  const sparse = placeLabels(dense, '29');
  assert.equal(sparse[0].id, '29', 'Selected card retains collision priority');
  assert.equal(sparse.length, 1, 'Colliding city cards are suppressed');
  const fallbackCity = { ...city, name: '', groupName: 'Cavite' };
  const fallback = placeLabels({ ...snap, index: { ...snap.index, cities: [fallbackCity] }, cities: [fallbackCity] }, null);
  assert.equal(fallback[0].name, 'Cavite');
  // Fetch all members of a visible area, including cities outside the viewport.
  const national = harness();
  const nc = new national.Controller(national.cache); nc.setAuthenticated(true); await nc.start();
  nc.idle(overview.viewport, true); await national.advance(0);
  assert.equal(national.calls.prices[0].length, index.cities.length);
  assert.equal(national.calls.files.length, 0, 'Overview does not download unselected city polygons');
  assert.deepEqual(Array.from(nc.snapshot.features, feature => feature.id), [country.id],
    'The national outline is available to tap before selection');

  const baguio = index.cities.find(city => city.name === 'City of Baguio');
  const tuba = index.cities.find(city => city.name === 'Tuba' && city.groupName === 'Benguet');
  const cebu = index.cities.find(city => city.groupName === 'Cebu' && city.name === 'City of Naga');
  const davao = index.cities.find(city => city.name === 'City of Davao');
  for (const width of [390, 1200]) {
    const drill = harness();
    const locationChanges = [];
    const areaSelections = [];
    const ui = lifecycle(drill, {
      onLocationChange: (location, cityId) => locationChanges.push([location, cityId]),
      onAreaSelectionChange: area => areaSelections.push(area),
    });
    await ui.settle();
    const renderer = () => ui.camera().props;
    const viewport = { ...overview.viewport, width };
    const cameraViewport = (center, zoom) => {
      const [x, y] = geometry.world(center);
      const scale = 256 * 2 ** zoom;
      const dx = viewport.width / (2 * scale), dy = viewport.height / (2 * scale);
      const longitude = x => x * 360 - 180;
      const latitude = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
      return { ...viewport, zoom, bounds: [longitude(x - dx), latitude(y + dy), longitude(x + dx), latitude(y - dy)] };
    };
    const resetTo = async (level, button) => {
      pressMapButton(ui, button);
      await ui.settle();
      renderer().onIdle({ ...viewport, zoom: hierarchy.zoomForLevel(index, viewport, level) });
      await ui.settle();
      assert.equal(renderer().snapshot.drillDown, undefined);
    };
    const openFromPill = async (button, expectedFocus) => {
      pressMapButton(ui, button);
      await ui.settle();
      const focus = renderer().zoomFocus;
      assert.deepEqual([focus.zoom, ...focus.center], [expectedFocus.zoom, ...expectedFocus.center],
        `${button} uses the same zoom and center as its parent card`);
      renderer().onIdle({ ...viewport, zoom: focus.zoom }, focus);
      await ui.settle();
      assert(ui.nodes().find(node => node.props.accessibilityLabel === button).props['aria-pressed']);
      assert.equal(renderer().snapshot.drillDown.parentId, undefined, 'Level pills clear the area filter');
    };
    const tapMapArea = async areaId => {
      const { snapshot, zoomFocus, focusBounds } = renderer();
      const locationCount = locationChanges.length;
      const areaCount = areaSelections.length;
      renderer().onAreaPress(areaId);
      await ui.settle();
      assert.equal(renderer().selected, areaId, 'A map tap highlights the area immediately');
      await new Promise(resolve => setTimeout(resolve, 280));
      await ui.settle();
      assert.equal(renderer().zoomFocus, zoomFocus, 'A map tap schedules no camera move');
      assert.equal(renderer().focusBounds, focusBounds);
      assert.equal(renderer().snapshot.viewport, snapshot.viewport);
      assert.equal(renderer().snapshot.drillDown, snapshot.drillDown, 'A map tap stays at the current level and scope');
      assert.equal(locationChanges.length, locationCount, 'A map tap keeps the fuel price location');
      assert.equal(areaSelections.length, areaCount, 'A map tap keeps the Fuel area heading');
    };
    const tapArea = async (level, areaId, nextButton) => {
      const area = hierarchy.mapAreas(index, level).find(area => area.id === areaId);
      assert(mapLabels(renderer().snapshot, null).some(label => label.id === areaId));
      if (level === 'city') await drill.cache.loadBoundaries(area.members);
      const startingZoom = renderer().snapshot.viewport.zoom;
      renderer().onSelect(areaId);
      await ui.settle();
      assert.equal(renderer().selected, areaId, 'The tapped area is highlighted before the zoom command');
      assert.equal(renderer().outlineOnlySelection, false, 'The card tap keeps the filled highlight before the zoom');
      assert.equal(areaSelections.at(-1).name, area.name, 'The first tap updates the Fuel area');
      assert.equal(areaSelections.at(-1).id, areaId, 'Fuel area gets the exact card identity');
      assert.equal(areaSelections.at(-1).members.length, area.members.length, 'Fuel area gets all cities in the card');
      assert.equal(renderer().zoomFocus, null);
      if (level !== 'city') assert(renderer().snapshot.features.some(feature => feature.id === areaId),
        'The selected area has a boundary to highlight before the camera moves');
      assert.equal(hierarchy.mapLevel(index, renderer().snapshot.viewport, renderer().snapshot.drillDown), level);
      await new Promise(resolve => setTimeout(resolve, 280));
      await ui.settle();
      const focus = renderer().zoomFocus;
      const { zoom, center, animate } = focus;
      if (areaId === 'island:Luzon') {
        assert.equal(zoom, 6.2, 'Luzon opens at the reference zoom');
        assert.deepEqual([...center], [121.68, 14.35]);
      } else {
        if (level === 'country') assert(zoom > startingZoom && zoom <= startingZoom + 0.4, 'Nationwide zooms in only slightly');
        if (level === 'province') {
          assert(zoom <= 11, `${area.name} opens Cities within the browse zoom cap`);
          const view = cameraViewport(center, zoom);
          assert(area.members.some(city => geometry.inBox(city.labelPoint, view.bounds)), 'The browse view frames a member city');
        } else {
          if (level !== 'country') {
            const fittedZoom = geometry.fitZoom(area.bbox, viewport.width, viewport.height, geometry.AREA_FIT_PADDING);
            assert.equal(zoom, level === 'region' && nextButton === 'Show cities' ? Math.min(11, fittedZoom) : fittedZoom);
          }
          assert.deepEqual([...center], [...geometry.boundsCenter(area.bbox)]);
        }
      }
      assert.equal(animate, true);
      renderer().onMove({ ...viewport, zoom });
      renderer().onIdle({ ...viewport, zoom });
      await ui.settle();
      assert(mapLabels(renderer().snapshot, null).some(label => label.id === areaId), 'The parent stays visible until its camera command settles');
      // Keep neighboring areas in view to check the hierarchy filter independently of the camera crop.
      renderer().onIdle({ ...viewport, zoom }, focus);
      await ui.settle();
      assert.equal(renderer().areaZooming, false);
      if (level === 'province') {
        const view = cameraViewport(center, zoom);
        const { snapshot, selected } = renderer();
        assert(!hierarchy.showMapStations(index, view, snapshot.drillDown),
          `${area.name} keeps station groups hidden at the browse zoom`);
        const labels = mapLabels({ ...snapshot, viewport: view }, selected);
        const positions = placeFuelMapLabels({ labels, viewport: view, level: 'city', compact: width < 900, selected,
          projectPoint: point => geometry.project(point, view), sizes: new Map(labels.map(label => [label.id, label])),
          locationControlWidth: 0, hasZoomControl: false, collisionHidden: new Set() });
        assert([...positions.values()].some(position => !position.pin), `${area.name} shows a city card to tap`);
      }
      assert.equal(renderer().selected, areaId, 'The card area stays selected after the zoom');
      assert.equal(renderer().outlineOnlySelection, true, 'The settled highlight uses only the outline');
      const { selectionOutline, snapshot } = renderer();
      assert(selectionOutline?.id === areaId || snapshot.features.some(feature => feature.id === areaId),
        'The selected boundary remains available after the zoom');
      if (level === 'country') assert.equal(selectionOutline?.id, areaId,
        'The Philippines outline remains visible alongside the island group boundaries');
      assert(ui.nodes().find(node => node.props.accessibilityLabel === nextButton).props['aria-pressed']);
    };
    const countryZoom = hierarchy.zoomForLevel(index, viewport, 'country');
    const manualZoom = async zoom => {
      renderer().onCameraGesture();
      renderer().onMove({ ...viewport, zoom });
      await ui.settle();
      renderer().onIdle({ ...viewport, zoom });
      await ui.settle();
    };
    const cardIds = () => Array.from(mapLabels(renderer().snapshot, renderer().selected), label => label.id);
    const openCities = async () => {
      pressMapButton(ui, 'Show cities');
      await ui.settle();
      const focus = renderer().zoomFocus;
      const view = cameraViewport(focus.center, focus.zoom);
      renderer().onIdle(view, focus);
      await ui.settle();
      const { snapshot, selected } = renderer();
      assert.equal(hierarchy.mapLevel(index, view, snapshot.drillDown), 'city');
      assert.equal(snapshot.drillDown.parentId, undefined);
      assert.equal(hierarchy.showMapStations(index, view, snapshot.drillDown), false, 'The Cities pill gives city cards priority');
      const labels = mapLabels(snapshot, selected);
      const positions = placeFuelMapLabels({ labels, viewport: view, level: 'city', compact: width < 900, selected,
        projectPoint: point => geometry.project(point, view), sizes: new Map(labels.map(label => [label.id, label])),
        locationControlWidth: 0, hasZoomControl: false, collisionHidden: new Set() });
      assert(labels.some(label => label.name && positions.has(label.id) && !positions.get(label.id).pin),
        'The Cities pill displays a city or municipality name in the settled viewport');
      assert(hierarchy.showMapStations(index, { ...view, zoom: view.zoom + 1 }, snapshot.drillDown), 'Zooming in reveals stations');
      return focus;
    };
    renderer().onIdle(cameraViewport(manila.labelPoint, countryZoom));
    await ui.settle();
    pressMapButton(ui, 'Show provinces');
    await ui.settle();
    const initialProvinceFocus = renderer().zoomFocus;
    const manilaCenter = geometry.boundsCenter(manila.bbox);
    assert.deepEqual([...initialProvinceFocus.center], [...manilaCenter], 'Provinces centers on Manila without location access');
    renderer().onIdle(cameraViewport(initialProvinceFocus.center, initialProvinceFocus.zoom), initialProvinceFocus);
    await ui.settle();
    assert(ui.nodes().find(node => node.props.accessibilityLabel === 'Show provinces').props['aria-pressed']);
    assert(cardIds().length > 0, 'Opening Provinces near Metro Manila shows nearby provinces');
    assert(cardIds().every(id => id.startsWith('province:')), 'Opening Provinces never shows city cards');

    const oceanCenter = [118.7, 16.5];
    const emptyCityView = cameraViewport(oceanCenter, Math.round(hierarchy.zoomForLevel(index, viewport, 'city')));
    assert.equal(hierarchy.visibleAreas(index, emptyCityView).length, 0, 'This view would zoom into water');
    renderer().onIdle(cameraViewport(oceanCenter, countryZoom));
    await ui.settle();
    const oceanFocus = await openCities();
    assert.deepEqual([...oceanFocus.center], [...manilaCenter], 'Cities centers on Manila when the map was over water');
    const landView = cameraViewport(imus.labelPoint, emptyCityView.zoom + 1);
    renderer().onIdle(landView);
    await ui.settle();
    const landFocus = await openCities();
    assert.deepEqual([...landFocus.center], [...manilaCenter], 'Cities centers on Manila after panning to a different city');
    assert(cardIds().includes(manila.id));
    const settledCityView = renderer().snapshot.viewport;
    await resetTo('country', 'Show nationwide');
    await manualZoom(settledCityView.zoom);
    renderer().onIdle(settledCityView);
    await ui.settle();
    assert(hierarchy.showMapStations(index, settledCityView, renderer().snapshot.drillDown));
    pressMapButton(ui, 'Show cities');
    await ui.settle();
    assert.equal(renderer().zoomFocus, null, 'An already-framed Cities view needs no camera movement');
    assert(!hierarchy.showMapStations(index, settledCityView, renderer().snapshot.drillDown), 'Cities restores city cards at the same zoom');
    renderer().onIdle({ ...viewport, zoom: countryZoom });
    await ui.settle();
    await resetTo('country', 'Show nationwide');
    const countryDrillCamera = hierarchy.areaCamera(country, { ...viewport, zoom: countryZoom }, 'country');
    await openFromPill('Show island groups', countryDrillCamera);
    await resetTo('country', 'Show nationwide');
    renderer().onSelect(country.id);
    await ui.settle();
    renderer().onCameraGesture();
    await new Promise(resolve => setTimeout(resolve, 280));
    await ui.settle();
    assert.equal(renderer().zoomFocus, null, 'A manual gesture cancels the pending zoom');
    assert.equal(renderer().selected, country.id, 'An interrupted zoom keeps the country selected');
    await tapArea('country', country.id, 'Show island groups');
    const islandFocus = renderer().zoomFocus;
    await manualZoom(countryZoom);
    assert.deepEqual(cardIds(), [country.id], 'Zooming out from a single-tap drill-down restores the Philippines card');
    assert(ui.nodes().find(node => node.props.accessibilityLabel === 'Show nationwide').props['aria-pressed']);
    await manualZoom(hierarchy.zoomForLevel(index, viewport, 'city'));
    await openFromPill('Show island groups', islandFocus);
    await resetTo('country', 'Show nationwide');
    for (const sample of [cebu, davao, imus]) {
      await tapArea('country', country.id, 'Show island groups');
      assert.deepEqual(new Set(mapLabels(renderer().snapshot, null).map(label => label.name)), new Set(['Luzon', 'Visayas', 'Mindanao']));
      const [islandId] = hierarchy.areaIdentity(sample, 'island');
      await tapArea('island', islandId, 'Show regions');
      const regions = hierarchy.mapAreas(index, 'region').filter(area => hierarchy.areaIdentity(area.members[0], 'island')[0] === islandId);
      const labels = mapLabels(renderer().snapshot, null);
      assert.deepEqual(new Set(labels.map(label => label.id)), new Set(regions.map(area => area.id)));
      const { center, zoom } = renderer().zoomFocus;
      const [centerX, centerY] = geometry.world(center);
      const scale = 256 * 2 ** zoom;
      const positions = placeFuelMapLabels({ labels, viewport: { ...viewport, zoom }, level: 'region', selected: null,
        projectPoint: point => {
          const [x, y] = geometry.world(point);
          return [(x - centerX) * scale + viewport.width / 2, (y - centerY) * scale + viewport.height / 2];
        }, sizes: new Map(), locationControlWidth: 0, hasZoomControl: false, collisionHidden: new Set() });
      assert.deepEqual(new Set(positions.keys()), new Set(regions.map(area => area.id)), `${islandId} shows all region cards after fitting`);
      await openCities();
      await openFromPill('Show regions', { center, zoom });
      const allRegionIds = new Set(hierarchy.mapAreas(index, 'region').map(area => area.id));
      assert.deepEqual(new Set(cardIds()), allRegionIds, 'Regions after Cities includes cards outside the last island group');
      assert.deepEqual(new Set(Array.from(renderer().snapshot.features, feature => feature.id)), allRegionIds);
      await resetTo('country', 'Show nationwide');
    }
    await tapArea('country', country.id, 'Show island groups');
    await tapArea('island', 'island:Luzon', 'Show regions');
    const [regionId] = hierarchy.areaIdentity(imus, 'region');
    await tapArea('region', regionId, 'Show provinces');
    assert(!cardIds().includes(manila.id), 'The region card scopes Provinces to that region');
    await openFromPill('Show provinces', initialProvinceFocus);
    assert.deepEqual(new Set(cardIds()), new Set(hierarchy.mapAreas(index, 'province').map(area => area.id)),
      'The Provinces pill includes areas outside the last region even when pressed at the active level');
    const [provinceId] = hierarchy.areaIdentity(imus, 'province');
    await tapMapArea(provinceId);
    await tapArea('province', provinceId, 'Show cities');
    assert.equal(locationChanges.at(-1)[0].scope, 'province', 'The province tap updates the shared location');
    const cities = new Set(index.cities.filter(city => hierarchy.areaIdentity(city, 'province')[0] === provinceId).map(city => city.id));
    assert.deepEqual(new Set(mapLabels(renderer().snapshot, null).map(label => label.id)), cities);
    await tapMapArea(imus.id);
    await tapArea('city', imus.id, 'Show cities');
    assert(hierarchy.showMapStations(index, renderer().snapshot.viewport, renderer().snapshot.drillDown));
    assert.equal(locationChanges.at(-1)[1], imus.id);
    await openFromPill('Show provinces', initialProvinceFocus);
    assert(!cardIds().includes(lucena.id), 'Provinces has no separate Lucena card');
    await tapArea('province', quezon.id, 'Show cities');
    assert.equal(locationChanges.at(-1)[0].province, 'Quezon', 'The map title does not change the DOE location key');
    assert(cardIds().includes(lucena.id), 'Quezon’s Cities view includes Lucena');
    const quezonFocus = renderer().zoomFocus;
    assert(geometry.inBox(lucena.labelPoint, cameraViewport(quezonFocus.center, quezonFocus.zoom).bounds));
    assert(!cardIds().includes(manila.id), 'Quezon’s Cities view excludes NCR');
    assert(!cardIds().includes(imus.id), 'Quezon’s Cities view excludes another province');
    await tapArea('city', lucena.id, 'Show cities');
    assert.equal(locationChanges.at(-1)[1], lucena.id);
    assert(hierarchy.showMapStations(index, renderer().snapshot.viewport, renderer().snapshot.drillDown));

    const ncr = hierarchy.areaIdentity(manila, 'region')[0];
    await openFromPill('Show regions',
      hierarchy.areaCamera(islands.find(area => area.id === 'island:Luzon'), viewport, 'island'));
    await tapArea('region', ncr, 'Show cities');
    assert(cardIds().includes(manila.id), 'NCR opens its cities directly');
    assert(!cardIds().includes(lucena.id));

    const cavite = hierarchy.mapAreas(index, 'province').find(area => area.id === provinceId);
    const imusLocation = { city: 'Imus', province: 'Cavite' };
    ui.change({ locationPermission: 'granted', userLocation: imusLocation,
      userCoordinates: { longitude: imus.labelPoint[0], latitude: imus.labelPoint[1] } });
    await ui.settle();
    const nearbyRegion = hierarchy.mapAreas(index, 'region').find(area => area.id === regionId);
    await openFromPill('Show provinces', {
      center: geometry.boundsCenter(cavite.bbox),
      zoom: Math.min(initialProvinceFocus.zoom, hierarchy.areaCamera(nearbyRegion, viewport, 'region').zoom),
    });
    const localCityFocus = await openCities();
    assert.deepEqual([...localCityFocus.center], [...geometry.boundsCenter(imus.bbox)], 'Cities centers on the device city');

    ui.change({ locationPermission: 'blocked', location: imusLocation, manualLocation: imusLocation });
    await ui.settle();
    await openFromPill('Show provinces', initialProvinceFocus);
    const deniedCityFocus = await openCities();
    assert.deepEqual([...deniedCityFocus.center], [...manilaCenter], 'Blocked access uses Manila even with a previous fix and manual selection');
    ui.dispose();
  }
  console.log('PASS map tap highlights, fuel card drill-down, scoped children, direct tabs, and city selection at desktop and mobile widths');
  for (const [level, offset] of [['island', 1], ['region', 2.5], ['province', 4]]) {
    nc.idle({ ...overview.viewport, zoom: overview.viewport.zoom + offset }, true);
    const displayed = nc.snapshot.features;
    const byId = new Map(displayed.map(f => [f.id, f]));
    assert.deepEqual(new Set(byId.keys()), new Set(hierarchy.mapAreas(index, level).map(area => area.id)),
      `Every ${level} must already have a tap target when the zoom level changes`);
    for (const city of index.cities) {
      if (level === 'province' && !city.provinceId) continue;
      const [areaId] = hierarchy.areaIdentity(city, level);
      assert(geometry.containsFeature(byId.get(areaId), city.labelPoint), `${areaId} must still contain ${city.name}`);
    }
    for (const sample of [imus, cebu, davao, baguio, tuba]) {
      const hits = displayed.filter(f => geometry.containsFeature(f, sample.labelPoint));
      if (level === 'province' && !sample.provinceId) {
        assert.equal(hits.length, 0, 'Independent city land has no administrative province target');
        continue;
      }
      const expected = hierarchy.areaIdentity(sample, level)[0];
      assert.deepEqual(Array.from(hits, f => f.id), [expected], `Tapping ${sample.name} selects only its ${level}`);
      nc.select(expected);
      assert.equal(placeLabels(nc.snapshot, expected)[0]?.id, expected, 'A selected polygon receives the matching price card');
    }
    assert(!displayed.some(f => geometry.containsFeature(f, [119.1, 15])), 'Offshore water should have no tap target');
    if (level === 'province') {
      const cavite = byId.get(hierarchy.areaIdentity(imus, level)[0]);
      assert(geometry.polygons(cavite.geometry).some(rings =>
        geometry.insidePolygon(imus.labelPoint, rings) && geometry.insidePolygon(bacoor.labelPoint, rings)),
      'Adjacent cities share one province polygon with no internal city outline');
      // Baguio has no city selection target while browsing Provinces.
      nc.idle({ ...overview.viewport, bounds: baguio.bbox, zoom: overview.viewport.zoom + offset });
      assert(!nc.snapshot.features.some(f => f.id === baguio.id));
      assert(!nc.snapshot.features.some(f => f.id === cavite.id), 'Panning removes offscreen provinces');
    }
    await national.advance(750);
    assert.equal(national.calls.files.length, 0, `Tapping a ${level} should not require detailed city downloads`);
  }
  nc.idle({ ...viewport, bounds: imus.bbox }, true); await national.advance(0);
  assert(nc.snapshot.features.some(f => f.id === imus.id), 'Zooming into cities restores detailed city tap targets');
  assert(national.calls.files.includes(imus.fileId));
  nc.dispose();
  console.log('PASS land and card selection at island, region and province zooms, independent-city holes and city detail');
  console.log('PASS rectangle intersections, holes, camera zoom, exact price text and label collision/zoom policies');
})().catch(error => { console.error(error); process.exitCode = 1; });

const stationHarness = harness();
const { guardMapClicks } = stationHarness.load('map-drag.web');
const dragDocument = new EventTarget();
const dragHost = Object.assign(new EventTarget(), { ownerDocument: dragDocument });
const clickGuard = guardMapClicks(dragHost);
const pointer = (target, type, x, y, detail = 0) => target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
  pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y, detail,
}));
const pressCard = () => pointer(dragHost, 'pointerdown', 100, 100);
const releaseCard = (x, y) => pointer(dragDocument, 'pointerup', x, y);
const clickCard = () => pointer(dragHost, 'click', 100, 100, 1);
pressCard();
assert(pointer(dragDocument, 'pointermove', 100, 64), 'Movement is still available to pan the map');
pointer(dragDocument, 'pointermove', 100, 100);
releaseCard(100, 100);
assert(dragHost.dispatchEvent(new Event('click', { cancelable: true })), 'Keyboard activation still works after dragging');
assert(!clickCard(), 'Releasing back on the original card after dragging does not activate it');
pressCard();
releaseCard(102, 102);
assert(clickCard(), 'A fresh click with slight movement activates the card');
pressCard();
releaseCard(100, 84);
assert(!clickCard(), 'Release coordinates also detect a drag when the browser coalesces movement');
pressCard();
clickGuard.dragStarted();
releaseCard(100, 100);
assert(!clickCard(), 'A map-reported drag suppresses the release click');
pressCard();
pointer(dragDocument, 'pointercancel', 100, 100);
assert(!clickCard(), 'Cancelling a pointer gesture prevents activation');
clickGuard.dispose();

const { cityForStation, cityStations, stationBoundary, stationClusterZoom, stationMarkers, stationOverlayCandidates } = stationHarness.load('stations');
const { containsFeature, MAX_ZOOM, world } = stationHarness.load('geometry');
const stationFeatures = [...new Set([imus.fileId, bacoor.fileId])].flatMap(file =>
  JSON.parse(fs.readFileSync(path.join(dataRoot, file + '.geojson'), 'utf8')).features);
const imusBoundary = stationBoundary(stationFeatures, imus.id);
const bacoorBoundary = stationBoundary(stationFeatures, bacoor.id);
assert(imusBoundary && bacoorBoundary, 'Both adjacent city boundaries are available');
const [west, south, east, north] = imus.bbox;
const stationView = { bounds: [Math.min(west, bacoor.bbox[0]), Math.min(south, bacoor.bbox[1]),
  Math.max(east, bacoor.bbox[2]), Math.max(north, bacoor.bbox[3])], zoom: 12, width: 1000, height: 700 };
const cityMarkers = stationMarkers(stationView);
const streetMarkers = stationMarkers({ ...stationView, zoom: 16 });
const individualView = { ...stationView, zoom: MAX_ZOOM };
const individuals = stationMarkers(individualView);
const imusIndividuals = cityStations(imusBoundary, imus.bbox);
const bacoorIndividuals = cityStations(bacoorBoundary, bacoor.bbox);
assert(imusIndividuals.length && bacoorIndividuals.length, 'Both cities have mapped stations');
const visibleIds = new Set(individuals.flatMap(marker =>
  marker.members?.map(station => station.id) ?? [marker.id.replace(/^group:/, '')]));
assert(imusIndividuals.every(station => visibleIds.has(station.id)));
assert(bacoorIndividuals.every(station => visibleIds.has(station.id)), 'Visible pins include stations across the city boundary');
assert.equal(cityForStation(bacoorIndividuals[0], [imus, bacoor], id => stationBoundary(stationFeatures, id))?.id, bacoor.id);
assert(imusIndividuals.every(({ lng, lat }) => containsFeature(imusBoundary, [lng, lat])));
assert(cityMarkers.every(marker => visibleIds.has(marker.id.replace(/^group:/, ''))),
  'Every visible cluster is drawn at the mapped station that anchors it');
assert.deepEqual(stationMarkers(stationView), cityMarkers, 'Panning back restores the same clusters');
assert(streetMarkers.length > cityMarkers.length, 'Stations open up at street zoom');
assert(streetMarkers.some(marker => marker.count === 1), 'Street zoom shows individual stations');
for (const marker of streetMarkers.filter(marker => marker.count > 1)) {
  assert.equal(marker.members.length, marker.count, 'Every grouped station is available in the price panel');
}
const { stationPriceLookup, stationCard, stationHasCard } = stationHarness.load('station-prices');
assert.deepEqual([1, 4, 2, 5, 3].map(count => ({ count })).filter(stationHasCard).map(pin => pin.count),
  [1, 2, 3], 'Use each pin’s station count, even when more than three pins are visible');
const lookup = stationPriceLookup([
  { oilCompany: 'FLYING V', fuelGrade: 'DIESEL', minPricePerLiter: 81.49, maxPricePerLiter: 81.50 },
  { oilCompany: 'Flying-V', fuelGrade: 'RON 91', minPricePerLiter: 61, maxPricePerLiter: 64.60 },
  { oilCompany: 'Flying V', fuelGrade: 'RON 91', minPricePerLiter: 62, maxPricePerLiter: 65 },
  { oilCompany: 'FLYING V', fuelGrade: 'RON 95', minPricePerLiter: 62, maxPricePerLiter: 65.60 },
  { oilCompany: 'PETRON', fuelGrade: 'DIESEL', minPricePerLiter: 83, maxPricePerLiter: 83 },
]);
assert.deepEqual(Array.from(lookup('FlyingV Anabu').rows, row => [row.label, row.price]),
  [['Gasoline 91', '61.00–65.00'], ['Gasoline 95', '62.00–65.60'], ['Diesel', '81.49–81.50']]);
assert.deepEqual(Array.from(lookup('Petron').rows, row => row.price), ['—', '—', '83.00']);
const { fuelNozzles } = stationHarness.load('../fuel/nozzles');
assert.deepEqual(Array.from(lookup('FlyingV Anabu').rows, row => fuelNozzles[row.fuel]),
  ['@/assets/images/fuel-nozzles/gasoline-green.png', '@/assets/images/fuel-nozzles/gasoline-red.png',
    '@/assets/images/fuel-nozzles/diesel-yellow.png']);
assert.equal(lookup('Petron').rows[1].fuel, 'gasoline95', 'The RON 95 icon stays red even when the price is missing');
assert.equal(lookup('Petron Gasul'), undefined);
assert.equal(lookup('Petronized Fuel'), undefined);
assert.equal(lookup('Flying V and Petron'), undefined);
assert.equal(lookup('Fuel station'), undefined);
const namedStation = { id: 'local', name: 'Anabu Service Station', count: 1, lng: 180, lat: 200 };
const pricedStation = { id: 'flying-v', name: 'Flying V Anabu', count: 1, lng: 420, lat: 200 };
const pricing = { lookup, source: { label: 'City estimate' }, open() {} };
const unpricedCard = stationCard(namedStation, pricing);
assert.equal(unpricedCard.names[0], namedStation.name);
assert.equal(unpricedCard.status, 'Prices unavailable');
assert.equal(stationCard(pricedStation, { lookup }).status, 'Prices unavailable', 'Names are visible before the price feed loads');
assert.equal(stationCard(pricedStation, pricing).names[0], 'Flying V Anabu', 'Use the branch name on priced stations too');
const pricedPreview = stationCard(pricedStation, pricing);
assert.deepEqual(Array.from(pricedPreview.rows, ({ label, price }) => [label, price]),
  [['Gas', '₱61.00'], ['Diesel', '₱81.49']], 'Single cards show the low ends for Gas 91 and Diesel');
assert.equal(pricedPreview.status, undefined, 'The price source remains in details');

const namedGroup = stationCard({ ...namedStation, count: 2, members: [namedStation, pricedStation] }, pricing);
assert.deepEqual(Array.from(namedGroup.names), ['Anabu Service Station', 'Flying V Anabu']);
assert.equal(namedGroup.status, 'View prices for 2 stations');
assert.equal(namedGroup.rows.length, 0, 'Keep fuel prices off two-station cards');
const petron = { ...namedStation, id: 'petron', name: 'Petron' };
const globalOil = { ...pricedStation, id: 'global-oil', name: 'Global Oil' };
const comparisonPair = { ...petron, count: 2, members: [petron, globalOil] };
const imusPrices = { cityId: 'imus', label: 'DOE city range', prices: [
  { oilCompany: 'Petron', fuelGrade: 'RON 91', minPricePerLiter: 65, maxPricePerLiter: 70 },
  { oilCompany: 'Petron', fuelGrade: 'DIESEL', minPricePerLiter: 68, maxPricePerLiter: 72 },
  { oilCompany: 'Global Oil', fuelGrade: 'RON 91', minPricePerLiter: 66, maxPricePerLiter: 71 },
] };
const bacoorPrices = { cityId: 'bacoor', label: 'City estimate', prices: [
  { oilCompany: 'Global Oil', fuelGrade: 'RON 91', minPricePerLiter: 62, maxPricePerLiter: 68 },
] };
const comparisonPricing = { ...pricing, priceFor: member => member === petron ? imusPrices : bacoorPrices };
assert.equal(stationCard(comparisonPair, comparisonPricing).rows.length, 0, 'Even fully priced groups use the compact card');
assert.equal(stationCard({ ...comparisonPair, count: 3 }, comparisonPricing).status, 'View prices for 3 stations');

const { stationOverlayVisibility, stationPinLayers, stationPinLayout, stationPinOverlaps, stationPinRectangle, stationPinsOverlap } = stationHarness.load('station-pin');
const { stationPairFrontId, stationPinOpensDetails } = stationHarness.load('station-prices');
const group = (...names) => ({
  ...namedStation, count: names.length, members: names.map((name, i) => ({ ...namedStation, id: String(i), name })),
});
const fourStations = group('Petron Makati', 'Caltex', 'Shell C5 North', 'Seaoil');
const fiveStations = group('Petron Makati', 'Petron Corporation', 'Caltex', 'Shell C5 North', 'Seaoil');
const mixedFan = group('Petron Gasul', 'Unioil', 'Gasso');
const fanBrands = station => Array.from(stationPinLayout(station).pins, ({ brand }) => brand?.logo).filter(Boolean).reverse();
assert.deepEqual(fanBrands(fourStations), ['petron', 'caltex', 'shell'], 'Four distinct companies still show only three logos');
assert.deepEqual(fanBrands(fiveStations), ['petron', 'caltex', 'shell'],
  'Large fans show the first distinct brands in station details order');
assert.deepEqual(fanBrands(group('Independent fuel depot', 'Petron Gasul')), []);
assert.deepEqual(fanBrands(group('Petron', 'Petron Corporation', 'Petron Makati')), ['petron']);
assert.deepEqual(fanBrands(mixedFan), ['unioil', 'gasso']);
assert.equal(stationPinLayout(mixedFan).pins.length, 3, 'A missing logo fills a slot with a generic pin');
assert.equal(stationPinLayout(group('Petron', 'Petron Corporation', 'Petron Makati')).pins.length, 3,
  'Three stations with the same brand still fill the fan');
const unbrandedFan = group('Independent fuel depot', 'Petron Gasul', 'Unbranded station');
assert.equal(stationPinLayout(unbrandedFan).pins.length, 3, 'A three-station group can display three generic pins');
assert.equal(stationPinOpensDetails(unbrandedFan), false,
  'Generic pins preserve the zoom action for an unpriced city group');
assert.equal(stationPinOpensDetails(mixedFan), false, 'Small branded fans expand into single pins');
assert.equal(stationPinOpensDetails(fiveStations), true, 'Large branded fans open every station even before prices load');
const compactFan = stationPinLayout(fiveStations);
const [rightPin, leftPin, centerPin] = compactFan.pins;
assert(leftPin.x < centerPin.x && centerPin.x < rightPin.x);
assert.equal(centerPin.x - leftPin.x, rightPin.x - centerPin.x, 'The fan overlaps the center pin symmetrically');
assert(centerPin.x - leftPin.x < 16, 'Side logos sit close enough to overlap the front pin');
assert.equal(centerPin.x + 20, compactFan.anchor.x, 'The tighter fan keeps the front pin anchored');
const pairLayout = stationPinLayout(comparisonPair);
const [rightPairPin, leftPairPin] = pairLayout.pins;
assert.equal(rightPairPin.x - leftPairPin.x, 10, 'Two station pins overlap');
assert.equal(rightPairPin.angle, -leftPairPin.angle, 'Their tilt is symmetric');
assert.equal(rightPairPin.y, leftPairPin.y, 'Their logos are vertically aligned');
assert.equal((rightPairPin.x + leftPairPin.x) / 2 + 20, pairLayout.anchor.x, 'The two pins share a centered anchor');
assert.equal(pairLayout.badge.x, pairLayout.anchor.x, 'The count sits on the centerline');
assert.equal(stationPairFrontId(comparisonPair, comparisonPricing), globalOil.id);
assert.equal(stationPairFrontId(comparisonPair, { ...pricing, priceFor: member => member === globalOil ? bacoorPrices : undefined }), globalOil.id,
  'Prefer the station with a known Gas price');
assert.equal(stationPairFrontId(comparisonPair, { ...pricing, priceFor: () => undefined }), undefined,
  'Without Gas prices the original order remains stable');
const tiedPrices = { ...bacoorPrices, prices: bacoorPrices.prices.map(row => ({ ...row, minPricePerLiter: 65 })) };
assert.equal(stationPairFrontId(comparisonPair, { ...pricing, priceFor: member => member === petron ? imusPrices : tiedPrices }), undefined,
  'Equal Gas prices keep the original order');
assert.equal(stationPinLayers(pairLayout, globalOil.id).at(-1), rightPairPin, 'The cheaper pin moves forward without changing sides');
assert.equal(stationPinLayout(group('Petron', 'Unbranded station')).pins.length, 2,
  'Include a generic pin for an unbranded member');
assert.equal(stationPinOverlaps([180, 200], compactFan,
  [{ x: 204, y: 175, width: 10, height: 10 }]), true, 'Collision checks include the compact side pins');
assert.equal(stationPinOverlaps([180, 200], compactFan,
  [{ x: 215, y: 175, width: 10, height: 10 }]), false, 'The narrower fan reserves less space');

// Drive two live projection draws and ensure existing station elements move with the map.
class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.style = {};
    this.attributes = {};
  }
  getBoundingClientRect() {
    assert.equal(this.hidden, false, 'Measure cards even when a previous draw hid them');
    this.measureCount = (this.measureCount ?? 0) + 1;
    return this.children.some(child => child.textContent === 'Prices unavailable')
      ? { width: 132, height: 38 } : { width: 158, height: 80 };
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  appendChild(child) { this.children.push(child); child.parent = this; }
  append(...children) { children.forEach(child => this.appendChild(child)); }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  addEventListener(name, callback) { this[name] = callback; }
  remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
}
class Button extends Element {}
const webHarness = harness({ globals: {
  HTMLButtonElement: Button,
  document: { createElement: tag => tag === 'button' ? new Button(tag) : new Element(tag) },
  google: { maps: { OverlayView: { preventMapHitsFrom() {} } } },
} });
const webCards = webHarness.load('station-cards.web');
const { createStationPin, renderStationPin } = webHarness.load('station-marker.web');
const webFan = createStationPin(fiveStations, true);
assert.equal(webFan.tag, 'button');
assert.match(webFan.style.cssText, /position:absolute/, 'Station pins remain positioned without the stylesheet');
assert.equal(webFan.children.length, 4, 'A group has three branded layers and one count badge');
assert.equal(webFan.children.at(-1).textContent, '5', 'The badge shows every station in the group');
assert.match(webFan.children.at(-2).children[1].children[0].children[0].src, /petron\.png$/, 'The first brand is in front');
const pinLogoFrame = webFan.children.at(-2).children[1].children[0];
assert.match(pinLogoFrame.style.cssText, /overflow:hidden/);
assert.equal(pinLogoFrame.children[0].width, 16, 'A station pin logo has an explicit size');
const webMixedFan = createStationPin(mixedFan, true);
assert.equal(webMixedFan.children.length, 4, 'The selected fan renders three pin layers and its badge');
assert.equal(webMixedFan.children[0].children.length, 1, 'The generic layer renders without a logo');
assert.equal(webMixedFan.children.at(-1).textContent, '3');
const webPair = createStationPin(comparisonPair, false, stationPairFrontId(comparisonPair, comparisonPricing));
const logoSource = layer => layer.children[1].children[0].children[0].src;
assert.equal(webPair.children.length, 3, 'A pair displays two pins and its count');
assert.match(logoSource(webPair.children.at(-2)), /globaloil\.png$/, 'The cheaper Gas price paints in front');
assert.equal(webPair.children.at(-1).style.left, '21px');
const globalOilPosition = webPair.children.at(-2).style.cssText;
renderStationPin(webPair, comparisonPair, false);
assert.match(logoSource(webPair.children.at(-2)), /petron\.png$/);
assert.equal(webPair.children[0].style.cssText, globalOilPosition, 'Changing the front pin preserves its position');

const rootElement = new Element('div');
const draw = webCards.createStationCards();
let opened;
const webPricing = { ...pricing, open: station => { opened = station; } };
const frame = { root: rootElement, viewport: { width: 600, height: 420 }, origin: [0, 0],
  projectPoint: point => point };
draw(frame, [namedStation, pricedStation], webPricing);
const [unpricedElement, pricedElement] = rootElement.children;
assert.equal(unpricedElement.tag, 'button');
unpricedElement.click();
assert.equal(opened, namedStation, 'An unpriced station card still opens station details');
assert.equal(unpricedElement.children[0].children[0].textContent, namedStation.name);
assert.equal(unpricedElement.children[1].textContent, 'Prices unavailable');
assert.equal(pricedElement.tag, 'button');
assert.match(pricedElement.style.cssText, /width:max-content;position:absolute/, 'Station cards remain positioned without the stylesheet');
const [logoFrame, branchName] = pricedElement.children[0].children;
assert.match(logoFrame.children[0].src, /flyingv\.png$/, 'Unselected station cards resolve logos from branch names');
assert.equal(logoFrame.children[0].width, 14, 'A station price card logo has an explicit size');
assert.equal(branchName.textContent, pricedStation.name);
assert.equal(pricedElement.attributes['aria-pressed'], 'false');
const fuelColumns = pricedElement.children[1].children;
assert.deepEqual(fuelColumns.map(column => column.children.map(child => child.textContent)),
  [['Gas', '₱61.00'], ['Diesel', '₱81.49']], 'The web preview puts each fuel name above its price');
assert(fuelColumns.every(column => column.style.cssText.includes('flex-direction:column')));
const { mapLabelFuelColors } = stationHarness.load('labels');
assert.deepEqual(fuelColumns.map(column => column.children[0].style.color),
  [mapLabelFuelColors.gasoline, mapLabelFuelColors.diesel], 'Color follows the fuel labels');
assert(fuelColumns.every(column => column.children[1].style.color === undefined),
  'Amounts retain the card’s text color');

pricedElement.click();
assert.equal(opened, pricedStation);
assert.equal(pricedElement.style.transform, 'translate3d(272px, 208px, 0)', 'Position the price card using its measured width');
assert.equal(pricedElement.style.width, undefined, 'Leave the price card width free to fit the price ranges');
assert.equal(pricedElement.style.height, undefined, 'Leave the price card height free to grow');
assert.equal(unpricedElement.style.transform, 'translate3d(58px, 208px, 0)', 'The card corner sits close to the pin tip');
draw({ ...frame, projectPoint: ([x, y]) => [x + 7, y + 3] }, [namedStation, pricedStation], webPricing);
assert.equal(rootElement.children[0], unpricedElement, 'Dragging moves the mounted name card');
assert.equal(rootElement.children[1], pricedElement, 'Dragging moves the mounted price card');
assert.equal(pricedElement.measureCount, 1, 'Panning reuses the measured size');
assert.equal(unpricedElement.style.transform, 'translate3d(65px, 211px, 0)');
assert.equal(unpricedElement.children.length, 2, 'Station cards render without a tail');
const panPriceCard = (dx, dy) => draw({
  ...frame, projectPoint: ([x, y]) => [x + dx, y + dy],
}, [namedStation, pricedStation], webPricing);
panPriceCard(-354, 0);
assert.equal(pricedElement.hidden, false, 'The card can be partially visible at the left edge');
assert.equal(pricedElement.style.transform, 'translate3d(-82px, 208px, 0)', 'Clipping does not push the card inward');
panPriceCard(175, 0);
assert.equal(pricedElement.hidden, false, 'The card can be partially visible at the right edge');
assert.equal(pricedElement.style.transform, 'translate3d(447px, 208px, 0)', 'The card keeps its pin-relative offset');
panPriceCard(-425, 0);
assert.equal(pricedElement.hidden, false, 'A card remains visible after its pin anchor leaves the left edge');
panPriceCard(-430, 0);
assert.equal(pricedElement.hidden, true, 'The card hides when its trailing edge leaves the map');
panPriceCard(190, 0);
assert.equal(pricedElement.hidden, false, 'The card can remain visible after its pin anchor leaves the right edge');
panPriceCard(0, -207);
assert.equal(pricedElement.hidden, false, 'A card stays visible below an anchor beyond the top edge');
panPriceCard(0, 110);
assert.equal(pricedElement.hidden, false, 'Attribution does not hide the entire card');
panPriceCard(0, 211);
assert.equal(pricedElement.hidden, false, 'The last visible pixel at the bottom is retained');
panPriceCard(0, 212);
assert.equal(pricedElement.hidden, true, 'A card hides after fully crossing the bottom edge');
panPriceCard(0, 0);
assert.equal(pricedElement.style.transform, 'translate3d(272px, 208px, 0)', 'Panning back restores the same card position');

const { stationMapBrand } = stationHarness.load('../fuel/station-brands');
assert.equal(stationMapBrand('Caltex')?.logo, 'caltex');
assert.equal(stationMapBrand('Shell C5 North')?.logo, 'shell');
assert.equal(stationMapBrand('Petron Gasul'), undefined);
assert.equal(stationMapBrand('Shell Petron'), undefined);
assert.equal(stationMapBrand('Gasso Laurel')?.logo, 'gasso');
assert.equal(stationMapBrand('GALAXi Petroleum')?.logo, 'galaxi');
assert.equal(stationMapBrand('Fil Oil Total Gas Station')?.logo, 'totalenergies');
assert.equal(stationMapBrand('Gazz Macatad')?.logo, 'petrogazz');
assert.equal(stationMapBrand('Gazz Up'), undefined);
assert.equal(stationMapBrand('AgRa Gas Station')?.logo, 'agragas');
assert.equal(stationMapBrand('Fuel Express', 'group:traffic_a/13704802')?.logo, 'fuelexpress');
assert.equal(stationMapBrand('Fuel Express', 'traffic_a/23672314'), undefined, 'Leave an unverified Fuel Express operator unbranded');
assert.equal(stationMapBrand('Quantum Fuel Express'), undefined);
assert.equal(stationMapBrand('Fuzion')?.logo, 'fuzion');
assert.equal(stationMapBrand('Fusion'), undefined, 'Keep Fusion and Fuzion separate');
assert.deepEqual(fanBrands({ ...namedStation, name: 'Gasso Laurel' }), ['gasso'], 'Standalone pins show the brand too');
assert.deepEqual(fanBrands({ ...namedStation, id: 'group:traffic_a/13704802', name: 'Fuel Express' }), ['fuelexpress']);

draw(frame, [namedStation, pricedStation], { ...webPricing, selection: { ...pricedStation, id: 'group:flying-v' } });
assert.equal(rootElement.children[1], pricedElement, 'Selection updates the mounted card');
assert.equal(pricedElement.attributes['aria-pressed'], 'true', 'Selection persists when zoom changes a single pin ID');
assert.equal(unpricedElement.style.borderColor, '#65778e');
draw(frame, [namedStation, pricedStation], webPricing);
assert.equal(pricedElement.attributes['aria-pressed'], 'false', 'Closing details clears card selection');
draw({ ...frame, viewport: { ...frame.viewport, width: 580 } }, [namedStation, pricedStation], webPricing);
assert.equal(pricedElement.measureCount, 2, 'A map resize remeasures the card');
assert.equal(pricedElement.style.maxWidth, '564px');
draw(frame, [], undefined);
assert.equal(rootElement.children.length, 0, 'Leaving the street view removes station cards');
draw(frame, [comparisonPair], { ...comparisonPricing, open: webPricing.open });
const pairElement = rootElement.children[0];
assert.equal(pairElement.tag, 'button');
assert.deepEqual(pairElement.children.map(child => child.children.at(-1)?.textContent ?? child.textContent),
  ['Petron', 'Global Oil', 'View prices for 2 stations'], 'A pair shows only its branded rows and the action');
assert.match(pairElement.children[0].children[0].children[0].src, /petron\.png$/);
pairElement.click();
assert.equal(opened, comparisonPair, 'The grouped card opens prices for both stations');
draw({ ...frame, viewport: { ...frame.viewport, width: 225 } }, [comparisonPair],
  { ...comparisonPricing, priceFor: () => undefined });
assert.equal(rootElement.children[0], pairElement, 'A narrow map and missing data keep the same compact card mounted');
draw(frame, [], undefined);

const crowdedFrame = { ...frame, projectPoint: ([x]) => [x === namedStation.lng ? 300 : 310, 200] };
draw(crowdedFrame, [namedStation, pricedStation], webPricing);
const [crowdedName, crowdedPrice] = rootElement.children;
assert.equal(crowdedPrice.style.transform, 'translate3d(162px, 208px, 0)', 'The priced card gets first choice in the interior');
assert.notEqual(crowdedName.style.transform, 'translate3d(178px, 208px, 0)', 'A name-only card avoids the priced card');
draw(frame, [], undefined);
draw(crowdedFrame, [namedStation, pricedStation], { ...webPricing, selection: namedStation });
assert.equal(rootElement.children[0].style.transform, 'translate3d(178px, 208px, 0)', 'A selected card gets first choice');
assert.notEqual(rootElement.children[1].style.transform, 'translate3d(162px, 208px, 0)', 'A priced card avoids the selected card');
// Start with clipped, neighboring cards like the bottom-left stations in the recording.
const { placeStationCards } = stationHarness.load('station-card-layout');
const nearbyCards = [stationCard(namedStation, pricing), stationCard(pricedStation, pricing)];
const cardSizes = new Map([[namedStation.id, { width: 132, height: 38 }], [pricedStation.id, { width: 158, height: 80 }]]);
function placeNeighbors(dx, dy, previous) {
  return placeStationCards(nearbyCards, [namedStation, pricedStation], frame.viewport, cardSizes,
    ([x]) => [x === namedStation.lng ? 85 + dx : 95 + dx, 320 + dy], null, previous);
}
const clippedNeighbors = placeNeighbors(0, 0);
const clippedName = clippedNeighbors.get(namedStation.id);
const clippedPrice = clippedNeighbors.get(pricedStation.id);
assert(clippedName?.visible && clippedPrice?.visible, 'Both neighboring cards are partially or fully visible');
assert(Math.abs(clippedName.x - clippedPrice.x) >= (clippedName.width + clippedPrice.width) / 2 ||
  Math.abs(clippedName.y - clippedPrice.y) >= (clippedName.height + clippedPrice.height) / 2,
  'Clipping never allows the two cards to overlap');
assert(!stationPinOverlaps([85, 320], stationPinLayout(namedStation), [clippedPrice]),
  'The clipped price card cannot cover the neighboring station pin');
let prior = clippedNeighbors;
for (const [dx, dy] of [[15, 12], [80, 55], [180, 120], [80, 55], [0, 0]]) {
  const next = placeNeighbors(dx, dy, prior);
  for (const station of [namedStation, pricedStation]) {
    const initial = clippedNeighbors.get(station.id);
    const panned = next.get(station.id);
    assert.equal(panned.side, initial.side, 'A neighboring card never changes sides during the pan');
    assert.deepEqual([panned.x - initial.x, panned.y - initial.y], [dx, dy], 'The card only moves with the map');
  }
  prior = next;
}

const anchoredMarkers = cityMarkers.filter(marker => marker.id === `group:${marker.members?.[0]?.id}`);
for (const [i, marker] of anchoredMarkers.entries()) {
  const [x, y] = world([marker.lng, marker.lat]);
  for (const other of anchoredMarkers.slice(i + 1)) {
    const [otherX, otherY] = world([other.lng, other.lat]);
    const spacing = Math.max(Math.abs(x - otherX), Math.abs(y - otherY)) * 256 * 2 ** stationView.zoom;
    assert(spacing >= 119, 'City cluster anchors are spaced even across grid cell boundaries');
  }
}
assert.equal(stationClusterZoom(MAX_ZOOM - 1), MAX_ZOOM, 'Clusters can open past the former zoom 15 cap');
const cluster = anchoredMarkers.find(marker => marker.count >= 3);
assert(cluster, 'There is a station cluster at city zoom');
const { lat, lng } = cluster;
const edgeView = { ...stationView, bounds: [lng, lat - 0.000001, lng + 0.000001, lat + 0.000001] };
const atEdge = stationMarkers(edgeView).find(marker => marker.id === cluster.id);
assert.equal(atEdge, cluster, 'Panning across the edge preserves the pin, logo arrangement, and membership');
const offAnchor = cluster.members.find(member => Math.abs(member.lng - lng) > 0.000002 || Math.abs(member.lat - lat) > 0.000002);
assert(offAnchor, 'The cluster contains a station away from its anchor');
const memberView = { ...edgeView, bounds: [offAnchor.lng - 0.000001, offAnchor.lat - 0.000001,
  offAnchor.lng + 0.000001, offAnchor.lat + 0.000001] };
assert(!stationMarkers(memberView).some(marker => marker.id === cluster.id),
  'The cluster leaves the map with its anchor instead of jumping to a member');
const shiftedView = { ...stationView, bounds: [lng + 0.000001, stationView.bounds[1], stationView.bounds[2], stationView.bounds[3]] };
assert(!stationMarkers(shiftedView).includes(cluster));
assert(stationOverlayCandidates(shiftedView).includes(cluster), 'Keep the offscreen anchor as a candidate without re-anchoring');
const layout = stationPinLayout(cluster);
const pinViewport = { width: 600, height: 420 };
for (const [partlyVisible, fullyOutside] of [
  [[layout.anchor.x - layout.width + 1, 200], [layout.anchor.x - layout.width, 200]],
  [[pinViewport.width + layout.anchor.x - 1, 200], [pinViewport.width + layout.anchor.x, 200]],
  [[300, layout.anchor.y - layout.height + 1], [300, layout.anchor.y - layout.height]],
  [[300, pinViewport.height + layout.anchor.y - 1], [300, pinViewport.height + layout.anchor.y]],
]) {
  assert.equal(stationOverlayVisibility(stationPinRectangle(partlyVisible, layout), pinViewport), 'partial');
  assert.equal(stationOverlayVisibility(stationPinRectangle(fullyOutside, layout), pinViewport), 'outside');
}

console.log('PASS station markers cross city boundaries, stay spaced, and follow the map viewport');

const gassoCaltex = ['traffic_a/530547224', 'traffic_a/18262609'];
const fuelExpressUnioil = ['traffic_a/1423916711', 'traffic_a/1423916710'];
const petronMaxFuel = ['traffic_a/1225837029', 'traffic_a/1517304404'];
for (const [zoom, ids] of [
  [14.68, gassoCaltex], [14.86, gassoCaltex], [15.10, gassoCaltex],
  [15.71, [...fuelExpressUnioil, ...petronMaxFuel]], [15.92, [...fuelExpressUnioil, ...petronMaxFuel]],
]) {
  const markers = stationMarkers({ ...stationView, zoom });
  for (const id of ids) {
    assert(markers.some(marker => marker.count === 1 && marker.id === `group:${id}`),
      `Keep ${id} separate at zoom ${zoom} when its pin fits`);
  }
  const footprints = markers.map(marker => stationPinRectangle(
    world([marker.lng, marker.lat]).map(value => value * 256 * 2 ** zoom), stationPinLayout(marker)));
  for (const [i, footprint] of footprints.entries()) {
    for (let j = 0; j < i; j++) {
      assert(!stationPinsOverlap(footprint, footprints[j], markers[i].count === 1 && markers[j].count === 1),
        'Street markers fit across the whole viewport');
    }
  }
}
const groupedStreet = stationMarkers({ ...stationView, zoom: 14.87 });
const streetPairs = [fuelExpressUnioil, petronMaxFuel].map(ids => {
  const pair = groupedStreet.find(marker => ids.every(id => marker.members?.some(member => member.id === id)));
  assert(pair, 'Group stations with overlapping pins at this zoom');
  const { lat, lng } = pair;
  assert.equal(stationMarkers({ ...stationView, zoom: 14.87, bounds: [lng - 1e-6, lat - 1e-6, lng + 1e-6, lat + 1e-6] })[0],
    pair, 'The same street group survives panning its members outside the viewport');
  return { ids, pair };
});
const { expandStationGroup, stationPinPoint } = stationHarness.load('stations');
for (const { ids, pair } of streetPairs) {
  const expansion = expandStationGroup(pair, { ...stationView, zoom: 14.87 });
  assert(stationOverlayCandidates({ ...stationView, zoom: 14.87 }, expansion).some(marker => marker.id === pair.id && marker.count === 2),
    'The group stays visible before the camera reaches the expanded zoom');
  const markers = stationOverlayCandidates({ ...stationView, zoom: expansion.zoom }, expansion);
  for (const id of ids) {
    const matching = markers.filter(marker => marker.id.replace(/^group:/, '') === id ||
      marker.members?.some(member => member.id === id));
    assert.equal(matching.length, 1, 'Expanded pins replace the corresponding ordinary markers');
    assert.equal(matching[0].count, 1);
  }
  const footprints = expansion.pins.map(pin => stationPinRectangle(
    world(stationPinPoint(pin)).map(value => value * 256 * 2 ** expansion.zoom), stationPinLayout(pin)));
  for (const [i, pin] of footprints.entries()) {
    assert(footprints.slice(0, i).every(other => !stationPinsOverlap(pin, other, false)),
      'Expanded pins have separate hit areas');
  }
}

(async () => {
  let matrixCall;
  const comparison = harness({
    doeBrowse: async location => ({ selected: { ...location, scope: 'province', prices: [] } }),
    globals: {
      process: { env: { EXPO_PUBLIC_GEOAPIFY_ROUTING_API_KEY: 'matrix-fixture' } },
      fetch: async (url, request) => {
        assert.equal(new URL(url).pathname, '/v1/routematrix');
        matrixCall = JSON.parse(request.body);
        const targetIndex = station => matrixCall.targets.findIndex(({ location }) =>
          location[0] === station.lng && location[1] === station.lat);
        const exact = targetIndex(imusIndividuals[0]);
        const detour = targetIndex(imusIndividuals[1]);
        const adjacent = targetIndex(bacoorIndividuals[0]);
        assert(exact >= 0 && detour >= 0 && adjacent >= 0);
        return { ok: true, json: async () => ({ sources_to_targets: [matrixCall.targets.map((_, target_index) => {
          const distance = target_index === exact ? 10000 : target_index === detour ? 10001 : target_index === adjacent ? 4100 : null;
          return { target_index, distance, time: distance === null ? null : 660 };
        }).reverse()] }) };
      },
    },
  });
  await comparison.load('cache').mapCache.loadIndex();
  const { findNearbyStations, loadNearbyPrices } = comparison.load('nearby-fuel');
  const { signal } = new AbortController();
  const rows = await findNearbyStations(index, imus.labelPoint, 10000, signal);
  assert.equal(matrixCall.mode, 'drive');
  assert.equal(matrixCall.type, 'short');
  assert.deepEqual(matrixCall.sources, [{ location: imus.labelPoint }]);
  assert.equal(rows.length, 2, 'Include routes at the cutoff and omit longer or unreachable routes');
  assert.equal(rows.find(row => row.station.id === imusIndividuals[0].id)?.distanceMeters, 10000);
  const crossCity = rows.find(row => row.station.id === bacoorIndividuals[0].id);
  assert.equal(crossCity?.city?.id, bacoor.id, 'Assign cross-boundary results to their actual city');
  assert.equal(crossCity?.durationSeconds, 660);
  const sources = [];
  await loadNearbyPrices([bacoor], signal, source => sources.push(source));
  assert.deepEqual(sources, [], 'A province report does not count as a station city price');
  console.log('PASS driving comparison filters on route length and keeps cross-city prices in scope');
})().catch(error => { console.error(error); process.exitCode = 1; });

(async () => {
  const [lng, lat] = imus.labelPoint;
  const picked = ['9351623', '1257771830', '552521436', '369261929', '13552333', '366980871'].map(id => {
    const station = imusIndividuals.find(station => station.id === `traffic_a/${id}`);
    assert(station, `Expected mapped Imus station ${id}`);
    return station;
  });
  const prices = { Shell: 56, Total: 55, Gasso: 55, Caltex: 40 };
  const distances = [1000, 2600, 3000, 900, 6000, 800];
  const requestedRoutes = [];
  let routingDetour = false;
  let pendingMatrix;
  let matrixSignal;
  const cheapest = harness({ globals: {
    process: { env: { EXPO_PUBLIC_GEOAPIFY_ROUTING_API_KEY: 'ranked-fixture' } },
    fetch: async (url, request) => {
      const endpoint = new URL(url);
      if (endpoint.pathname === '/v1/routematrix') {
        matrixSignal = request.signal;
        if (pendingMatrix) await pendingMatrix.promise;
        const { targets } = JSON.parse(request.body);
        return { ok: true, json: async () => ({ sources_to_targets: [targets.map(({ location: [x, y] }, target_index) => {
          const stationIndex = picked.findIndex(station => station.lng === x && station.lat === y);
          const distance = distances[stationIndex] ?? null;
          return { target_index, distance, time: distance === null ? null : 100 };
        })] }) };
      }
      assert.equal(endpoint.pathname, '/v1/routing');
      assert.equal(endpoint.searchParams.get('type'), 'short');
      const [, target] = endpoint.searchParams.get('waypoints').split('|');
      const [y, x] = target.split(',').map(Number);
      requestedRoutes.push(target);
      const stationIndex = picked.findIndex(station => station.lng === x && station.lat === y);
      if (stationIndex === 2) return { ok: false };
      return { ok: true, json: async () => ({ features: [{
        geometry: { type: 'MultiLineString', coordinates: [[[lng, lat], [x, y]]] },
        properties: { distance: routingDetour && stationIndex === 0 ? 6000 : distances[stationIndex], time: 100 },
      }] }) };
    },
  } });
  await cheapest.load('cache').mapCache.loadIndex();
  const cheapestUI = lifecycle(cheapest, { userCoordinates: { latitude: lat, longitude: lng }, locationPermission: 'prompt',
    stationPriceSource: { cityId: imus.id, label: 'City estimate', prices: Object.entries(prices).map(([oilCompany, price]) => ({
      oilCompany, fuelGrade: 'RON 91', minPricePerLiter: price, maxPricePerLiter: price + 2,
    })) },
  });
  const searchButton = () => cheapestUI.nodes().find(node => node.type === 'Pressable' &&
    node.props.children?.some?.(child => child?.props?.children === 'Find cheapest nearby'));
  await cheapestUI.settle();
  assert.equal(searchButton(), undefined, 'Coordinates alone cannot enable the button without granted permission');
  cheapestUI.change({ locationPermission: 'granted' });
  await cheapestUI.settle();
  const mapCanvas = cheapestUI.nodes().find(node => node.props.children?.includes?.(cheapestUI.camera()));
  const searchControls = mapCanvas.props.children.find(node => node?.props?.children?.includes?.(searchButton()));
  assert.equal(searchControls.props.style.position, 'absolute', 'Place the search button over the map');
  assert.equal(searchControls.props.pointerEvents, 'box-none', 'Leave the map interactive around the search buttons');
  await searchButton().props.onPress();
  await cheapestUI.settle();
  const ranked = cheapestUI.camera().props.rankedRoutes;
  assert.deepEqual(Array.from(ranked.stations, row => row.station.id), [picked[3].id, picked[2].id, picked[0].id],
    'Rank by low price, use distance for ties, and exclude the farther Shell, 6 km Caltex, and unpriced station');
  assert.equal(requestedRoutes.length, 3, 'Fetch directions only for the three winners');
  assert.equal(ranked.stations[1].route, undefined, 'Keep a ranked station when its route fails');
  const { mapRouteGeometry, routeRanks } = cheapest.load('driving-route');
  const geometry = mapRouteGeometry(undefined, ranked);
  assert.deepEqual(Array.from(geometry.segments, segment => segment.color), [routeRanks[0].color, routeRanks[2].color]);
  assert.equal(geometry.points.length, 8, 'Fit all destinations, including the one without a route');

  routingDetour = true;
  await searchButton().props.onPress();
  await cheapestUI.settle();
  assert.deepEqual(Array.from(cheapestUI.camera().props.rankedRoutes.stations, row => row.station.id), [picked[3].id, picked[2].id],
    'Exclude a branch when its drawn route exceeds the limit despite a shorter route matrix distance');

  pendingMatrix = deferred();
  const retry = searchButton().props.onPress();
  cheapestUI.change({ locationPermission: 'blocked' });
  await cheapestUI.settle();
  assert.equal(matrixSignal.aborted, true);
  pendingMatrix.resolve();
  await retry;
  await cheapestUI.settle();
  assert.equal(searchButton(), undefined);
  assert.equal(cheapestUI.camera().props.rankedRoutes, undefined);
  cheapestUI.dispose();
  console.log('PASS cheapest nearby ranks distinct brands within 3 km, supplies colored routes, and clears on permission loss');
})().catch(error => { console.error(error); process.exitCode = 1; });

const { fuelMapTheme } = harness().load('map-style');
const lightMap = fuelMapTheme('light');
const darkMap = fuelMapTheme('dark');
assert.equal(fuelMapTheme(null), lightMap, 'Default to the light basemap without an appearance preference');
assert.equal(fuelMapTheme(undefined), lightMap);
assert.notEqual(darkMap.background, lightMap.background, 'Honor a dark appearance preference');
const mapStylingTargets = theme => Array.from(theme.styles, ({ featureType, elementType }) => [featureType, elementType]);
assert.deepEqual(mapStylingTargets(darkMap), mapStylingTargets(lightMap), 'Style the same map features in both appearances');
console.log('PASS light map default and matching light/dark styling targets');

// App config uses native keys only in the native plugin, never in public extra metadata.
const envNames = ['GOOGLE_MAPS_ANDROID_API_KEY', 'GOOGLE_MAPS_IOS_API_KEY', 'ANDROID_APPLICATION_ID', 'IOS_BUNDLE_IDENTIFIER'];
const savedEnvironment = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
try {
  for (const name of envNames) delete process.env[name];
  const configure = require('../app.config.js');
  const base = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
  const empty = configure({ config: base });
  assert.equal(empty.extra.fuelMap.androidConfigured, false);
  assert.equal(empty.extra.fuelMap.iosConfigured, false);
  process.env.GOOGLE_MAPS_ANDROID_API_KEY = 'android-test-fixture';
  process.env.GOOGLE_MAPS_IOS_API_KEY = 'ios-test-fixture';
  process.env.ANDROID_APPLICATION_ID = 'com.example.fixture';
  process.env.IOS_BUNDLE_IDENTIFIER = 'com.example.fixture';
  const configured = configure({ config: base });
  assert.equal(configured.android.package, 'com.example.fixture');
  assert.equal(configured.ios.bundleIdentifier, 'com.example.fixture');
  assert.equal(configured.plugins.at(-1)[1].androidGoogleMapsApiKey, 'android-test-fixture');
  assert.equal(configured.plugins.at(-1)[1].iosGoogleMapsApiKey, 'ios-test-fixture');
  assert.equal(JSON.stringify(configured.extra).includes('test-fixture'), false);
  console.log('PASS native key injection, platform identifiers, missing configuration and public-metadata isolation');
} finally {
  for (const [name, value] of Object.entries(savedEnvironment)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
}
