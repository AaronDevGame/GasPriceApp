const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '../src');
const modules = new Map();
class ApiError extends Error { constructor(status) { super(); this.status = status; } }
function compile(name, overrides = {}, globals = {}) {
  if (!Object.keys(overrides).length && modules.has(name)) return modules.get(name);
  const exports = {};
  const filename = path.join(root, name + (fs.existsSync(path.join(root, name + '.tsx')) ? '.tsx' : '.ts'));
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  vm.runInNewContext(code, { ...globals, exports, console, URLSearchParams, setTimeout: (...args) => setTimeout(...args).unref(), clearTimeout,
    requestAnimationFrame: callback => { const frame = {}; queueMicrotask(() => { if (!frame.cancelled) callback(); }); return frame; },
    cancelAnimationFrame: frame => { frame.cancelled = true; },
    require: spec => {
      if (spec in overrides) return overrides[spec];
      if (spec.endsWith('.svg') || spec.endsWith('.png') || spec.endsWith('.ttf')) return spec;
      const target = spec.startsWith('@/') ? spec.slice(2) : path.posix.join(path.posix.dirname(name), spec);
      if (spec.endsWith('.json')) return require(path.join(root, target));
      return compile(target);
    },
  }, { filename });
  if (!Object.keys(overrides).length) modules.set(name, exports);
  return exports;
}
const selection = compile('fuel/selection');
const { fuelPriceColors: colors } = compile('fuel/fuel-price-colors');
const index = require('../../GasPriceBackend/Geography/ph-2026q3-v1/index.json');
const manila = { city: 'Manila', province: 'Metro Manila' };
const cebu = { city: 'Cebu City', province: 'Cebu' };
const cavite = { city: '', province: 'Cavite', scope: 'province' };
const cityId = location => selection.mapAreaForLocation(index, location).id;
const cityPrices = {
  cityId: cityId(cebu), status: 'available', priceKind: 'estimated',
  diesel: { minPrice: 52, maxPrice: 58 }, gasoline: { minPrice: 60, maxPrice: 68 },
  gasoline95: { minPrice: 66, maxPrice: 72 }, expiresAtUtc: new Date(Date.now() + 60_000).toISOString(),
};
const reportedPrice = { oilCompany: 'Example Oil', fuelGrade: 'RON 91', minPricePerLiter: 64, maxPricePerLiter: 75.08 };
for (const location of [manila, cebu, cavite]) {
  const area = selection.mapAreaForLocation(index, location);
  assert(area, `Map must resolve ${location.city || location.province}`);
  assert(selection.sameLocation(selection.locationForMapArea(area, [manila, cebu, cavite]), location));
}
assert.equal(selection.mapAreaForLocation(index, { city: 'Cebu City', province: 'Cavite' }), null);
assert.equal(selection.mapAreaForLocation(index, { city: '', province: 'Metro Manila' }), null, 'NCR is not an administrative province');
const fake = { ...index, cities: [index.cities.find(c => c.name === 'City of Cebu')] };
fake.cities = [fake.cities[0], { ...fake.cities[0], id: 'duplicate' }];
assert.equal(selection.mapAreaForLocation(fake, cebu), null, 'Ambiguous names must not choose an arbitrary boundary');
console.log('PASS geographic matching: city aliases, Metro Manila, provinces, wrong provinces and ambiguous names');

const { describeDoePriceChange } = compile('fuel/company-prices');
const bounds = (min, max = min) => ({ minPricePerLiter: min, maxPricePerLiter: max });
assert.equal(describeDoePriceChange(bounds(86.50), bounds(87, 88.50)).label, '↓ ₱0.50–2.00');
assert.equal(describeDoePriceChange(bounds(87, 89), bounds(86.50)).label, '↑ ₱0.50–2.50');
assert.equal(describeDoePriceChange(bounds(86, 88), bounds(87, 89)).label, '↓ ₱1.00');
assert.equal(describeDoePriceChange(bounds(86, 89), bounds(87, 88)).label, 'Low ↓ ₱1.00\nHigh ↑ ₱1.00');
assert.equal(describeDoePriceChange(bounds(87, 89), bounds(87, 88)).label, 'Low unchanged\nHigh ↑ ₱1.00');
assert.equal(describeDoePriceChange(bounds(87), bounds(87)).label, 'No change');
console.log('PASS DOE price comparisons for uniform, ranged, mixed and unchanged prices');

function harness(options = {}) {
  let cursor = 0, dirty = false, tree, foreground;
  const cells = [], pendingEffects = [], calls = [];
  const prices = new Map();
  const listeners = new Set();
  const mapCache = { index, price: id => prices.get(id), setSession() {}, async loadIndex() { return index; },
    nextPriceExpiry: cities => Math.min(Infinity, ...cities.map(city => prices.has(city.id)
      ? Date.parse(prices.get(city.id).expiresAtUtc) : Infinity)),
    async loadPrices() {}, async loadBoundaries() {},
    feature: id => options.boundary?.id === id ? options.boundary : undefined,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
  const auth = { session: { state: 'authenticated' }, loading: false, restore: async () => { calls.push('restore'); } };
  const fuel = { localItem: null, doePrices: null, resolvedArea: null, userCoordinates: null,
    initialLocationPending: options.initialLocationPending ?? false, busy: false, authenticated: true,
    locationNote: 'Use your location', locationPermission: options.locationPermission, updates: [],
    refresh: async () => { calls.push('local refresh'); }, useLocation: async () => { calls.push('request location'); } };
  const news = { items: options.headlines ?? [], feed: options.news ?? [], now: options.now ?? Date.now(),
    reload: async () => { calls.push('news refresh'); } };
  let response = location => Promise.resolve({ locations: [manila, cebu, cavite], selected: {
    ...location, scope: location.city ? 'city' : 'province', weekStart: '2026-11-01', weekEnd: '2026-11-07', prices: [reportedPrice],
  } });
  const equal = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const memo = (fn, deps) => { const i = cursor++; if (!cells[i] || !equal(cells[i].deps, deps)) cells[i] = { deps, value: fn() }; return cells[i].value; };
  const react = {
    createContext: () => ({ Provider: 'Provider' }),
    useContext: () => area,
    useState: initial => { const i = cursor++; if (!(i in cells)) cells[i] = options.snapshot && initial?.index === null && 'viewport' in initial ? options.snapshot : typeof initial === 'function' ? initial() : initial;
      return [cells[i], value => { const next = typeof value === 'function' ? value(cells[i]) : value; if (!Object.is(next, cells[i])) { cells[i] = next; dirty = true; } }]; },
    useMemo: memo, useImperativeHandle: (ref, create) => { if (ref) ref.current = create(); },
    useRef: current => memo(() => ({ current }), []), useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect: (fn, deps) => { const i = cursor++; if (!cells[i] || !equal(cells[i].deps, deps)) pendingEffects.push(() => { cells[i]?.cleanup?.(); cells[i] = { deps, cleanup: fn() }; }); },
  };
  react.useLayoutEffect = react.useEffect;
  const api = { getDoePriceBrowse: location => { calls.push(location ?? 'default'); return response(location ?? manila); },
    doeLocationLabel: location => location.city || location.province, doeCoverageLabel: report => report.city || report.province };
  const setComparison = value => { options.comparison = value; dirty = true; };
  const components = new Proxy({}, { get: (_, name) => name });
  const overrides = {
    'react-native-reanimated': { __esModule: true, default: { View: 'AnimatedView' },
      useReducedMotion: () => false,
      useSharedValue: initial => memo(() => ({
        value: initial,
        get() { return this.value; },
        set(value) { this.value = value; },
      }), []),
      useAnimatedStyle: fn => fn(), useDerivedValue: fn => ({ get: fn }), cancelAnimation() {},
      withDelay: (delay, animation) => ({ delay, animation }), withTiming: value => value,
      withRepeat: animation => animation, withSequence: (...animations) => animations,
    },
    react, 'expo-router': { Link: 'Link', Tabs: { Screen: 'TabScreen' }, useIsFocused: () => true,
      usePathname: () => options.pathname ?? '/' }, 'expo-image': { Image: 'Image' },
    'expo-font': { useFonts: () => [true] },
    './location-pulse': { LocationPulse: 'LocationPulse' },
    './location-search-shimmer': { LocationSearchShimmer: 'LocationSearchShimmer' },
    './station-price-cards': { StationPriceDetails: 'StationPriceDetails' },
    './nearby-fuel-comparison': { __esModule: true, default: 'NearbyFuelComparison' },
    './nearby-fuel': { cheapestDriveLimitKm: 10 },
    './driving-route': { routingConfigured: false },
    '@/fuel/location': { requestLocation: async () => { throw new Error('Unexpected location request'); } },
    './controller': { MapController: class {
      snapshot = options.snapshot;
      subscribe() { return () => {}; } setActive() { return false; } setAuthenticated() {} resetPriceRequests() {} async start() {}
      isActive() { return true; } dispose() {} select() {}
      idle(viewport) { this.snapshot.viewport = viewport; }
      setDrillDown(drillDown, viewport = this.snapshot.viewport) {
        this.snapshot.drillDown = drillDown;
        this.snapshot.viewport = viewport;
      }
    } }, './cache': { mapCache }, '@/map/cache': { mapCache }, './map-renderer': { __esModule: true, default: 'MapRenderer' }, '@/auth/foreground': { isAppForeground: () => true, subscribeToAppVisibility: () => () => {} },
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }), Fragment: 'Fragment' },
    'react-native': { ...components, View: 'View', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
      TextInput: 'TextInput', ScrollView: 'ScrollView', Modal: 'Modal',
      useWindowDimensions: () => ({ fontScale: 1, width: options.width ?? 390, height: 800 }),
      Platform: { OS: options.platform ?? 'web', select: choices => choices[options.platform ?? 'web'] ?? choices.default },
      StyleSheet: { create: v => v } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/auth/auth-provider': { useAuth: () => auth }, '@/auth/http': { ApiError, errorMessage: () => 'Offline' },
    '@/fuel/api': api, './api': api, '@/fuel/selection': selection, './use-fuel-prices': { useFuelPrices: () => fuel },
    '@/fuel/desktop-fuel-area-slot': {
      DesktopFuelAreaSlot: 'DesktopFuelAreaSlot', DesktopFuelAreaHost: 'DesktopFuelAreaHost', DesktopFuelAreaProvider: 'DesktopFuelAreaProvider',
    },
    '@/fuel/header-prices': { HeaderPricesProvider: 'HeaderPricesProvider',
      useHeaderComparison: () => ({ comparison: options.comparison ?? null, setComparison }) },
    '@/news/use-latest-news': { useLatestNews: () => news }, '@/hooks/use-theme': { useTheme: () => ({}) },
    '@/hooks/use-foreground-refresh': { useForegroundRefresh: fn => { foreground = fn; } },
    '@/map/fuel-map': { __esModule: true, default: 'FuelMap' },
  };
  for (const name of ['themed-text', 'refreshable-scroll-view', 'themed-view', 'dashboard-action',
    'fuel-news-headline', 'fuel-advice-notices', 'gasup-brand', 'app-icon', 'app-footer']) overrides['@/components/' + name] = components;
  overrides['@/constants/theme'] = compile('constants/theme', { ...overrides, '@/global.css': {} });
  overrides['@/components/dashboard.styles'] = compile('components/dashboard.styles', overrides);
  overrides['@/components/navigation-pill.styles'] = compile('components/navigation-pill.styles', overrides);
  overrides['@/components/recent-price-updates'] = { RecentPriceUpdates: 'RecentPriceUpdates' };
  const documentEvents = new Map();
  const globals = { localStorage: options.storage, document: {
    addEventListener(name, fn) { documentEvents.set(name, fn); },
    removeEventListener(name, fn) { if (documentEvents.get(name) === fn) documentEvents.delete(name); },
  } };
  const areaModule = compile('fuel/fuel-area', overrides, globals);
  overrides['@/fuel/fuel-area'] = areaModule;
  const headers = compile('components/fuel-area-header', overrides, globals);
  overrides['@/components/fuel-area-header'] = headers;
  const nativeHeader = compile('components/mobile-header', overrides);
  overrides['@/components/mobile-header'] = nativeHeader;
  const TabLayout = compile('app/(tabs)/_layout', overrides).default;
  const { DashboardPage } = compile('components/dashboard-page', overrides);
  const Screen = compile(options.snapshot ? 'map/fuel-map' : 'fuel/fuel-prices-screen', overrides, globals).default;
  let area;
  const visit = (n, fn) => {
    if (Array.isArray(n)) return n.forEach(child => visit(child, fn));
    if (!n || typeof n !== 'object') return;
    fn(n);
    visit(n.props?.children, fn);
  };
  const render = () => {
    dirty = false; cursor = 0;
    if (options.snapshot) tree = Screen(options.props);
    else {
      const pathname = options.pathname ?? '/';
      area = areaModule.FuelAreaProvider({ pathname }).props.value;
      cursor = pathname === '/' ? 100 : 200;
      tree = pathname === '/' ? Screen(options.props) : DashboardPage({
        title: pathname === '/news' ? 'News' : 'Weekly Changes', children: 'Tab content',
      });
      if (options.width >= 900) {
        const destinations = { '/': 'index', '/news': 'news', '/weekly-changes': 'weekly-changes' };
        const routes = Object.values(destinations).map(name => ({ key: name, name }));
        const index = routes.findIndex(route => route.name === destinations[pathname]);
        visit(TabLayout(), node => {
          if (node.type === overrides['expo-router'].Tabs) {
            tree = [node.props.tabBar({ state: { index, routes }, insets: { bottom: 0 } }), tree];
          }
        });
      }
      visit(tree, node => {
        if (node.type === 'FuelMap' && node.props.renderLayout) {
          const heading = { type: 'ThemedText', props: { children: 'Fuel map' } };
          node.props.children = node.props.renderLayout(heading, { type: 'MapToolbar', props: {} }, { type: 'MapContent', props: {} });
        }
        if (node.type === headers.MobileWebFuelAreaHeader || node.type === nativeHeader.MobileHeader) {
          cursor = 300;
          Object.assign(node, node.type(node.props));
        }
        if (node.type === headers.FuelAreaHeader) {
          cursor = 400;
          Object.assign(node, node.type(node.props));
        }
      });
    }
    while (pendingEffects.length) pendingEffects.shift()();
  };
  const settle = async () => { for (let i = 0; i < 30; i++) { if (dirty || !tree) render(); await Promise.resolve(); } assert(!dirty, 'Screen must settle'); };
  const nodes = () => { const out = []; visit(tree, node => out.push(node)); return out; };
  const button = text => nodes().find(n => n.type === 'Pressable' && (nodesText(n).includes(text) || n.props.accessibilityLabel === text));
  const nodesText = n => !n ? '' : typeof n === 'string' ? n : Array.isArray(n) ? n.map(nodesText).join('') : nodesText(n.props?.children);
  const mountChild = node => {
    const childStart = cells.length;
    return () => {
      const previousCursor = cursor;
      cursor = childStart;
      try { return node.type(node.props); } finally { cursor = previousCursor; }
    };
  };
  return { settle, nodes, button, calls, fuel, auth, render, mountChild, documentEvents,
    navigate(pathname) { options.pathname = pathname; dirty = true; },
    setMapPrice(id, price) { prices.set(id, price); for (const listener of listeners) listener(); }, foreground: () => foreground(), setResponse: fn => { response = fn; } };
}
(async () => {
  const reload = harness({ initialLocationPending: true });
  const locationLabel = 'Change fuel price location. ';
  const areaButton = screen => screen.nodes().find(node => node.props?.accessibilityLabel?.startsWith(locationLabel));
  const selectedArea = screen => areaButton(screen).props.accessibilityLabel.slice(locationLabel.length);
  const hasText = (screen, text) => screen.nodes().some(n => n.type === 'ThemedText' && n.props.children === text);
  const map = screen => screen.nodes().find(n => n.type === 'FuelMap').props;
  const dismissed = harness({ locationPermission: 'dismissed' });
  await dismissed.settle();
  assert(!hasText(dismissed, 'See fuel prices near you'), 'Dismissal leaves the main view free of the location card');
  assert.equal(selectedArea(dismissed), 'Manila');
  assert(hasText(dismissed, 'Fuel area'), 'Mobile web shows the Fuel area card without a map selection');
  assert(hasText(dismissed, 'Manila'), 'The card starts with the active fuel price location');
  assert(!hasText(dismissed, 'Est. ₱/L'), 'Hide the summary without estimates');
  map(dismissed).onRequestLocation(() => {});
  assert(dismissed.calls.includes('request location'));
  const storageEntries = new Map();
  const storage = {
    getItem: key => storageEntries.get(key) ?? null,
    setItem: (key, value) => storageEntries.set(key, value),
    removeItem: key => storageEntries.delete(key),
  };
  const savedAreaKey = 'gaspriceapp.fuel-area';
  const mobile = harness({ locationPermission: 'blocked', storage });
  await mobile.settle();
  assert.equal(areaButton(mobile).props.accessibilityLabel, 'Change fuel price location. Manila');
  areaButton(mobile).props.onPress();
  await mobile.settle();
  assert(areaButton(mobile).props.disabled, 'The location button stays in layout but cannot be used while search is open');
  const webOverlay = mobile.nodes().find(node => node.props?.style?.position === 'absolute' && node.props.pointerEvents === 'box-none'
    && node.props.children?.props?.style?.maxWidth === 408);
  assert(webOverlay, 'Mobile web search floats in a width-capped panel');
  assert(mobile.nodes().some(node => node.type === 'TextInput' && node.props.autoFocus));
  assert(!('citySearchButton' in map(mobile)), 'The map navigation has no duplicate search control');
  mobile.nodes().find(node => node.type === 'TextInput').props.onChangeText('Cebu City'); await mobile.settle();
  mobile.button('Cebu City').props.onPress();
  await mobile.settle();
  assert.equal(areaButton(mobile).props.accessibilityLabel, 'Change fuel price location. Cebu City');
  assert.equal(areaButton(mobile).props.accessibilityState.expanded, false);
  assert.equal(storageEntries.has(savedAreaKey), false, 'Search selection stays in memory');
  map(mobile).onLocationChange(cavite);
  await mobile.settle();
  assert.equal(selectedArea(mobile), 'Cavite');
  assert.equal(storageEntries.has(savedAreaKey), false, 'Map selection stays in memory');
  for (const platform of ['ios', 'android']) {
    const native = harness({ platform });
    await native.settle();
    areaButton(native).props.onPress();
    await native.settle();
    const modal = native.nodes().find(node => node.type === 'Modal' && node.props.transparent);
    assert(modal, `Search floats above the ${platform} screen`);
    assert(native.nodes().some(node => node.type === 'TextInput' && node.props.autoFocus));
    modal.props.onRequestClose();
    await native.settle();
    assert(!native.nodes().some(node => node.type === 'TextInput'));
  }
  storageEntries.set(savedAreaKey, JSON.stringify(cebu));
  const nextVisit = harness({ locationPermission: 'blocked', storage });
  await nextVisit.settle();
  assert.equal(selectedArea(nextVisit), 'Manila', 'A fresh visit ignores the previously saved area');

  const browserCalls = screen => screen.calls.filter(call => call === 'default' || typeof call === 'object');
  reload.setMapPrice(cityId(manila), { ...cityPrices, cityId: cityId(manila), priceKind: 'doe_reported' });
  await reload.settle();
  assert.equal(browserCalls(reload).length, 0, 'Startup does not fetch the DOE browse feed');
  assert.equal(selectedArea(reload), 'Finding your area…');
  assert(hasText(reload, 'Updating local prices…'));
  assert(!hasText(reload, 'Loading company prices…'));
  assert.equal(map(reload).location, null, 'Manila stays hidden while waiting for location');
  reload.fuel.userCoordinates = { latitude: 14.43, longitude: 120.94 };
  reload.render(); await reload.settle();
  assert.equal(selectedArea(reload), 'Finding your area…', 'Coordinates alone do not select Manila while startup is still resolving the city');
  reload.fuel.initialLocationPending = false;
  const imusLocation = { city: 'Imus', province: 'Cavite' };
  reload.fuel.resolvedArea = imusLocation;
  reload.fuel.doePrices = { ...imusLocation, weekStart: '2026-11-02', weekEnd: '2026-11-08', prices: [reportedPrice] };
  reload.render(); await reload.settle();
  assert.equal(selectedArea(reload), 'Imus');
  assert(!hasText(reload, 'Updating local prices…'));
  assert.equal(browserCalls(reload).length, 1);
  assert(selection.sameLocation(browserCalls(reload)[0], imusLocation));
  assert(hasText(reload, 'Lowest reported price first'));
  reload.fuel.resolvedArea = null;
  reload.fuel.doePrices = null;
  reload.fuel.userCoordinates = null;
  reload.render(); await reload.settle();
  assert.equal(selectedArea(reload), 'Manila', 'Return to Manila when location access is unavailable');

  const imusCity = index.cities.find(city => city.id === cityId(imusLocation));
  const boundaryFile = fs.readFileSync(path.join(__dirname, '../../GasPriceBackend/Geography', index.version, imusCity.fileId + '.geojson'), 'utf8');
  const imusBoundary = JSON.parse(boundaryFile).features.find(feature => feature.id === imusCity.id);
  const imusEstimate = harness({ boundary: imusBoundary, now: Date.parse('2026-11-29T03:00:00+08:00'), news: [{
    publishedAtUtc: '2026-11-23T10:00:00Z', supersededById: null, article: {
      category: 'adjustment', status: 'confirmed', effectiveDatePhilippines: '2026-11-24', effectiveAtUtc: null,
      adjustments: [['gasoline', -3], ['diesel', -2.60]].map(([fuel, amount]) => ({
        fuel, oilCompany: null, status: 'confirmed', minChangePerLiter: amount, maxChangePerLiter: amount,
      })),
    },
  }] });
  imusEstimate.fuel.resolvedArea = imusLocation;
  imusEstimate.fuel.userCoordinates = { latitude: 14.43, longitude: 120.94 };
  const imusReport = { ...imusLocation, scope: 'city', weekStart: '2026-11-17', weekEnd: '2026-11-23', prices: [
    { oilCompany: 'Flying V', fuelGrade: 'DIESEL', minPricePerLiter: 84.09, maxPricePerLiter: 84.10 },
    { oilCompany: 'Flying V', fuelGrade: 'RON 91', minPricePerLiter: 64, maxPricePerLiter: 67.60 },
    { oilCompany: 'Flying V', fuelGrade: 'RON 95', minPricePerLiter: 65, maxPricePerLiter: 68.60 },
  ] };
  imusEstimate.setMapPrice(cityId(imusLocation), { ...cityPrices, priceKind: 'doe_reported', weekEnd: '2026-11-23' });
  imusEstimate.setResponse(async () => ({ selected: imusReport }));
  await imusEstimate.settle();
  assert(hasText(imusEstimate, 'Lowest estimated price first'));
  assert(hasText(imusEstimate, 'Estimated pump prices in Imus'));
  assert(hasText(imusEstimate, 'Est. ₱/L'));
  assert(hasText(imusEstimate, '· Gas 91 61–64.6'));
  assert(hasText(imusEstimate, '· Diesel 81.49–81.5'));
  assert(hasText(imusEstimate, '₱81.49–81.50'));
  assert(hasText(imusEstimate, '₱61.00–64.60'));
  assert(hasText(imusEstimate, '₱62.00–65.60'));
  const comparisonLabels = (screen, grade) => {
    const node = screen.nodes().find(item => item.props?.grade === grade && item.props?.previous);
    assert(node, `Expected prior price for ${grade}`);
    return Array.from(screen.mountChild(node)().props.children, child => child.props.children.props.children);
  };
  assert.deepEqual(comparisonLabels(imusEstimate, 'Diesel'), ['↓ ₱2.60', '◷ ₱84.09–84.10']);
  assert.deepEqual(comparisonLabels(imusEstimate, 'Gasoline 91'), ['↓ ₱3.00', '◷ ₱64.00–67.60']);
  const source = map(imusEstimate).stationPriceSource;
  assert.equal(source.cityId, cityId(imusLocation));
  assert.equal(source.label, 'City estimate');
  assert.equal(source.prices[0].minPricePerLiter, 81.49);
  const flyingV = imusEstimate.button('Flying V');
  assert(flyingV, 'A company with a matching station is clickable');
  const imusScroll = imusEstimate.nodes().find(node => node.type === 'RefreshableScrollView');
  const imusHeader = imusScroll.props.children[0];
  imusHeader.props.onLayout({ nativeEvent: { layout: { height: 44 } } });
  map(imusEstimate).onMapLayout({ nativeEvent: { layout: { y: 200, height: 600 } } });
  let stationScroll;
  imusScroll.props.ref.current = { scrollTo: value => { stationScroll = value; } };
  map(imusEstimate).ref.current = {
    focusStation(station, id) {
      assert.equal(id, imusCity.id);
      assert.equal(station.count, 1);
      assert.match(station.name, /flying\s*v/i);
      assert(compile('map/geometry').containsFeature(imusBoundary, [station.lng, station.lat]));
      return true;
    },
    async refresh() {},
  };
  await imusEstimate.settle();
  assert.equal(imusEstimate.button('Show on map'), undefined, 'The header has no map shortcut above the map');
  imusScroll.props.onScroll({ nativeEvent: { contentOffset: { y: 900 } } });
  await imusEstimate.settle();
  imusEstimate.button('Show on map').props.onPress();
  assert.equal(stationScroll.y, 244, 'The pinned shortcut scrolls back to the top of the map');
  assert.equal(stationScroll.animated, true);
  imusScroll.props.onScroll({ nativeEvent: { contentOffset: { y: 244 } } });
  await imusEstimate.settle();
  assert.equal(imusEstimate.button('Show on map'), undefined, 'The shortcut hides when the map is back in view');
  stationScroll = undefined;
  imusEstimate.button('Flying V').props.onPress();
  assert.equal(stationScroll.y, 244, 'Tapping a company scrolls the map into view');
  assert.equal(stationScroll.animated, true);
  imusEstimate.setMapPrice(cityId(imusLocation), { ...cityPrices, priceKind: 'estimated', weekEnd: imusReport.weekEnd,
    estimatedCompanyPrices: imusReport.prices.map(row => ({ ...row, minPricePerLiter: 77, maxPricePerLiter: 77 })),
    adjustments: [{ fuel: 'diesel', oilCompany: 'Flying V', effectiveDate: '2026-11-24', changePerLiter: -4 }],
  });
  await imusEstimate.settle();
  assert(hasText(imusEstimate, '↓ ₱4.00'), 'Older map payloads retain their static adjustment');
  imusEstimate.setMapPrice(cityId(imusLocation), { ...cityPrices, priceKind: 'estimated', weekEnd: imusReport.weekEnd,
    estimatedCompanyPrices: [{ oilCompany: 'Flying V', fuelGrade: 'RON 91', minPricePerLiter: 82, maxPricePerLiter: 82,
      previousPrice: { minPricePerLiter: 85, maxPricePerLiter: 85, changePerLiter: -3 } }],
  });
  await imusEstimate.settle();
  assert(hasText(imusEstimate, '₱82.00'));
  assert.deepEqual(comparisonLabels(imusEstimate, 'Gasoline 91'), ['↓ ₱3.00', '◷ ₱85.00']);
  const updatedImus = { ...imusReport, weekStart: '2026-11-24', weekEnd: '2026-11-30', prices: [
    { ...imusReport.prices[0], minPricePerLiter: 82, maxPricePerLiter: 82.5,
      previousPrice: { minPricePerLiter: 83, maxPricePerLiter: 85, changePerLiter: null } },
  ] };
  imusEstimate.setResponse(async () => ({ selected: updatedImus }));
  imusEstimate.foreground(); await imusEstimate.settle();
  assert(hasText(imusEstimate, 'Lowest reported price first'), 'A new DOE report replaces a cached map estimate');
  assert(hasText(imusEstimate, '₱82.00–82.50'));
  assert(!hasText(imusEstimate, '↓ ₱4.00'));
  const changeNode = imusEstimate.nodes().find(node => node.props?.previous === updatedImus.prices[0].previousPrice);
  assert(changeNode, 'DOE price cell includes both values for the animation');
  const comparisonCell = imusEstimate.mountChild(changeNode)();
  assert.equal(comparisonCell.props.onPress, undefined, 'Only the company row handles clicks');
  assert.deepEqual(Array.from(comparisonCell.props.children, child => child.props.children.props.children),
    ['↓ ₱1.00–2.50', '◷ ₱83.00–85.00']);
  assert.match(comparisonCell.props.accessibilityLabel, /Previous DOE price/);
  assert(hasText(imusEstimate, '₱82.00–82.50'), 'Current DOE price stays visible alongside the animation');
  assert.equal(map(imusEstimate).stationPriceSource.label, 'DOE city range');
  assert.equal(map(imusEstimate).stationPriceSource.prices[0].minPricePerLiter, 82);
  imusEstimate.setMapPrice(cityId(imusLocation), { ...cityPrices, priceKind: 'doe_reported', weekEnd: updatedImus.weekEnd });
  imusEstimate.setResponse(async () => ({ selected: { ...updatedImus, city: null, scope: 'province' } }));
  imusEstimate.foreground(); await imusEstimate.settle();
  assert.equal(map(imusEstimate).stationPriceSource, undefined, 'Province reports do not supply station prices');
  assert.equal(imusEstimate.button('Flying V'), undefined, 'Province-wide prices do not link to a city station');

  const comparison = harness({ comparison: { fuel: 'diesel', location: cebu } }); await comparison.settle();
  const scroll = comparison.nodes().find(n => n.type === 'RefreshableScrollView');
  let comparisonOffset;
  scroll.props.ref.current = { scrollTo: ({ y }) => { comparisonOffset = y; } };
  const header = scroll.props.children[0];
  const companySection = comparison.nodes().filter(n => n.type === 'View' && n.props?.onLayout).at(-1);
  header.props.onLayout({ nativeEvent: { layout: { height: 44 } } });
  scroll.props.children[2].props.onLayout({ nativeEvent: { layout: { height: 52 } } });
  companySection.props.onLayout({ nativeEvent: { layout: { y: 600 } } });
  await comparison.settle();
  assert.equal(comparisonOffset, 696, 'The shortcut accounts for both headings above the pinned controls');
  assert.equal(browserCalls(comparison).at(-1).city, 'Cebu City');
  assert(hasText(comparison, 'Lowest reported price first'));

  const h = harness({ width: 320, headlines: [{ id: 'headline-1' }] });
  h.setMapPrice(cityId(cebu), cityPrices);
  h.setMapPrice(cityId(manila), { ...cityPrices, cityId: cityId(manila) });
  await h.settle();
  assert.equal(map(h).location, null, 'Manila leaves the default map camera intact');
  assert(hasText(h, '· Gas 91 60–68'), 'Mobile web can show map estimates without company rows');
  assert(hasText(h, '· Diesel 52–58'));
  const desktop = harness({ width: 1440, headlines: [{ id: 'headline-1' }] });
  await desktop.settle();
  assert(hasText(desktop, 'Fuel area'), 'Desktop keeps its Fuel area card');
  assert(!dismissed.nodes().some(node => node.type === 'FuelNewsHeadline'), 'An empty feed hides the news strip');
  const mobileNodes = h.nodes();
  const mobileHeadlineIndex = mobileNodes.findIndex(node => node.type === 'FuelNewsHeadline');
  const mobileAreaIndex = mobileNodes.findIndex(node => node.type === 'ThemedText' && node.props.children === 'Fuel area');
  const mobileMapIndex = mobileNodes.findIndex(node => node.type === 'MapContent');
  assert(mobileHeadlineIndex >= 0 && mobileHeadlineIndex < mobileAreaIndex && mobileAreaIndex < mobileMapIndex,
    'Mobile web shows the Fuel area card between the news strip and the map on first load');
  const desktopNodes = desktop.nodes();
  const noticesIndex = desktopNodes.findIndex(node => node.type === 'FuelAdviceNotices');
  const headlineIndex = desktopNodes.findIndex(node => node.type === 'FuelNewsHeadline');
  const areaIndex = desktopNodes.findIndex(node => node.type === 'ThemedText' && node.props.children === 'Fuel area');
  assert(noticesIndex >= 0 && noticesIndex < headlineIndex && headlineIndex < areaIndex,
    'The news strip follows price adjustments and precedes Fuel area');
  const area = (name, ...locations) => ({ name, members: locations.map(location => selection.mapAreaForLocation(index, location).members[0]) });
  map(desktop).onAreaSelectionChange(area('Luzon', manila));
  await desktop.settle();
  assert(hasText(desktop, 'Luzon'), 'Desktop Fuel area shows the selected map card');
  assert(hasText(desktop, 'No recent report'), 'A card without prices has no report type');
  map(h).onAreaSelectionChange(area('Visayas', cebu));
  await h.settle();
  assert(hasText(h, 'Visayas'), 'Mobile web shows the selected map card above the map');
  const mobileAreaText = text => h.nodes().find(n => n.type === 'ThemedText' && n.props.children === text);
  const areaHeadingStyle = Object.assign({}, ...mobileAreaText('Fuel area').props.style);
  assert.equal(areaHeadingStyle.color, 'var(--gasup-text)', 'Fuel area uses the active web theme text color');
  assert.equal(areaHeadingStyle.borderLeftColor, '#FF8A3D', 'Fuel area uses the shared orange heading accent');
  assert.equal(Object.assign({}, ...mobileAreaText('Visayas').props.style).color, 'var(--gasup-text)', 'The mobile area name uses the active web theme text color');
  const mobileName = h.nodes().find(n => n.type === 'View' && n.props.children?.[0] === mobileAreaText('Visayas'));
  const areaCardHeight = screen => screen.nodes()
    .filter(n => n.type === 'View' && Array.isArray(n.props.style))
    .map(n => Object.assign({}, ...n.props.style))
    .find(style => style.borderRadius === 14 && style.justifyContent === 'center' && style.minHeight)?.minHeight;
  const pricedMobileHeight = areaCardHeight(h);
  assert.equal(pricedMobileHeight, 82, 'The card reserves enough room for a single-line heading and both price lines');
  assert.equal(mobileName.props.children[1], mobileAreaText('Estimated'), 'The source follows the place name in the same row');
  assert.equal(mobileName.props.style.flexDirection, 'row');
  assert(Object.assign({}, ...mobileAreaText('Estimated').props.style).fontSize <
    Object.assign({}, ...mobileAreaText('Visayas').props.style).fontSize, 'The report is smaller than the place name');
  const checkFuelPriceRow = screen => {
    const row = screen.nodes().find(n => n.type === 'View' && n.props.children?.length === 3 &&
      n.props.children[0]?.props?.children?.[0]?.props?.children === 'Gasoline 91');
    assert(row, 'All three fuel grades share one row');
    assert.equal(row.props.style.flexDirection, 'row');
    assert.notEqual(row.props.style.flexWrap, 'wrap');
    assert.deepEqual(Array.from(row.props.children, tile => Array.from(tile.props.children, text => text.props.children)), [
      ['Gasoline 91', '₱60.00–68.00/L'], ['Gasoline 95', '₱66.00–72.00/L'], ['Diesel', '₱52.00–58.00/L'],
    ]);
    assert.equal(new Set(Array.from(row.props.children,
      tile => Object.assign({}, ...tile.props.style).backgroundColor)).size, 3, 'Each grade uses a distinct background');
  };
  checkFuelPriceRow(h);
  const mixed = area('Philippines', cebu, manila, cavite);
  h.setMapPrice(cityId(manila), { ...cityPrices, priceKind: 'doe_reported', diesel: null, gasoline95: null });
  map(h).onAreaSelectionChange(mixed);
  await h.settle();
  assert(hasText(h, 'Includes estimates'));
  assert(!h.nodes().some(n => n.type === 'ThemedText' && typeof n.props.children === 'string' &&
    n.props.children.includes('cities and municipalities with prices')), 'The card omits coverage counts');
  map(h).onAreaSelectionChange(area('City of Manila', manila));
  await h.settle();
  assert(hasText(h, 'DOE reported'));
  assert.equal(h.nodes().filter(n => n.type === 'ThemedText' && n.props.children === 'Unavailable').length, 2);
  h.setMapPrice(cityId(manila), { ...cityPrices, priceKind: 'doe_reported', weekEnd: '2026-11-18', isOutdated: true });
  await h.settle();
  assert(hasText(h, 'DOE reported · Nov 18 · Outdated'), 'The summary updates when the selected report changes');
  map(h).onAreaSelectionChange(null);
  h.setMapPrice(cityId(manila), { ...cityPrices, cityId: cityId(manila) });
  await h.settle();
  assert(hasText(h, 'Fuel area') && hasText(h, 'Manila'), 'Clearing the selection restores the active location in the card');
  assert.equal(areaCardHeight(h), pricedMobileHeight, 'Mobile reserves the same height with or without fuel prices');
  const emptyName = h.nodes().find(n => n.type === 'ThemedText' && n.props['aria-level'] === 3);
  assert.equal(Object.assign({}, ...emptyName.props.style).fontSize, 20, 'The place name gets more emphasis without prices');
  assert(!hasText(h, 'DOE reported · Nov 18 · Outdated'), 'Clearing the selection removes the selected area report');
  const desktopScroll = () => desktop.nodes().find(n => n.type === 'RefreshableScrollView').props;
  const stickyArea = () => desktopScroll().children[1].props;
  const areaPanelNode = () => stickyArea().children;
  const cardContainerStyle = Object.assign({}, ...stickyArea().style.flat());
  const mapContainerStyle = Object.assign({}, ...desktopScroll().children[4].props.style);
  assert.equal(cardContainerStyle.maxWidth, mapContainerStyle.maxWidth, 'The card follows the map width');
  assert.equal(cardContainerStyle.paddingHorizontal, mapContainerStyle.paddingHorizontal, 'The card follows the map gutters');
  const areaPanel = Object.assign({}, ...areaPanelNode().props.style);
  assert(areaPanel.borderRadius > 0 && areaPanel.borderWidth > 0, 'Fuel area keeps its rounded border');
  for (const screen of [h, desktop]) {
    const pageScroll = () => screen.nodes().find(node => node.type === 'RefreshableScrollView').props;
    const [intro, card, mapHeading, toolbar] = pageScroll().children;
    const flatten = node => Object.assign({}, ...node.props.style.flat());
    assert.equal(intro.props.children.at(-1).props.children.props.children, 'Fuel area');
    assert.equal(flatten(intro.props.children.at(-1)).paddingTop, 24);
    if (screen === desktop) {
      assert.equal(mapHeading, false, 'Desktop places the map heading inside the sticky toolbar');
      const [headingContainer, controlsContainer] = toolbar.props.children.props.children;
      assert.equal(headingContainer.props.children.props.children, 'Fuel map');
      assert.equal(controlsContainer.props.children.type, 'MapToolbar');
      assert.equal(flatten(toolbar).flexDirection, 'row');
    } else {
      assert.equal(mapHeading.props.children.props.children, 'Fuel map');
      assert.equal(toolbar.props.children.type, 'MapToolbar');
      assert.equal(flatten(mapHeading).paddingTop, 12);
      assert.equal(flatten(mapHeading).position, undefined, 'The mobile map heading scrolls normally');
    }
    assert.equal(flatten(card).position, 'sticky');
    assert.equal(flatten(card).top, 0);
    intro.props.onLayout({ nativeEvent: { layout: { height: 100 } } });
    card.props.onLayout({ nativeEvent: { layout: { y: 100, height: 92 } } });
    await screen.settle();
    assert.equal(flatten(pageScroll().children[3]).position, 'sticky');
    assert.equal(flatten(pageScroll().children[3]).top, 92, 'The toolbar pins just below the measured card');
    for (const y of [99, 100, 101, 99]) {
      pageScroll().onScroll({ nativeEvent: { contentOffset: { y } } });
      await screen.settle();
      assert(hasText(screen, 'Fuel area') && hasText(screen, 'Fuel map'), 'Crossing the pin point leaves heading layout unchanged');
    }
  }
  const nativeSticky = harness({ platform: 'ios' });
  await nativeSticky.settle();
  const nativePage = () => nativeSticky.nodes().find(node => node.type === 'RefreshableScrollView').props;
  nativePage().children[1].props.onLayout({ nativeEvent: { layout: { y: 100, height: 92 } } });
  nativePage().children[3].props.onLayout({ nativeEvent: { layout: { y: 244, height: 50 } } });
  await nativeSticky.settle();
  nativePage().onScroll({ nativeEvent: { contentOffset: { y: 160 } } });
  nativeSticky.render();
  const translateY = index => Object.assign({}, ...nativePage().children[index].props.style).transform[0].translateY;
  assert.equal(translateY(1), 60, 'The native card stays at the top after passing its heading');
  assert.equal(translateY(3), 8, 'The native toolbar stays directly below the card');
  assert(hasText(nativeSticky, 'Fuel area') && hasText(nativeSticky, 'Fuel map'), 'Native headings also keep their normal layout');
  assert.equal(cardContainerStyle.backgroundColor, undefined, 'The pinned Fuel area container stays transparent');
  assert.ok(Object.assign({}, ...areaPanelNode().props.style).boxShadow, 'The pinned Fuel area card keeps its shadow');
  assert(!hasText(desktop, 'Est. ₱/L'), 'Desktop hides the summary without estimates');
  desktop.setMapPrice(cityId(manila), { ...cityPrices, cityId: cityId(manila) });
  await desktop.settle();
  checkFuelPriceRow(desktop);
  assert.equal(areaCardHeight(desktop), areaPanel.minHeight, 'Desktop reserves the same height with or without fuel prices');
  const desktopSummary = desktop.nodes().find(n => n.type === 'DesktopFuelAreaSlot').props.children;
  assert.deepEqual(Array.from(desktopSummary.props.children.flat(), node => node.props.children),
    ['Est. ₱/L', '· Gas 91 60–68', '· Diesel 52–58'], 'Desktop shows estimates below the top header selector');
  assert.equal(areaButton(desktop).props.accessibilityLabel, 'Change fuel price location. Manila');
  areaButton(desktop).props.onPress(); await desktop.settle();
  assert.equal(areaButton(desktop), undefined, 'The desktop header replaces the location button with search');
  assert(desktop.nodes().some(n => n.type === 'TextInput' && n.props.placeholder === 'Search city or province'));
  assert(desktop.button('Manila').props.accessibilityState.selected);
  assert(hasText(desktop, '✓'));
  desktop.documentEvents.get('keydown')({ key: 'Escape', preventDefault() {} });
  await desktop.settle();
  assert.equal(areaButton(desktop).props.accessibilityLabel, 'Change fuel price location. Manila');
  areaButton(desktop).props.onPress(); await desktop.settle();
  desktop.nodes().find(node => node.type === 'TextInput').props.onChangeText('Cebu City'); await desktop.settle();
  desktop.button('Cebu City').props.onPress(); await desktop.settle();
  assert.equal(areaButton(desktop).props.accessibilityLabel, 'Change fuel price location. Cebu City');
  assert(!hasText(desktop, 'Est. ₱/L'), 'Switching area clears the previous estimates');
  for (const layout of [{ width: 390 }, { width: 1024 }, { width: 390, platform: 'ios' }]) {
    const tabs = harness({ ...layout, pathname: '/news' });
    await tabs.settle();
    assert(hasText(tabs, 'News'));
    assert.equal(areaButton(tabs), undefined, 'News hides the fuel location picker');
    tabs.navigate('/weekly-changes'); await tabs.settle();
    assert(hasText(tabs, 'Weekly Changes'));
    assert.equal(areaButton(tabs), undefined, 'Weekly Changes hides the fuel location picker');
    assert.equal(tabs.calls.length, 0, 'Non-price tabs do not request the location directory');

    tabs.navigate('/'); await tabs.settle();
    const input = () => tabs.nodes().find(n => n.type === 'TextInput');
    areaButton(tabs).props.onPress(); await tabs.settle();
    input().props.onChangeText('cebu'); await tabs.settle();
    tabs.button('Cebu City').props.onPress(); await tabs.settle();
    assert.equal(selectedArea(tabs), 'Cebu City');
    assert(selection.sameLocation(map(tabs).location, cebu));

    areaButton(tabs).props.onPress(); await tabs.settle();
    input().props.onChangeText('manila'); await tabs.settle();
    tabs.navigate('/news'); await tabs.settle();
    assert.equal(areaButton(tabs), undefined);
    assert.equal(input(), undefined, 'Leaving Fuel Prices closes the search');
    tabs.navigate('/'); await tabs.settle();
    assert.equal(selectedArea(tabs), 'Cebu City', 'The selection survives a tab switch');
    assert(selection.sameLocation(map(tabs).location, cebu));
    assert.equal(input(), undefined);
    areaButton(tabs).props.onPress(); await tabs.settle();
    assert.equal(input().props.value, '', 'Reopening the picker clears the previous query');
    input().props.onChangeText('Negros Oriental'); await tabs.settle();
    assert(tabs.button('Amlan'), 'Province search includes municipalities without current DOE reports');
    tabs.button('Close location search').props.onPress(); await tabs.settle();
    assert.equal(input(), undefined);
    assert.equal(areaButton(tabs).props.accessibilityLabel, 'Change fuel price location. Cebu City');
    areaButton(tabs).props.onPress(); await tabs.settle();
    input().props.onChangeText('Zamboanguita'); await tabs.settle();
    tabs.button('Zamboanguita').props.onPress(); await tabs.settle();
    assert.equal(selectedArea(tabs), 'Zamboanguita');
    assert.equal(map(tabs).location.province, 'Negros Oriental');
  }
  const mobileContent = h.nodes();
  assert(mobileContent.findIndex(n => n.type === 'FuelMap') < mobileContent.findIndex(n => n.props?.children === 'Est. ₱/L'),
    'Mobile web shows estimates after the map');
  assert.equal(h.button('View DOE company prices'), undefined);
  assert(hasText(h, 'Lowest reported price first'), 'The initial company report is shown automatically');
  assert.equal(h.button('Sort:'), undefined, 'Row order is fixed');
  const rangeCell = h.nodes().find(n => n.props?.children === '₱64.00–75.08');
  assert.equal(rangeCell?.props.numberOfLines, 1, 'Company price ranges use a peso sign and one line');

  let finishCebu;
  h.setResponse(() => new Promise(resolve => { finishCebu = resolve; }));
  map(h).onLocationChange(cebu, cityId(cebu)); await h.settle();
  assert.equal(selectedArea(h), 'Cebu City');
  assert.equal(map(h).location, null, 'Tapping a city does not change the camera target');
  const nodes = h.nodes();
  assert(nodes.findIndex(n => n.type === 'MapContent') < nodes.findIndex(n => n.props?.children === 'Loading company prices…'));
  assert(!hasText(h, 'Lowest reported price first'), 'The previous company table clears while loading');

  h.setResponse(async () => { throw new ApiError(404); });
  map(h).onLocationChange(imusLocation, cityId(imusLocation)); await h.settle();
  const empty = 'No recent DOE company prices are available for this area.';
  assert(hasText(h, empty));
  assert(!hasText(h, 'Est. ₱/L'), 'Changing to an area without estimates clears the summary');
  assert.equal(h.nodes().filter(n => n.type === 'ThemedText' && n.props.children === 'Imus').length, 3,
    'The location picker, Fuel area card, and company section name the selected area');
  assert(areaButton(h).props.children.some(node =>
    node.props?.children?.some?.(label => label.props?.children === 'Cavite')),
  'The mobile picker includes the selected city’s province');
  finishCebu({ locations: [cebu, manila], selected: { ...cebu, prices: [reportedPrice] } }); await h.settle();
  assert(hasText(h, empty), 'A late report cannot replace the selected area’s empty state');
  assert(!hasText(h, 'Lowest reported price first'));
  h.setMapPrice(cityId(imusLocation), { ...cityPrices, cityId: cityId(imusLocation), priceKind: 'estimated',
    asOf: '2026-11-29', estimatedCompanyPrices: [
      { oilCompany: 'Example Oil', fuelGrade: 'RON 91', minPricePerLiter: 60, maxPricePerLiter: 68 },
      { oilCompany: 'Example Oil', fuelGrade: 'RON 95', minPricePerLiter: 66, maxPricePerLiter: 72 },
      { oilCompany: 'Example Oil', fuelGrade: 'DIESEL', minPricePerLiter: 52, maxPricePerLiter: 58 },
    ] });
  await h.settle();
  assert(!hasText(h, empty), 'Company estimates appear even if DOE browse has no recent report');
  assert(hasText(h, 'Lowest estimated price first'));
  for (const [grade, label] of [['Gasoline 91', '60.00–68.00'], ['Gasoline 95', '66.00–72.00'], ['Diesel', '52.00–58.00']]) {
    const cell = h.nodes().find(n => n.props?.accessibilityLabel === `Example Oil, ${grade}, estimated, ${label} pesos per liter`);
    assert.equal(cell?.props.children, `₱${label}`);
    assert.equal(cell?.props.numberOfLines, 1);
  }
  map(h).onLocationChange(cebu, cityId(cebu)); await h.settle();
  assert.equal(browserCalls(h).length, 3, 'Returning to a city reuses its cached report');
  assert(hasText(h, 'Lowest reported price first'), 'A map response without company estimates still uses the DOE company report');
  for (const grade of ['Diesel', 'Gasoline 91', 'Gasoline 95']) assert(hasText(h, grade));
  assert(h.nodes().some(n => n.props?.accessibilityLabel?.startsWith('Example Oil, Gasoline 91, 64.00')));

  const ranked = harness();
  ranked.setResponse(async () => ({ selected: { ...manila, prices: [
    { ...reportedPrice, oilCompany: 'Alpha', ...bounds(72, 74) },
    { ...reportedPrice, oilCompany: 'Zulu', ...bounds(65, 80) },
    { ...reportedPrice, oilCompany: 'Bravo', fuelGrade: 'DIESEL', ...bounds(65, 67) },
    { ...reportedPrice, oilCompany: 'Alpha', fuelGrade: 'RON 95', ...bounds(69, 70) },
  ] } }));
  await ranked.settle();
  const rowNames = ranked.nodes().filter(n => n.type === 'ThemedText' &&
    ['Alpha', 'Bravo', 'Zulu'].includes(n.props.children)).map(n => n.props.children);
  assert.deepEqual(rowNames, ['Bravo', 'Zulu', 'Alpha'],
    'Company rows sort by each lowest current price across fuels, with ties sorted by name');

  const searchLocations = [manila, { city: 'North Cebu', province: 'Cebu' },
    ...Array.from({ length: 12 }, (_, i) => ({ city: `Area ${i}`, province: 'Cebu' })), cebu];
  h.setResponse(async location => ({ locations: searchLocations, selected: { ...location, prices: [reportedPrice] } }));
  const searchInput = () => h.nodes().find(node => node.type === 'TextInput');
  const searchList = () => h.nodes().find(node => node.type === 'ScrollView' && node.props.nestedScrollEnabled);
  const searchResults = () => searchList().props.children[0];
  assert(!searchInput());
  areaButton(h).props.onPress(); await h.settle();
  assert.equal(browserCalls(h).at(-1), 'default', 'Area search loads its directory on demand');
  assert(searchInput());
  const resultName = index => searchResults()[index].props.children[0].props.children[0].props.children;
  assert.equal(resultName(0), 'Cebu City', 'The selected city appears first');
  const initialCount = searchResults().length;
  const nearListEnd = { nativeEvent: { contentSize: { height: 2000 }, contentOffset: { y: 1712 }, layoutMeasurement: { height: 288 } } };
  searchList().props.onScroll(nearListEnd); await h.settle();
  assert(searchResults().length > initialCount, 'Scrolling reveals additional locations');
  for (let batch = 0; batch < 52; batch++) { searchList().props.onScroll(nearListEnd); await h.settle(); }
  assert.equal(searchResults().length, index.cities.length + 13, 'Browsing reaches the entire map directory and DOE-only entries');
  const alphabetical = searchResults().slice(1).map((_, index) => resultName(index + 1));
  assert(alphabetical.every((name, index) => index === 0 || alphabetical[index - 1].localeCompare(name) <= 0));
  searchInput().props.onChangeText('cebu'); await h.settle();
  assert.equal(resultName(0), 'Cebu City', 'City prefix matches come before province-only matches');
  assert.equal(resultName(1), 'North Cebu', 'City substring matches come before province-only matches');
  let stopped = false;
  searchInput().props.onPointerDown({ stopPropagation: () => { stopped = true; } });
  assert(stopped, 'Pointer presses inside the header field keep search open');
  h.button('Close location search').props.onPress(); await h.settle();
  assert(!searchInput());
  assert.equal(areaButton(h).props.accessibilityState.expanded, false);
  areaButton(h).props.onPress(); await h.settle();
  assert.equal(searchInput().props.value, '', 'Reopening starts with a fresh query');
  searchResults()[0].props.onPress(); await h.settle();
  assert.equal(map(h).location.city, 'Cebu City', 'Search selection can center the map');
  const beforeRefresh = browserCalls(h).length;
  h.foreground(); h.foreground(); await h.settle();
  assert.equal(browserCalls(h).length, beforeRefresh + 1, 'Foreground refresh reloads the visible company report');
  assert.equal(h.calls.filter(value => value === 'news refresh').length, 1);
  assert(!h.calls.includes('local refresh'), 'Foreground refresh does not request a new GPS fix');
  h.fuel.localItem = { area: { city: 'Manila', province: 'Metro Manila', name: 'Manila' } };
  h.render(); await h.settle();
  assert.equal(map(h).location.city, 'Cebu City', 'Late GPS cannot override manual selection');
  map(h).onReturnToLocation(); await h.settle();
  assert.equal(map(h).location.city, 'Manila');
  assert(h.nodes().some(n => n.type === 'RecentPriceUpdates'));
  h.auth.session = null; h.render(); await h.settle();
  assert(h.nodes().some(n => n.props?.title === 'Reconnect'));

  const resume = harness({ locationPermission: 'granted' });
  resume.fuel.userCoordinates = { latitude: 14.6, longitude: 120.98 };
  resume.fuel.resolvedArea = manila;
  await resume.settle();
  map(resume).onLocationChange(cavite);
  await resume.settle();
  const mapLocationBeforeReturn = map(resume).location;
  map(resume).ref.current = { refresh: async () => { resume.calls.push('map refresh'); } };
  resume.foreground(); await resume.settle();
  assert.equal(selectedArea(resume), 'Cavite');
  assert.equal(map(resume).location, mapLocationBeforeReturn, 'Returning preserves the map focus target');
  assert.equal(browserCalls(resume).at(-1), cavite, 'Returning refreshes prices for the selected province');
  assert(resume.calls.includes('map refresh'), 'Returning still refreshes map prices');
  assert(!resume.calls.includes('local refresh'), 'Returning with permission does not request GPS');
  await resume.nodes().find(node => node.type === 'RefreshableScrollView').props.onRefresh();
  assert(resume.calls.includes('local refresh'), 'An explicit refresh can still update device location');

  let selectedCity;
  const mapProps = { ref: { current: null }, userCoordinates: null, onReturnToLocation: () => { returned++; },
    onLocationChange: (location, id) => { selectedCity = { location, id }; } };
  let returned = 0;
  const mapSnapshot = { index, cities: [], features: [], prices: new Map(), pendingPriceIds: new Set(),
    viewport: null, loading: false, error: null };
  const startupProps = { ...mapProps, initialLocationPending: true };
  const startupMap = harness({ props: startupProps, snapshot: { ...mapSnapshot, index: null, loading: true } });
  startupMap.auth.session = null;
  startupMap.auth.loading = true;
  startupMap.render();
  assert(hasText(startupMap, 'Finding your area…'));
  assert(startupMap.nodes().some(n => n.type === 'LocationSearchShimmer' && n.props.active));
  assert(!startupMap.nodes().some(n => n.type === 'ActivityIndicator'));
  startupMap.auth.loading = false;
  startupProps.initialLocationPending = false;
  startupMap.render();
  assert(hasText(startupMap, 'Loading map…'));
  assert(startupMap.nodes().some(n => n.type === 'LocationSearchShimmer' && n.props.active));

  const pendingMap = harness({ props: { ...mapProps, initialLocationPending: true }, snapshot: mapSnapshot });
  await pendingMap.settle();
  assert(hasText(pendingMap, 'Finding your area…'));
  assert(pendingMap.nodes().some(n => n.type === 'LocationSearchShimmer' && n.props.active));
  assert(!pendingMap.nodes().some(n => n.type === 'MapRenderer'), 'Do not mount the Manila map while location is pending');
  const mapHarness = harness({ props: mapProps, snapshot: mapSnapshot, boundary: imusBoundary });
  await mapHarness.settle();
  for (const screen of [mapHarness, harness({ width: 1440, props: mapProps, snapshot: mapSnapshot })]) {
    await screen.settle();
    const title = screen.nodes().find(n => n.type === 'ThemedText' && n.props.children === 'Fuel map');
    const style = Object.assign({}, ...title.props.style);
    assert.equal(style.color, areaHeadingStyle.color, 'The headings share the same text color');
    assert.equal(style.fontSize, 15, 'The map heading uses a more readable size at both widths');
    assert.equal(style.borderLeftColor, areaHeadingStyle.borderLeftColor, 'The headings share an orange accent');
    assert.equal(style.backgroundColor, undefined);
    const nationwide = screen.nodes().find(node => node.props?.accessibilityLabel === 'Show nationwide');
    const buttonStyle = Object.assign({}, ...nationwide.props.style({ hovered: false, pressed: false }));
    assert.equal(buttonStyle.minHeight, 38, 'The map level pill uses the shorter buttons at both widths');
    const pill = screen.nodes().find(node => node.type === 'View' && node.props.children?.props?.id === 'map-level-tabs');
    assert.match(Object.assign({}, ...pill.props.style).boxShadow, /0px 5px/, 'The level pill casts a bottom shadow');
  }
  assert(!mapHarness.nodes().some(n => n.type === 'LocationSearchShimmer'));
  const locationButton = (label = 'My city') => mapHarness.nodes().find(n => n.props?.accessibilityLabel === label);
  const myLocation = () => locationButton('My location').props;
  const myCityIcon = () => locationButton().props.children[0].props.children.props;
  const myLocationIcon = (label = 'My location') => locationButton(label).props.children[0].props.children[1].props;
  const metroButton = () => mapHarness.button('Center on Metro Manila');
  const renderer = () => mapHarness.nodes().find(n => n.type === 'MapRenderer').props;
  assert.equal(locationButton().props.accessibilityState.selected, false, 'The Nationwide startup does not activate My city');
  assert.equal(myCityIcon().color, colors.muted);
  assert.equal(renderer().metroBounds, undefined, 'The default camera opens at Nationwide');
  assert.equal(locationButton('Allow location').props.disabled, true, 'Location needs a request handler');
  assert.equal(renderer().selected, index.defaultCityId, 'City of Manila is highlighted by default');
  assert.equal(renderer().focusBounds, undefined, 'The fallback city does not move the Nationwide camera');
  assert.equal(renderer().hideAreaBoundaries, false, 'The default city view retains its highlight');
  let locationAttempts = 0;
  mapProps.onRequestLocation = () => { locationAttempts++; };
  mapProps.locationPermission = 'dismissed';
  mapHarness.render(); await mapHarness.settle();
  const idleLocation = locationButton();
  assert.equal(myCityIcon().name, 'map');
  assert.equal(idleLocation.props.disabled, false, 'My city is available after dismissing location');
  idleLocation.props.onPress();
  await mapHarness.settle();
  assert.equal(locationAttempts, 0, 'My city never opens the permission prompt');
  const allowLocation = () => locationButton('Allow location').props;
  assert.equal(allowLocation().accessibilityState.disabled, false);
  assert.equal(myLocationIcon('Allow location').name, 'location-pin');
  assert.equal(myLocationIcon('Allow location').color, colors.muted);
  const controls = mapHarness.nodes().find(n => n.props?.children?.[0]?.props?.accessibilityLabel === 'My city');
  const controlsWidth = 208;
  controls.props.onLayout({ nativeEvent: { layout: { width: controlsWidth } } });
  await mapHarness.settle();
  assert.equal(renderer().locationControlWidth, controlsWidth, 'Reserve the measured width for map label clearance');
  allowLocation().onPress(); await mapHarness.settle();
  assert.equal(locationAttempts, 1);
  assert.equal(renderer().selected, index.defaultCityId, 'Requesting access keeps Manila visible until a fix');
  mapProps.locationBusy = true;
  mapHarness.render(); await mapHarness.settle();
  assert.equal(locationButton().props.disabled, false, 'My city remains available while permission is pending');
  assert.equal(allowLocation().accessibilityState.disabled, true, 'Prevent duplicate permission requests');
  mapProps.locationBusy = false;
  mapProps.locationPermission = 'blocked';
  mapProps.locationNote = 'Enable location in settings.';
  mapHarness.render(); await mapHarness.settle();
  const blockedLocation = locationButton();
  assert.equal(blockedLocation.props.accessibilityState.selected, false, 'Denied permission leaves My city inactive at Nationwide');
  assert.equal(myCityIcon().name, 'map');
  assert.equal(locationButton('Allow location'), undefined, 'A browser denial hides the retry action');
  const settingsButton = () => locationButton('Location blocked').props;
  assert.equal(settingsButton().disabled, false);
  assert.equal(settingsButton().accessibilityState.expanded, false);
  assert.equal(settingsButton().children[1].props.style.findLast(style => style?.color).color, colors.muted, 'The blocked label is muted');
  settingsButton().onPress(); await mapHarness.settle();
  assert.equal(locationAttempts, 1, 'Settings help never requests another popup');
  assert.equal(settingsButton().accessibilityState.expanded, true);
  assert(hasText(mapHarness, 'Allow Location in your browser’s site settings, then reload.'));
  settingsButton().onPress(); await mapHarness.settle();
  assert.equal(settingsButton().accessibilityState.expanded, false);
  mapProps.manualLocation = cebu;
  mapSnapshot.viewport = { bounds: index.bbox, zoom: 6, width: 1200, height: 560 };
  mapHarness.render(); await mapHarness.settle();
  assert.equal(locationButton().props.disabled, false, 'A manually selected city works with permission denied');
  locationButton().props.onPress(); await mapHarness.settle();
  const cebuArea = selection.mapAreaForLocation(index, cebu);
  assert.equal(renderer().selected, cebuArea.id);
  assert.deepEqual([...renderer().zoomFocus.center], [...compile('map/geometry').boundsCenter(cebuArea.bbox)]);
  assert.equal(settingsButton().disabled, false, 'Settings help remains available with a manual city selected');
  mapProps.manualLocation = null;
  mapSnapshot.viewport = null;
  mapProps.ref.current.clearSelection();
  await mapHarness.settle();
  delete mapProps.onRequestLocation;
  mapProps.locationPermission = 'granted';

  const hierarchy = compile('map/hierarchy');
  const metroBounds = hierarchy.metroManilaBounds(index);
  for (const city of index.cities.filter(city => city.regionId === '1300000000')) {
    assert(city.bbox[0] >= metroBounds[0] && city.bbox[2] <= metroBounds[2]);
    assert(city.bbox[1] >= metroBounds[1] && city.bbox[3] <= metroBounds[3]);
  }
  for (const width of [320, 1200]) {
    const size = { width, height: 560 };
    const camera = hierarchy.defaultMapCamera(index, size, metroBounds);
    assert.equal(hierarchy.mapLevel(index, { ...size, zoom: camera.zoom }), 'city');
    assert(camera.zoom <= compile('map/geometry').fitZoom(metroBounds, width, size.height, 0), 'The city-level camera fits the entire region');
    const initialSnapshot = { ...mapSnapshot, viewport: { ...size, bounds: metroBounds, zoom: camera.zoom } };
    const { mapLabels, placeLabels } = compile('map/labels');
    assert.equal(placeLabels(mapLabels(initialSnapshot, renderer().selected), initialSnapshot.viewport)[0].id,
      index.defaultCityId, 'Manila gets the first visible price card');
  }
  mapProps.userCoordinates = { latitude: 14.43, longitude: 120.94 };
  mapHarness.render(); await mapHarness.settle();
  assert(locationButton());
  assert.equal(renderer().selected, null, 'A GPS fix replaces the fallback highlight');
  const camera = () => renderer().locationFocus;
  const devicePoint = [120.94, 14.43];
  assert.deepEqual([...renderer().userPoint], devicePoint, 'The blue dot uses the reported coordinates');
  assert.deepEqual([...camera().center], devicePoint);
  assert.equal(camera().zoom, 12, 'A newly granted fix opens at city scale');
  assert.equal(camera().animate, false, 'The initial fix uses the startup camera behavior');
  assert.equal(camera().areaBounds, undefined, 'Use GPS until the city is resolved');
  const gpsViewport = { bounds: [120.84, 14.38, 121.04, 14.48], zoom: 12, width: 1200, height: 560 };
  mapSnapshot.viewport = gpsViewport;
  mapHarness.render(); await mapHarness.settle();
  assert.equal(locationButton().props.accessibilityState.selected, true);
  mapSnapshot.viewport = { ...gpsViewport, bounds: [120.89, 14.38, 121.09, 14.48] };
  mapHarness.render(); await mapHarness.settle();
  assert.equal(locationButton().props.accessibilityState.selected, false, 'Panning away mutes My city even with the GPS fix still visible');
  mapSnapshot.viewport = { ...gpsViewport, bounds: [121.02, 14.38, 121.22, 14.48] };
  mapHarness.render(); await mapHarness.settle();
  assert.equal(locationButton().props.accessibilityState.selected, false, 'An offscreen GPS fix mutes the control');
  mapSnapshot.viewport = null;

  mapProps.userLocation = { city: 'Imus', province: 'Cavite' };
  mapHarness.render(); await mapHarness.settle();
  const imus = index.cities.find(city => /imus/i.test(city.name));
  assert.equal(JSON.stringify(camera().areaBounds), JSON.stringify(imus.bbox), 'Once resolved, center the full Imus outline');
  mapSnapshot.viewport = { ...gpsViewport, bounds: imus.bbox };
  mapHarness.render(); await mapHarness.settle();
  assert.equal(locationButton().props.accessibilityState.selected, true, 'The detected city position keeps the control active');
  mapSnapshot.viewport = { ...gpsViewport, bounds: index.cities.find(city => city.id === index.defaultCityId).bbox };
  mapHarness.render(); await mapHarness.settle();
  assert.equal(locationButton().props.accessibilityState.selected, false, 'An offscreen city mutes the control');
  assert.ok(!locationButton().props.disabled, 'The muted control still recenters the map');
  mapSnapshot.viewport = null;

  mapProps.location = cebu;
  mapHarness.render(); await mapHarness.settle();
  assert.equal(JSON.stringify(camera().areaBounds), JSON.stringify(imus.bbox), 'Browsing another city must not change the saved home center');
  const firstFocus = camera();
  mapHarness.render(); await mapHarness.settle();
  assert.equal(camera(), firstFocus, 'Unrelated renders must not recenter a panned map');
  locationButton().props.onPress(); await mapHarness.settle();
  const recenteredCity = camera();
  assert.equal(recenteredCity.animate, true, 'My city requests an animated camera move');
  assert.notEqual(recenteredCity, firstFocus, 'Recenter works even when the area and coordinates are unchanged');
  locationButton().props.onPress(); await mapHarness.settle();
  assert.notEqual(camera(), recenteredCity);
  assert.equal(returned, 2);
  mapProps.location = mapProps.userLocation;
  mapHarness.render(); await mapHarness.settle();
  mapSnapshot.viewport = { ...gpsViewport, bounds: imus.bbox };
  const bacoor = cityId({ city: 'Bacoor', province: 'Cavite' });
  mapHarness.render(); await mapHarness.settle();
  assert.equal(locationButton().props.accessibilityState.selected, true);
  renderer().onSelect(bacoor, true); await mapHarness.settle();
  await new Promise(resolve => setTimeout(resolve, 280)); await mapHarness.settle();
  assert.equal(renderer().zoomFocus?.animate, true, 'Tapping a price label animates the camera to its area');
  assert.deepEqual([...renderer().zoomFocus.center], [...compile('map/geometry').boundsCenter(index.cities.find(city => city.id === bacoor).bbox)]);
  assert.equal(renderer().selected, bacoor, 'Selecting another city overrides the detected city highlight');
  assert.equal(locationButton().props.accessibilityState.selected, false, 'Selecting another city mutes My city');
  assert.equal(myCityIcon().color, colors.muted);
  locationButton().props.onPress(); await mapHarness.settle();
  assert.equal(renderer().selected, imus.id, 'Returning to the same GPS location restores the detected city highlight');
  assert.equal(locationButton().props.accessibilityState.selected, true, 'Recentering restores the active My city button');
  assert.equal(myCityIcon().color, colors.accent);
  const selectedColor = myCityIcon().color;
  assert.equal(myLocation().disabled, false, 'A usable fix enables My location');
  assert.equal(renderer().locationControlWidth, controlsWidth, 'Both controls reserve the same space before and after a fix');
  assert.equal(myLocationIcon().color, colors.muted);
  assert(!mapHarness.nodes().some(node => node.type === 'LocationPulse'));
  myLocation().onPress(); await mapHarness.settle();
  const preciseFocus = camera();
  assert.deepEqual([...preciseFocus.center], devicePoint);
  assert.equal(preciseFocus.zoom, 16, 'My location opens street-level zoom');
  assert.equal(preciseFocus.animate, true, 'My location requests an animated camera move');
  assert.equal(preciseFocus.areaBounds, undefined);
  assert.equal(renderer().hideAreaBoundaries, true, 'My location suppresses the geographic overlay');
  assert.equal(renderer().selected, imus.id, 'My location preserves the city selection for prices');
  assert.deepEqual([...renderer().userPoint], devicePoint);
  assert.equal(myLocation().accessibilityState.selected, true);
  assert.equal(mapHarness.nodes().find(node => node.type === 'LocationPulse')?.props.active, true);
  assert.equal(myLocationIcon().color, selectedColor, 'Both controls share the selected blue');
  assert.equal(myCityIcon().color, colors.muted);
  assert(renderer().stationPricing, 'The highlighted city supports station cards');
  mapProps.location = null;
  mapProps.userLocation = null;
  mapHarness.render(); await mapHarness.settle();
  mapProps.location = mapProps.userLocation = imusLocation;
  mapHarness.render(); await mapHarness.settle();
  assert.equal(camera(), preciseFocus, 'Resolving the city after My location leaves the precise camera alone');
  assert.equal(renderer().focusBounds, undefined);
  mapSnapshot.viewport = { ...mapSnapshot.viewport, zoom: 16 };
  mapSnapshot.cities = [imus];
  mapProps.stationPriceSource = { cityId: imus.id, label: 'City estimate', prices: imusReport.prices };
  mapHarness.render(); await mapHarness.settle();
  const branch = { id: 'branch', name: 'Flying V Anabu', count: 1, lng: imus.labelPoint[0], lat: imus.labelPoint[1] };
  const neighboringCity = index.cities.find(city => city.id === bacoor);
  const neighboringBranch = { ...branch, id: 'neighbor', lng: neighboringCity.labelPoint[0], lat: neighboringCity.labelPoint[1] };
  const group = { id: 'group', count: 2, members: [branch, neighboringBranch] };
  const { stationCompanyPrice } = compile('map/station-prices');
  renderer().stationPricing.open(group); await mapHarness.settle();
  const stationDetails = mapHarness.nodes().find(n => n.type === 'StationPriceDetails');
  assert.equal(stationDetails.props.station, group, 'A cluster opens the stations in the current view');
  assert.deepEqual(Array.from(stationCompanyPrice(branch, stationDetails.props).company.rows, ({ label, price }) => [label, price]),
    [['Gasoline 91', '64.00–67.60'], ['Gasoline 95', '65.00–68.60'], ['Diesel', '84.09–84.10']]);
  assert.equal(renderer().zoomFocus, null, 'Viewing a priced cluster keeps the current camera');
  assert.equal(stationCompanyPrice(neighboringBranch, stationDetails.props).company, undefined,
    'A station across the boundary never inherits the selected city’s price');
  renderer().onStationPinPress(branch, mapSnapshot.viewport); await mapHarness.settle();
  assert.deepEqual([...renderer().zoomFocus.center], [branch.lng, branch.lat]);
  assert.equal(renderer().zoomFocus.animate, true, 'Tapping an individual station animates the camera');
  renderer().onSelect(bacoor); await mapHarness.settle();
  assert.equal(renderer().hideAreaBoundaries, false, 'Selecting a city restores the boundaries');
  const mapHandle = mapProps.ref.current;
  assert.equal(mapHandle.focusStation(branch, bacoor), false, 'Reject a city outside the current company price source');
  assert(mapHandle.focusStation(branch, imus.id));
  await mapHarness.settle();
  assert.equal(renderer().selected, imus.id, 'Focus restores the report city when a different area is highlighted');
  assert.deepEqual([...renderer().zoomFocus.center], [branch.lng, branch.lat]);
  assert.equal(renderer().zoomFocus.zoom, compile('map/geometry').MAX_ZOOM);
  const branchDetails = mapHarness.nodes().find(n => n.type === 'StationPriceDetails').props;
  assert.equal(branchDetails.station, branch);
  assert.equal(stationCompanyPrice(branch, branchDetails).company.rows.find(row => row.fuel === 'diesel').price, '84.09–84.10');
  locationButton().props.onPress(); await mapHarness.settle();
  assert.deepEqual([...camera().areaBounds], imus.bbox, 'My city fits the detected city again');
  assert.equal(renderer().hideAreaBoundaries, false, 'My city restores the highlight');
  assert.equal(myLocation().accessibilityState.selected, false);
  assert(renderer().stationPricing, 'My city keeps station cards available');
  assert.equal(mapHarness.nodes().find(n => n.type === 'StationPriceDetails'), undefined);
  mapSnapshot.viewport = null;
  mapProps.location = cebu;
  mapProps.userCoordinates = { latitude: 51.5, longitude: -0.1 };
  mapHarness.render(); await mapHarness.settle();
  assert.equal(myLocation().disabled, true, 'Do not enable the pin outside map coverage');
  assert.equal(camera(), null);
  assert.equal(renderer().userPoint, undefined);
  mapProps.userCoordinates = null;
  mapHarness.render(); await mapHarness.settle();
  assert.equal(myLocation().disabled, true, 'Clearing the location disables the pin');
  const levelButtons = () => mapHarness.nodes().filter(n => n.type === 'Pressable' && n.props?.accessibilityLabel?.startsWith('Show '));
  assert.equal(levelButtons().length, 5);
  assert(levelButtons().every(n => n.props.disabled), 'Level controls wait for a usable map viewport');
  const zoomReadout = () => mapHarness.nodes().find(n => /^Zoom \d/.test(n.props?.children));
  assert.equal(zoomReadout(), undefined, 'The zoom readout waits for the map viewport');
  const viewport = { bounds: [120.85, 14.3, 121.05, 14.55], width: 1200, height: 560, zoom: 12 };
  mapSnapshot.viewport = viewport;
  mapHarness.render(); await mapHarness.settle();
  assert.equal(metroButton(), undefined, 'The map header does not offer a separate Metro Manila action');
  assert.equal(zoomReadout()?.props.children, 'Zoom 12.00');
  mapSnapshot.viewport = { ...viewport, zoom: 12.375 };
  mapHarness.render(); await mapHarness.settle();
  assert.equal(zoomReadout()?.props.children, 'Zoom 12.38', 'The readout updates for fractional map zoom');
  mapSnapshot.viewport = viewport;
  mapHarness.render(); await mapHarness.settle();
  const selectedLevels = () => levelButtons().filter(n => n.props.accessibilityState.selected);
  renderer().onSelect(imus.id); await mapHarness.settle();
  await new Promise(resolve => setTimeout(resolve, 280)); await mapHarness.settle();
  assert.equal(renderer().selected, imus.id, 'Tapping a city overrides the default selection');
  const geometry = compile('map/geometry');
  assert.equal(renderer().zoomFocus?.zoom, geometry.fitZoom(imus.bbox, viewport.width, viewport.height, geometry.AREA_FIT_PADDING),
    'Tapping the city boundary fits the full city to the viewport');
  assert(renderer().stationPricing, 'A highlighted city supports station cards without GPS');
  assert.equal(selectedCity.id, imus.id, 'A city without cached prices still updates the screen selection');
  assert(selection.sameLocation(selectedCity.location, imusLocation));
  mapHarness.setMapPrice(imus.id, { ...cityPrices, cityId: imus.id });
  renderer().onSelect(imus.id); await mapHarness.settle();
  assert.equal(selectedCity.id, imus.id);
  assert(selection.sameLocation(selectedCity.location, imusLocation), 'A cached map city can be selected before the DOE area directory loads');
  assert.equal(selectedLevels().length, 1);
  assert.equal(selectedLevels()[0].props.accessibilityLabel, 'Show cities', 'Imus city zoom activates Cities');
  const provincesButton = () => levelButtons().find(n => n.props.accessibilityLabel === 'Show provinces');
  mapProps.locationPermission = 'blocked';
  const compactViewport = { ...viewport, width: 360, height: 500 };
  mapSnapshot.viewport = compactViewport;
  mapHarness.render(); await mapHarness.settle();
  provincesButton().props.onPress(); await mapHarness.settle();
  assert.equal(renderer().zoomFocus.zoom, 7.46,
    'The Manila fallback opens at the compact region card reference zoom');
  const manilaCenter = geometry.boundsCenter(index.cities.find(city => city.id === index.defaultCityId).bbox);
  assert.deepEqual([...renderer().zoomFocus.center], [...manilaCenter], 'Blocked location keeps Manila as the center');

  mapProps.locationPermission = 'granted';
  mapProps.userCoordinates = { latitude: 14.43, longitude: 120.94 };
  mapHarness.render(); await mapHarness.settle();
  provincesButton().props.onPress(); await mapHarness.settle();
  const caviteArea = selection.mapAreaForLocation(index, cavite);
  const region = hierarchy.mapAreas(index, 'region').find(area => area.members.includes(imus));
  assert.equal(renderer().zoomFocus.zoom, Math.min(7.46, hierarchy.areaCamera(region, compactViewport, 'region').zoom),
    'The province pill uses the wider of the compact overview and local region card zoom');
  mapSnapshot.viewport = viewport;
  mapHarness.render(); await mapHarness.settle();
  provincesButton().props.onPress(); await mapHarness.settle();
  assert.equal(renderer().zoomFocus.zoom, 7.2, 'A wide map opens Provinces at the broader desktop zoom');
  assert.deepEqual([...renderer().zoomFocus.center], [...geometry.boundsCenter(caviteArea.bbox)],
    'The wider view stays centered on the detected province');

  mapProps.userCoordinates = null;
  mapHarness.render(); await mapHarness.settle();
  for (const [level, label] of [['province', 'provinces'], ['region', 'regions'], ['island', 'island groups'], ['country', 'nationwide'], ['city', 'cities']]) {
    const button = levelButtons().find(n => n.props.accessibilityLabel === `Show ${label}`);
    button.props.onPress(); await mapHarness.settle();
    const command = mapHarness.nodes().find(n => n.type === 'MapRenderer').props.zoomFocus;
    assert(command.center, 'Each pill supplies a center for its camera command');
    // The fitted camera establishes the zoom band when it settles.
    renderer().onIdle({ ...viewport, bounds: index.bbox, zoom: command.zoom }, command);
    assert.equal(hierarchy.mapLevel(index, mapSnapshot.viewport, mapSnapshot.drillDown), level);
    mapHarness.render(); await mapHarness.settle();
    assert.equal(selectedLevels().length, 1);
    assert.equal(selectedLevels()[0].props.accessibilityLabel, `Show ${label}`);
  }
  mapSnapshot.viewport = { ...viewport, zoom: hierarchy.zoomForLevel(index, viewport, 'province') };
  mapHarness.render(); await mapHarness.settle();
  assert.equal(selectedLevels()[0].props.accessibilityLabel, 'Show provinces', 'Manual zoom-out clears Cities and activates Provinces');
  locationButton().props.onPress(); await mapHarness.settle();
  const manilaBounds = index.cities.find(city => city.id === index.defaultCityId).bbox;
  assert.deepEqual([...renderer().zoomFocus.center], [...geometry.boundsCenter(manilaBounds)], 'My city centers on the City of Manila');
  assert.equal(renderer().zoomFocus.zoom, geometry.fitZoom(manilaBounds, viewport.width, viewport.height, geometry.AREA_FIT_PADDING));
  assert.equal(renderer().selected, index.defaultCityId);
  assert.equal(locationAttempts, 1, 'Only Allow location requested permission');
  mapProps.userCoordinates = { latitude: 14.43, longitude: 120.94 };
  mapHarness.render(); await mapHarness.settle();
  assert.equal(renderer().zoomFocus, null, 'A successful fix supersedes the fallback city command');
  assert.equal(renderer().selected, index.defaultCityId, 'A location fix preserves the city explicitly selected with My city');
  locationButton().props.onPress(); await mapHarness.settle();
  assert.equal(mapHarness.nodes().find(n => n.type === 'MapRenderer').props.zoomFocus, null, 'Returning to location clears the old level command');
  console.log('PASS map levels: five controls, initial disabled state, city/province zoom synchronization, single active level and button camera commands');
  console.log('PASS map location: Nationwide startup, Manila fallback, Imus fix, stable panning, repeat recenter and out-of-coverage handling');
  console.log('PASS Prices screen: cached city ranges, lazy search and automatic company reports, race protection, comparison shortcut, location and refresh');
})().catch(error => { console.error(error); process.exitCode = 1; });
