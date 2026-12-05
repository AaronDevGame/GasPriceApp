// Actual flow hook and adapters with simulated API and OS boundaries.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const range = value => ({ minPrice: value, maxPrice: value, currency: 'PHP', unit: 'liter' });
const point = (date, value) => ({ dataAsOf: date, prices: { diesel: range(value), gasoline91: range(value), gasoline95: range(value) } });
const feed = { items: [{ ...point('2026-09-28', 60), area: { level: 'province', name: 'Cebu', province: 'Cebu' } }] };
function harness(options = {}) {
  const calls = [], effects = [], states = [], modules = new Map();
  const refs = [];
  let onForeground, stateIndex, refIndex;
  class ApiError extends Error {
    constructor(code) { super(code); this.code = code; }
  }
  const auth = { session: { state: options.state ?? 'authenticated' }, loading: false, error: null,
    restore: async () => calls.push('restore'), logout: async () => calls.push('logout') };
  const client = {
    restore: async () => auth.session,
    login: async () => { calls.push('login'); return { state: 'authenticated' }; },
    resume: async () => { calls.push('resume'); return options.resume ? options.resume() : auth.session; },
    request: async (url, init) => {
      calls.push({ url, init });
      if (url.startsWith('/fuel-prices/history')) return { items: [point('2026-09-28', 60), point('2026-09-27', 60)] };
      if (url.startsWith('/fuel-prices/doe?')) {
        if (options.doeFailure) throw new Error('DOE feed unavailable');
        return { city: 'Cebu City', province: 'Cebu', weekStart: '2026-09-22', weekEnd: '2026-09-28',
          prices: [{ oilCompany: 'Shell', fuelGrade: 'RON 91', minPricePerLiter: 61, maxPricePerLiter: 63 }] };
      }
      if (url === '/ai/fuel-prices') {
        if (options.outsideCoverage) throw new ApiError('outside_fuel_coverage');
        if (options.aiFailure) throw new Error('AI unavailable');
        return { result: {
          location: { city: 'Cebu City', province: 'Cebu', region: 'Central Visayas', resolved_area: 'Cebu City, Cebu' },
          estimate_area: { level: 'city', name: 'Cebu City' }, data_as_of: '2026-09-28',
          prices: {
            diesel: { min_price: 55, max_price: 59, currency: 'PHP', unit: 'liter' },
            gasoline_91: { min_price: 60, max_price: 64, currency: 'PHP', unit: 'liter' },
            gasoline_95: { min_price: 65, max_price: 69, currency: 'PHP', unit: 'liter' },
          },
        },
          doePrices: options.doeInAi === false ? null : { city: 'Cebu City', province: 'Cebu', weekStart: '2026-09-22', weekEnd: '2026-09-28',
            prices: [{ oilCompany: 'Petron', fuelGrade: 'DIESEL', minPricePerLiter: 99, maxPricePerLiter: 101 }] } };
      }
      if (options.feedFailure && url.startsWith('/fuel-prices?')) throw new Error('Saved prices unavailable');
      return feed;
    },
  };
  function load(relative) {
    if (modules.has(relative)) return modules.get(relative);
    const exports = {}; modules.set(relative, exports);
    const tsx = path.resolve(__dirname, '../src', relative + '.tsx');
    const filename = fs.existsSync(tsx) ? tsx : path.resolve(__dirname, '../src', relative + '.ts');
    const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
    } }).outputText;
    vm.runInNewContext(code, { exports, URLSearchParams, setTimeout: fn => setTimeout(fn, 0), clearTimeout,
      require: name => {
        if (name === 'react') return {
          createContext: () => ({ Provider: 'AuthProvider' }), useCallback: fn => fn, useEffect: fn => effects.push(fn),
          useRef: current => refIndex === undefined ? { current } : (refs[refIndex++] ??= { current }),
          useState: initial => {
            const index = stateIndex === undefined ? states.length : stateIndex++;
            const cell = states[index] ??= { value: initial };
            return [cell.value, value => { cell.value = value; }];
          },
        };
        if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }) };
        if (name === './foreground') return { subscribeToForeground: callback => {
          onForeground = callback; return () => { onForeground = undefined; };
        } };
        if (name === '@/auth/auth-provider') return { useAuth: () => auth };
        if (name === './header-prices') return { useSetHeaderLocation: () => (area, estimate) => calls.push({ headerArea: area, estimate }) };
        if (relative === 'fuel/header-prices' && ['@/map/cache', '@/auth/foreground'].includes(name)) return {};
        if (name === '@/auth/session' || name === './session') return { authClient: client };
        if (name === './location' && relative === 'fuel/use-fuel-prices' && options.locationReason) return {
          requestLocation: async () => { throw new (load('fuel/location-error').LocationError)(options.locationReason); },
        };
        if (name === './http' || name === '@/auth/http') return { ApiError, errorMessage: () => 'Connection unavailable' };
        if (name === 'expo-location') return {
          Accuracy: { Balanced: 3 },
          getForegroundPermissionsAsync: async () => {
            calls.push('check permission');
            return { granted: !options.denied && !options.unrequested, canAskAgain: !!options.unrequested };
          },
          requestForegroundPermissionsAsync: async () => { calls.push('permission'); return { granted: !options.denied }; },
          getCurrentPositionAsync: async () => { calls.push('coordinates'); if (options.gpsFailure) throw new Error('GPS unavailable'); return { coords: { latitude: 10.3, longitude: 123.8 } }; },
        };
        if (name.startsWith('@/')) return load(name.slice(2));
        if (name.startsWith('./')) return load(path.posix.join(path.posix.dirname(relative), name));
        throw new Error('Unexpected import: ' + name);
      },
    }, { filename });
    return exports;
  }
  const renderFuelPrices = () => {
    stateIndex = refIndex = 0;
    try { return load('fuel/use-fuel-prices').useFuelPrices(); }
    finally { stateIndex = refIndex = undefined; }
  };
  return { load, calls, effects, states, renderFuelPrices, returnToForeground: () => onForeground?.() };
}
async function settle(h) {
  for (let i = 0; i < 50; i++) {
    if (!h.states[4]?.value) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Flow did not settle');
}
(async () => {
  for (const state of ['new', 'signedOut', 'authenticated']) {
    const h = harness({ state }); assert.equal((await h.load('auth/auth-provider').ensureSession()).state, 'authenticated');
    assert.equal(h.calls.includes('login'), state !== 'authenticated');
  }
  const invalid = harness({ state: 'unavailable' }); await assert.rejects(() => invalid.load('auth/auth-provider').ensureSession());
  assert.ok(!invalid.calls.includes('login'));
  console.log('PASS silent startup: new, saved, signed-out and invalid identities');
  let completeResume;
  const provider = harness({ resume: () => new Promise(resolve => { completeResume = resolve; }) });
  provider.load('auth/auth-provider').AuthProvider({ children: null });
  const cleanups = provider.effects.map(effect => effect());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(provider.states[0].value.state, 'authenticated');
  assert.equal(provider.states[1].value, false);
  provider.returnToForeground();
  provider.returnToForeground();
  assert.equal(provider.calls.filter(call => call === 'resume').length, 1);
  assert.equal(provider.states[1].value, false); // No full-screen auth loading during renewal.
  assert.equal(provider.states[0].value.state, 'authenticated');
  completeResume({ state: 'authenticated' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(provider.states[1].value, false);
  cleanups.forEach(cleanup => cleanup?.());
  provider.returnToForeground();
  assert.equal(provider.calls.filter(call => call === 'resume').length, 1);
  const offlineProvider = harness({ resume: () => { throw new Error('Offline'); } });
  offlineProvider.load('auth/auth-provider').AuthProvider({ children: null });
  offlineProvider.effects.forEach(effect => effect());
  await new Promise(resolve => setImmediate(resolve));
  offlineProvider.returnToForeground();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(offlineProvider.states[0].value.state, 'authenticated');
  assert.equal(offlineProvider.states[1].value, false);
  assert.equal(offlineProvider.states[2].value, null);
  assert.ok(offlineProvider.states[3].value.at(-1).message.includes('Session check failed'));
  console.log('PASS foreground provider: no blocking loading, duplicate-return coalescing, cleanup and offline screen preservation');
  const granted = harness(); granted.load('fuel/use-fuel-prices').useFuelPrices(); granted.effects[0](); await settle(granted);
  assert.equal(granted.calls.find(call => call.headerArea)?.headerArea.city, 'Cebu City');
  const { headerArea, estimate } = granted.calls.find(call => call.headerArea);
  const { headerPrice } = granted.load('fuel/header-prices');
  const manila = { city: { name: 'City of Manila', regionId: '1300000000' },
    report: { gasoline: range(70), diesel: range(71) } };
  const header = { area: headerArea, estimate, local: null, manila };
  assert.equal(headerPrice(header, 'gasoline').area, 'Cebu City');
  assert.equal(headerPrice(header, 'gasoline').range.minPrice, 60);
  assert.equal(headerPrice(header, 'diesel').range.minPrice, 55);
  const local = { city: { name: 'City of Cebu', groupName: 'Cebu' }, report: { gasoline: range(62), diesel: null } };
  assert.equal(headerPrice({ ...header, local }, 'gasoline').range.minPrice, 62);
  assert.equal(headerPrice({ ...header, local }, 'diesel').range.minPrice, 55);
  assert.equal(headerPrice({ ...header, local, estimate: null }, 'diesel'), null);
  assert.equal(headerPrice({ ...header, area: null, estimate: null }, 'diesel').area, 'Manila');
  const estimated = { ...local, report: { ...local.report, priceKind: 'estimated', reportedGasoline: range(65) } };
  const reported = headerPrice({ ...header, local: estimated }, 'gasoline', true);
  assert.equal(reported.range.minPrice, 65);
  assert.equal(reported.estimated, false);
  assert.equal(headerPrice({ ...header, local: estimated }, 'diesel', true), null);
  assert.equal(granted.calls[0], 'check permission');
  assert.ok(!granted.calls.includes('permission'), 'Opening the screen checks permission without asking again');
  assert.equal(JSON.stringify(granted.states[7].value), JSON.stringify({ latitude: 10.3, longitude: 123.8 }), 'Expose the successful location fix to the map');
  assert.ok(!granted.calls.some(call => call.url === '/fuel-prices/featured'));
  const ai = granted.calls.find(call => call.url === '/ai/fuel-prices');
  assert.equal(ai.init.method, 'POST'); assert.equal(ai.init.body, JSON.stringify({ latitude: 10.3, longitude: 123.8 }));
  const areaRequest = granted.calls.find(call => call.url?.startsWith('/fuel-prices?'));
  assert.ok(granted.calls.indexOf(ai) < granted.calls.indexOf(areaRequest));
  assert.equal(new URLSearchParams(areaRequest.url.split('?')[1]).get('city'), 'Cebu City');
  assert.equal(granted.states[1].value.prices[0].oilCompany, 'Petron');
  assert.equal(granted.states[0].value.area.name, 'Cebu City');
  assert.equal(granted.states[0].value.prices.gasoline91.minPrice, 60);
  assert.equal(granted.states[0].value.prices.gasoline91.maxPrice, 64);
  assert.ok(!granted.calls.some(call => call.url?.startsWith('/fuel-prices/doe?')));
  assert(!granted.calls.some(call => call.headerArea === null), 'Granted startup never selects Manila');
  console.log('PASS permission, coordinates POST, then local-area GET');
  const failedFeed = harness({ feedFailure: true });
  failedFeed.load('fuel/use-fuel-prices').useFuelPrices(); failedFeed.effects[0](); await settle(failedFeed);
  assert.equal(failedFeed.calls.findLast(call => call.headerArea !== undefined).headerArea.city, 'Cebu City');
  console.log('PASS header uses local prices per fuel and retains the detected city if the saved-price feed fails');
  const fallback = harness({ doeInAi: false }); fallback.load('fuel/use-fuel-prices').useFuelPrices(); fallback.effects[0](); await settle(fallback);
  assert.equal(fallback.states[1].value.prices[0].oilCompany, 'Shell');
  assert.ok(fallback.calls.some(call => call.url === '/fuel-prices/doe?latitude=10.3&longitude=123.8'));
  const failedDoe = harness({ doeInAi: false, doeFailure: true }); failedDoe.load('fuel/use-fuel-prices').useFuelPrices(); failedDoe.effects[0](); await settle(failedDoe);
  assert.equal(failedDoe.states[0].value.area.name, 'Cebu City');
  assert.equal(failedDoe.states[1].value, null);
  console.log('PASS DOE fallback displays saved rows without blocking local estimates');
  for (const options of [{ denied: true }, { gpsFailure: true }, { aiFailure: true }]) {
    const h = harness(options); h.load('fuel/use-fuel-prices').useFuelPrices(); h.effects[0](); await settle(h);
    assert.equal(h.states[0].value, null);
    assert.equal(h.states[7].value !== null, !!options.aiFailure, 'Map coordinates survive price lookup failure, but not permission/GPS failure');
    if (options.aiFailure) assert.ok(h.states[6].value.includes('location was received'));
    if (options.denied) assert.ok(h.states[6].value.includes('access is blocked'));
    if (!options.aiFailure) assert.ok(!h.calls.some(call => call.url === '/ai/fuel-prices'));
    assert.ok(!h.calls.some(call => call.url?.startsWith('/fuel-prices?')));
  }
  console.log('PASS denial, GPS and AI failures skip location GET');
  const coverageOptions = {};
  const coverage = harness(coverageOptions);
  coverage.renderFuelPrices();
  coverage.effects[0](); await settle(coverage);
  assert.equal(coverage.renderFuelPrices().resolvedArea.city, 'Cebu City');
  coverageOptions.outsideCoverage = true;
  const beforeTravel = coverage.calls.length;
  await coverage.renderFuelPrices().useLocation(() => assert.fail('Outside coverage must preserve the browsing selection'));
  const abroad = coverage.renderFuelPrices();
  assert.equal(abroad.outsideCoverage, true);
  assert.equal(abroad.locationPermission, 'granted');
  assert.equal(abroad.userCoordinates, null);
  assert.equal(abroad.resolvedArea, null);
  assert.equal(abroad.localItem, null);
  assert.equal(abroad.doePrices, null);
  assert.equal(abroad.error, null);
  assert.match(abroad.locationNote, /Choose a Philippine city/);
  assert.ok(!coverage.calls.slice(beforeTravel).some(call => call.url?.startsWith('/fuel-prices?')));
  const beforeDisabledPress = coverage.calls.length;
  await abroad.useLocation();
  assert.equal(coverage.calls.length, beforeDisabledPress, 'Disabled location cannot trigger a fresh fix');
  coverageOptions.outsideCoverage = false;
  coverageOptions.aiFailure = true;
  await abroad.refresh();
  assert.equal(coverage.renderFuelPrices().outsideCoverage, true, 'An inconclusive recheck keeps the known coverage state');
  assert.equal(coverage.renderFuelPrices().userCoordinates, null);
  coverageOptions.aiFailure = false;
  await coverage.renderFuelPrices().refresh();
  const backHome = coverage.renderFuelPrices();
  assert.equal(backHome.outsideCoverage, false);
  assert.equal(backHome.resolvedArea.city, 'Cebu City');
  assert.equal(backHome.error, null);
  console.log('PASS overseas location clears local results and disables location until a refresh resolves a Philippine area');
  for (const reason of ['timeout', 'unavailable']) {
    const h = harness({ locationReason: reason });
    h.load('fuel/use-fuel-prices').useFuelPrices(); h.effects[0](); await settle(h);
    assert.ok(h.states[6].value.includes(reason === 'timeout' ? 'timed out' : 'could not determine'));
    assert.equal(h.states[4].value, false);
    assert.ok(!h.calls.some(call => call.url === '/ai/fuel-prices'));
  }
  console.log('PASS location timeout and positioning failure show distinct recovery messages');
  const refreshOptions = {};
  const refreshing = harness(refreshOptions);
  const refreshScreen = refreshing.load('fuel/use-fuel-prices').useFuelPrices();
  refreshing.effects[0](); await settle(refreshing);
  refreshOptions.gpsFailure = true;
  await refreshScreen.refresh();
  assert.equal(refreshing.states[8].value.city, 'Cebu City', 'A temporary GPS failure keeps the last resolved city');
  assert(!refreshing.calls.some(call => call.headerArea === null));
  refreshOptions.denied = true;
  await refreshScreen.refresh();
  assert.equal(refreshing.states[8].value, null, 'Revoked permission clears the detected city');
  assert.equal(refreshing.states[0].value, null, 'Revoked permission clears the local prices');
  const unrequested = harness({ unrequested: true });
  const unrequestedScreen = unrequested.load('fuel/use-fuel-prices').useFuelPrices();
  unrequested.effects[0](); await settle(unrequested);
  assert.deepEqual(unrequested.calls.filter(call => typeof call === 'string'), ['check permission']);
  await unrequestedScreen.useLocation();
  assert.ok(unrequested.calls.includes('permission'));
  assert.ok(unrequested.calls.includes('coordinates'));
  const denied = harness({ denied: true }); const screen = denied.load('fuel/use-fuel-prices').useFuelPrices(); denied.effects[0](); await settle(denied);
  assert(denied.calls.some(call => call.headerArea === null));
  const before = denied.calls.length; screen.refresh(); await settle(denied);
  assert.ok(!denied.calls.slice(before).some(call => call.url === '/fuel-prices/featured'));
  assert.ok(!denied.calls.slice(before).includes('permission'));
  await screen.signOut(); assert.ok(denied.calls.includes('logout'));
  const cancelled = harness(); cancelled.load('fuel/use-fuel-prices').useFuelPrices(); cancelled.effects[0]()();
  await new Promise(resolve => setTimeout(resolve, 5)); assert.ok(!cancelled.calls.includes('permission'));
  console.log('PASS refresh without featured fetch, logout and startup cancellation');
  const api = granted.load('fuel/api');
  assert.equal(api.doeCoverageLabel({ scope: 'province', city: 'Boac', province: 'Marinduque' }),
    'Marinduque province-level DOE range');
  assert.equal(api.doeCoverageLabel({ scope: 'city', city: 'Boac', province: 'Marinduque' }), 'Boac, Marinduque');
  assert.equal(api.doeLocationLabel({ city: '', province: 'Marinduque' }), 'Marinduque (province-level)');
  await api.getDoePriceBrowse({ city: '', province: 'Marinduque', scope: 'province' });
  assert.equal(granted.calls.at(-1).url, '/fuel-prices/doe/browse?city=&province=Marinduque');
  console.log('PASS provincial coverage labels and province browse requests without extra scope parameters');

  const doeRow = (oilCompany, fuelGrade, minPricePerLiter, maxPricePerLiter = minPricePerLiter) =>
    ({ oilCompany, fuelGrade, minPricePerLiter, maxPricePerLiter });
  const cheapest = api.cheapestDoePrices({ prices: [
    doeRow('Fourth', 'RON 91', 65), doeRow('Other fuel', 'DIESEL', 40),
    doeRow('Third', 'RON 91', 63), doeRow('Second', 'RON 91', 61, 64),
    doeRow('First', 'RON 91', 61, 62), doeRow('Invalid', 'RON 91', 0),
  ] }, 'RON 91');
  assert.equal(cheapest.map(row => row.oilCompany).join(','), 'First,Second,Third,Fourth');
  assert.equal(api.cheapestDoePrices({ prices: [] }, 'RON 91').length, 0);
  assert.equal(api.meaningfulUpdates([point('2026-09-28', 60)]).length, 0);
  assert.equal(api.meaningfulUpdates([point('2026-09-28', 60), point('2026-09-27', 60)]).length, 0);
  const changes = api.meaningfulUpdates(Array.from({ length: 8 }, (_, i) => point(`2026-09-${28-i}`, 60+i)));
  assert.equal(changes.length, 5); assert.equal(changes[0].dataAsOf, '2026-09-28');
  assert.equal(api.formatPrice(range(null)), 'Not available');
  assert.equal(api.formatPrice(granted.states[0].value.prices.gasoline91), '₱60.00–₱64.00');
  console.log('PASS unchanged history, baseline requirement, newest-first five-change limit');
  const { estimatedAdjustmentWeek, latestConfirmedAdjustment, estimateCompanyPrices, mapCompanyChange } = granted.load('fuel/weekly-adjustment-estimate');
  const newsChange = (fuel, amount, oilCompany = null, status = 'confirmed') =>
    ({ fuel, minChangePerLiter: amount, maxChangePerLiter: amount, oilCompany, status });
  const confirmed = { publishedAtUtc: '2026-11-23T18:57:18Z', supersededById: null, isExpired: false, article: {
    category: 'adjustment', status: 'confirmed', effectiveDatePhilippines: '2026-11-24', effectiveAtUtc: null,
    adjustments: [newsChange('gasoline', -3), newsChange('diesel', -2.60), newsChange('kerosene', -1.60),
      newsChange('diesel', 1, 'Example-Oil'), newsChange('gasoline', 0, 'Example-Oil')],
    sources: [{ url: 'https://example.com/confirmed' }],
  } };
  const forecast = { ...confirmed, publishedAtUtc: '2026-11-27T10:00:00Z', article: {
    ...confirmed.article, status: 'forecast', effectiveDatePhilippines: '2026-11-25',
  } };
  const previousNotice = [{ weekStart: '2026-11-17', weekEnd: '2026-11-23', adjustments: [
    { oilCompany: 'Flying V', gasolineChangePerLiter: -1.5, dieselChangePerLiter: -3.8, keroseneChangePerLiter: -5.8 },
    { oilCompany: 'Example Oil', gasolineChangePerLiter: -1.5, dieselChangePerLiter: -3.8, keroseneChangePerLiter: null },
  ] }];
  const news = [forecast, confirmed];
  const beforeMidnight = Date.parse('2026-11-29T15:59:59Z');
  const afterMidnight = Date.parse('2026-11-29T16:00:00Z');
  const nov29 = estimatedAdjustmentWeek(previousNotice, news, beforeMidnight);
  assert.equal(nov29.weekStart, '2026-11-24');
  assert.equal(nov29.weekEnd, '2026-11-29');
  assert.deepEqual([...nov29.cards.keys()], ['Flying V', 'Example Oil']);
  assert.deepEqual({ ...nov29.cards.get('Flying V') }, { gasoline: -3, diesel: -2.60, kerosene: -1.60 });
  assert.deepEqual({ ...nov29.cards.get('Example Oil') }, { diesel: 1, gasoline: 0 });
  const adjustment = latestConfirmedAdjustment(news, beforeMidnight);
  const report = { city: 'Imus', scope: 'city', weekEnd: '2026-11-23', prices: [
    doeRow('FLYING V', 'DIESEL', 84.09, 84.10), doeRow('FLYING V', 'RON 91', 64, 67.60),
    doeRow('FLYING V', 'RON 95', 65, 68.60), doeRow('EXAMPLE OIL', 'DIESEL', 86, 86.25),
  ] };
  const estimatedPrices = estimateCompanyPrices(report, adjustment, beforeMidnight);
  assert.deepEqual(Array.from(estimatedPrices.prices, row => [row.minPricePerLiter, row.maxPricePerLiter, row.changePerLiter]),
    [[81.49, 81.50, -2.60], [61, 64.60, -3], [62, 65.60, -3], [87, 87.25, 1]]);
  assert.equal(estimateCompanyPrices({ ...report, weekEnd: '2026-11-30' }, adjustment, beforeMidnight), null);
  assert.equal(estimateCompanyPrices({ ...report, weekEnd: '2026-11-16' }, adjustment, beforeMidnight), null);
  assert.equal(estimateCompanyPrices({ ...report, scope: 'province' }, adjustment, beforeMidnight), null);
  const applied = { fuel: 'gasoline', oilCompany: 'Flying V', effectiveDate: '2026-11-24', changePerLiter: -3 };
  assert.equal(mapCompanyChange([applied, { ...applied, oilCompany: 'FLYING V' }], 'Flying V', 'RON 95'), -3);
  assert.equal(mapCompanyChange([applied], 'Other Oil', 'RON 95'), undefined);
  assert.equal(estimatedAdjustmentWeek(previousNotice, news, afterMidnight).weekEnd, '2026-11-30');
  assert.equal(estimatedAdjustmentWeek([
    { weekStart: '2026-11-24', weekEnd: '2026-11-30', adjustments: [] }, ...previousNotice,
  ], news, afterMidnight), null);
  assert.equal(estimatedAdjustmentWeek(previousNotice, [forecast], afterMidnight), null);
  assert.equal(estimatedAdjustmentWeek(previousNotice, [{ ...confirmed, supersededById: 'newer' }], afterMidnight), null);
  assert.equal(estimatedAdjustmentWeek(previousNotice, [{ ...confirmed, publishedAtUtc: '2026-11-23T02:00:00Z' }],
    Date.parse('2026-11-23T21:59:59Z')), null);
  console.log('PASS confirmed weekly estimates, Philippine midnight rollover and DOE notice replacement');

  const code = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../src/fuel/location.web.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  for (const result of ['allowed', 'denied', 'unavailable', 'timeout']) {
    const exports = {};
    vm.runInNewContext(code, { exports, require: () => granted.load('fuel/location-error'), navigator: { geolocation: { getCurrentPosition: (success, failure, options) => {
      assert.equal(options.timeout, 20000);
      if (result === 'allowed') success({ coords: { latitude: 10, longitude: 123 } });
      else failure({ code: result === 'denied' ? 1 : result === 'timeout' ? 3 : 2, PERMISSION_DENIED: 1, TIMEOUT: 3 });
    } } } });
    if (result === 'unavailable' || result === 'timeout') await assert.rejects(() => exports.requestLocation(), error => error.reason === result);
    else assert.equal((await exports.requestLocation())?.latitude ?? null, result === 'allowed' ? 10 : null);
  }
  for (const reason of ['unsupported', 'insecure']) {
    const exports = {};
    vm.runInNewContext(code, { exports, require: () => granted.load('fuel/location-error'),
      isSecureContext: reason !== 'insecure', navigator: reason === 'unsupported' ? {} : { geolocation: {
        getCurrentPosition: () => { throw new Error('Must not request location on insecure origins'); },
      } },
    });
    await assert.rejects(() => exports.requestLocation(), error => error.reason === reason);
  }
  console.log('PASS browser location grant, denial, positioning failure, timeout and unsupported/insecure environments');
  for (const outcome of ['dismissed', 'blocked', 'granted']) {
    const storage = new Map();
    let state = 'prompt';
    let requests = 0;
    const launch = () => {
      const exports = {};
      vm.runInNewContext(code, { exports, require: () => granted.load('fuel/location-error'),
        localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
        navigator: { permissions: { query: async () => ({ state }) }, geolocation: {
          getCurrentPosition: (success, failure) => {
            requests++;
            if (outcome === 'granted') {
              state = 'granted';
              success({ coords: { latitude: 10, longitude: 123 } });
            } else {
              state = outcome === 'blocked' ? 'denied' : 'prompt';
              failure({ code: 1, PERMISSION_DENIED: 1 });
            }
          },
        } },
      });
      return exports.requestLocation;
    };
    const states = [];
    const position = await launch()('startup', value => states.push(value));
    assert.equal(requests, 1);
    assert.equal(states.at(-1), outcome);
    assert.equal(position?.latitude ?? null, outcome === 'granted' ? 10 : null);
    const reloadStates = [];
    await launch()('startup', value => reloadStates.push(value));
    assert.equal(requests, outcome === 'granted' ? 2 : 1, 'Reload only reads a position with a saved grant');
    assert.equal(reloadStates.at(-1), outcome === 'dismissed' ? 'prompt' : outcome);
  }
  console.log('PASS automatic browser prompt distinguishes dismiss, block and grant and is attempted once across reloads');
  const repeated = {};
  let permission = 'prompt';
  let dismissals = 0;
  vm.runInNewContext(code, { exports: repeated, require: () => granted.load('fuel/location-error'),
    navigator: { permissions: { query: async () => ({ state: permission }) }, geolocation: {
      getCurrentPosition: (_success, failure) => {
        if (++dismissals === 3) permission = 'denied';
        failure({ code: 1, PERMISSION_DENIED: 1 });
      },
    } },
  });
  const results = [];
  for (const mode of ['startup', true, true, false]) {
    await repeated.requestLocation(mode, state => results.push(state));
  }
  assert.deepEqual(results, ['prompt', 'dismissed', 'prompt', 'blocked', 'blocked']);
  assert.equal(dismissals, 3, 'A passive permission check after denial does not request another popup');
  console.log('PASS repeated dismissals stay retryable until the browser reports denial');
})().catch(error => { console.error(error); process.exitCode = 1; });
