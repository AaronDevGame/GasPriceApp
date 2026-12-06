# Changelog

## [Unreleased]

### Added

- Modern Roadside Station illustrations and a saved light/dark appearance toggle on desktop and mobile web.

### Changed

- Use an ivory fuel basemap with blue roads in light mode and a navy basemap in dark mode. On web, the map follows the saved appearance setting or the browser preference.

## [1.8.0] - 2026-12-06

### Added
- Submit station prices manually or from a photo in the station details. Approved observations appear with their source and time.
- Show Gasoline 91, Gasoline 95, and Diesel price ranges and the report type in Fuel area after tapping a map card.
- Show animated loading placeholders on News and Weekly Changes.
- Show the current zoom level in the upper-right corner of the fuel map.
- Find up to three nearby companies with the lowest Gasoline 91 prices after allowing location access. See ranked routes to each company's closest priced branch within a 3 km drive.
- Compare fuel prices by a 5, 10, or 20 km drive from your location or the map center, with city and brand price ranges and estimated drive times.
- Add verified fuel company logos to map pins, station cards, and station details, including Gasso and confirmed Fuel Express branches.

### Changed
- Extend the fuel map to both edges of the screen and place the geographic level selector beside the map heading on desktop.
- Keep the Fuel area card and map navigation pinned during scrolling. Add space above both headings and let them scroll naturally to avoid a jump when the controls reach the top.
- Keep the Fuel area card at a consistent height when prices are unavailable, strengthen the Fuel area and Fuel map headings, and reduce the map navigation height.
- Compact the Fuel area card with a muted report label beside the area name and one color-coded row for fuel prices.
- Make province and city map dots larger and easier to see, and keep them near their map labels when price cards overlap.
- Use small, muted labels for Fuel area and Fuel map, and stack fuel names above prices in the summary and on map cards.
- Move **Find cheapest nearby** into the fuel map, below the location controls.
- Show animated orange dots inside selected areas on the web fuel map at the Provinces and Cities levels.
- Show Fuel News in its own strip below the featured price adjustments, with orange reserved for the news label.
- Show province-only cards with full names such as Quezon Province. Tap a province to browse its cities and municipalities, including geographically associated independent cities such as Lucena.
- Open Island groups and Regions from the navigation pills with the same map framing as the cards and with all areas available to browse.
- Center the Provinces and Cities navigation pills on your province or city when location is available. Both use the City of Manila when location is unavailable.
- Open the Provinces pill at a wider zoom, including a region-scale view on compact maps.
- Keep overlapping region cards visible, with the cards behind shown at 50% opacity.
- Tap a price card to open the next fuel map level. Highlight the area before zooming and show its name in the Fuel area. Keep the first zoom small from Nationwide to Island groups.
- Tap an area directly on the map to highlight it at the current zoom.
- Use a single-row Fuel Prices header on mobile web. Show the city and province in the location picker and move estimated price ranges below the map when available.
- Fit the city when tapping its price card or **My city**. Show its map price card only when zoomed out to compare cities within the Cities level.
- Tap a station pin to zoom in and open details. Tap a pin for two or three stations to zoom in and show individual pins. Tap a map card to open details at the current zoom.
- Keep street-level station pins separate when their visible shapes fit.
- Add peso signs to station detail prices and match fuel labels to their nozzle colors.
- Float city and province search in a centered mobile panel so opening it keeps the fuel prices page in place.
- Show traffic automatically at street zoom in **My location**. Traffic returns when you zoom back in and turns off when you choose another area.
- Show how many stations are included in a grouped card’s **View prices** action.
- Show compact starting-price previews with green Gas labels and yellow Diesel labels.
- Hide city shading and boundary outlines in **My location** mode and tighten the overlap in three-pin station groups.
- Show stations across city and municipal boundaries in Cities view.
- Show circular company logos on individual and grouped fuel map pins.

### Fixed
- Disable My location when the device resolves outside the Philippines and keep Philippine city browsing available.
- Keep the selected map outline visible after a card zooms in, from Nationwide through Cities.
- Restore the Fuel area card above the map on mobile web, including before a map selection.
- Keep the current fuel map view and selected area when returning to the app or browser tab.
- Frame province and independent city cards for the map size so users can pick a city before seeing station groups.
- Keep web map cards from opening when you start a drag on a card and release the pointer.
- Show city and municipality price cards when the map switches to Cities. Show station price cards at street zoom.
- Keep province cards visible until the map reaches city scale, and zoom in far enough when opening Cities from a province.
- Show city and municipality names when opening the Fuel Map from the **Cities** pill, including from the nationwide view.
- Restore the Philippines price card when zooming back out after opening Island groups from the map.
- Keep web station pins, logos, and price cards at their intended size if the map stylesheet fails to load.
- Explain when a station price photo is attached but OCR cannot match any prices to a fuel grade.
- Restore **My location** at street level when reopening the website with location access.
- Draw a full fan for three-station map groups, using generic pins for slots without a distinct company logo.
- Show a red Gasoline 95 nozzle and white amounts in station details, and remove the repeated station name from the price source line.
- Join two-station pins into a balanced fan and bring the lower available Gas price forward.
- Keep neighboring station cards from changing sides or covering pins as they pan across the map edge.
- Keep partially visible station pins and fuel cards on the map until their last pixels leave the viewport.
- Keep station pins and fuel cards anchored as they reach the map edge while panning.

### Removed
- Remove the **Center on Metro Manila** shortcut from the fuel map heading.
- Stop restoring the last selected fuel area after a browser reload.
- Remove the background strip behind the sticky Fuel area card so the map shows around it.
- Remove the tagline from the mobile web Fuel Prices screen.
- Remove the manual traffic toggle from the map.
- Remove the search button from map navigation. Use the location pin in the header to search for a city or province.

## [1.7.0] - 2026-12-03

### Added
- Show company logos beside station names on map cards and in station details.
- Add “AI-powered fuel price intelligence” and a static sparkle below the GasUp wordmark.
- Sort Weekly Changes by gasoline, diesel, or kerosene adjustment, or by company name.
- Show company logos on Weekly Changes cards across the current estimate and historical DOE notices.

### Changed
- Fan out up to three distinct company logos on grouped fuel map pins and show the total station count.
- Replace the location button with search while the picker is open. Browse all map cities and municipalities, with the current location first, or search by city or province.
- Show the location picker only on Fuel Prices and remember the selected city when switching tabs.
- Place the Beta badge beside the GasUp wordmark and give it a richer gradient and a soft, periodic shine.
- Fit fuel price cards to their content at every map level. Stack green Gasoline above yellow Diesel, align prices on the right, and show report details in smaller text. List Gasoline 91, Gasoline 95, and Diesel in that order on station cards.
- Hide Weekly Changes cards when all three fuel adjustments are missing.
- Match News and Weekly Changes to the homepage’s web typography, panels, and navigation colors.
- Place rounded station price cards near stationary map pins and remove card tails.
- Use a charcoal fuel map with orange highlights for selected areas, station price cards, and station details. Prioritize priced and selected stations when cards compete for space.

### Fixed
- Match the pinned fuel area shadow to the header.
- Keep mobile web content in place during pull-to-refresh and show the pull arrow, release arrow, and spinner in a floating badge.
- Size station cards to fit their names and price ranges without overflowing.
- Keep the news ticker label width consistent as headlines rotate.
- Match the Metro Manila button to the map navigation and disable it while another city is selected.

## [1.6.0] - 2026-12-02

### Removed
- Remove the three price cards above the fuel map so more of the map is visible sooner.

### Added
- Show the active area and estimated Gas 91 and Diesel prices in the mobile and desktop website headers.
- Show the active fuel area beside the logo on the mobile website and remember manually selected areas between visits.
- Show rollbacks from the immediately preceding week in fuel advice details for companies without a rollback in the latest week for that fuel.
- Add a gradient Beta badge to the GasUp header logo.
- Add Waze and Apple Maps navigation links to station details. Apple Maps is available on iOS.
- Add an optional Traffic toggle that shows current congestion on nearby roads where Google Maps has coverage.
- Show increases, decreases and unchanged prices in the DOE company price table when the previous week has matching data.
- Ask first-time website visitors for location through the browser.

### Fixed
- Center the fuel LCD numerals and give them thicker strokes and larger sizing where space permits.
- Switch from **Allow location** to a muted **Location blocked** control with recovery instructions when the browser denies access.
- Highlight **My city** in the default Manila view and let it recenter without requesting location access.
- Keep fuel prices clear of the scrollbar in the map’s station details popup.
- Extend the desktop website’s scrollbar to the full viewport height and match its colors to the browser theme.
- Wait for the startup location check before showing the Manila fallback, and keep the detected city visible during refresh.
- Center the icons and labels inside the My city and My location map buttons.

### Changed
- Expand the mobile map controls and highlight **Center on Metro Manila** with an orange button next to the Fuel map heading.
- Use a single-line Fuel News headline and smaller fuel advice cards and text on mobile.
- Temporarily hide circular edge indicators to reduce text on the fuel map.
- Center the fuel type and rotating company rollbacks on the fuel advice cards. Show local prices in the details and map.
- Match the website’s Company prices card to the light homepage theme and always show the lowest prices first.
- Keep fuel news and the fuel area in one panel, with the fuel area and dashboard prices staying pinned as the news scrolls away.
- Animate the fuel area's top corners when it pins to the top of the screen.
- Round the fuel news panel's bottom corners as it scrolls off the screen.
- Keep all three fuel prices in one mobile row and fit the cream displays closely around the digits.
- Remove the fuel map’s outer panel so its navigation pills float against the page background.
- Use a translucent pill for website navigation and a solid orange fill for the selected tab.
- Give the mobile website a bottom capsule with stacked icons and labels in the desktop navigation colors.
- Move the mobile website’s copyright line below the navigation capsule and reduce its height.
- Show two decimal places and faint inactive segments on the dashboard LCD, with whole-digit slots sized to each price.
- Show Diesel, Gasoline 91, and Gasoline 95 in separate cards below the dashboard, with inline red LCD digits on cream displays.
- Group the fuel map’s geographic levels and on-map controls into translucent pills. On the website, highlight the selected geographic level with a solid orange fill.
- Group the orange news ticker with the fuel area and LCD price card on a charcoal panel.
- Stack the Gasoline 91 and Diesel advice cards beside the homepage headline on desktop web.
- Use the header’s light background throughout the Fuel Prices homepage and remove the separate city details panel.
- Add a light web homepage headline with a transparent news ticker, larger fuel cards on desktop, and a background behind the desktop navigation links.
- Stack the news and city cards beside the fuel price display on desktop web, with headlines on a recessed LCD and city details on a warm off-white plate.
- Show the city and fuel price details on one line in the price header across screen sizes.
- Fit the city price display flush into a dispenser cabinet with a matching location plate. Put the city search icon at the far right of the geographic levels pill. Opening search replaces the heading and geographic controls with the search field.
- Stack city fuel prices under one worn white glass display with a left-hand fuel label rail and square octane decals.
- Give the fuel LCDs neutral-white backlights with uneven fading and wear.
- Show city fuel prices in beveled seven-segment numerals with faint inactive segments. Prices count up after city selection.
- Group the GasUp wordmark, fuel price cards, and desktop navigation in a single rounded, translucent light panel.
- Refresh the Fuel Prices summary, company comparison, map controls, and station details with a shared design and layouts for mobile and desktop.
- Point unselected station cards at their map pins, bounce the selected pin while details are open, and use a more compact details panel with fuel icons and navigation buttons.
- Animate the change amount on the gasoline and diesel summary cards with a 15-second pause between repeats.
- Slide price decreases in from above and increases in from below as they fade in.
- Alternate the adjustment with the original price below each company estimate.
- Show the range of DOE price changes when both ends move by different amounts. Fade and slide between the change and the previous reported price, marked by a clock.
- Use the map pin for location access and settings help, with **Allow location**, **Location blocked**, and **My location** labels.
- Size the My city and My location map buttons to their labels.
- Keep city search on the fuel price card and show a **Show on map** shortcut after scrolling past the map.
- Replace the City view crosshair with a My city folded-map button. It returns to the detected city or a manually selected city when GPS is unavailable, and dims after panning away.

## [1.5.0] - 2026-11-29

### Added
- Tap a company price row with a matching station to zoom to the nearest station in the selected city and open its price details.
- Draw a driving route from the device location to a fuel station, with distance in meters and estimated drive time. Open in Google Maps provides a separate navigation option.
- Show city company fuel prices on nearby station pins in My location, with tap-to-view prices and directions for clustered stations.
- Mark the device’s reported position with a blue dot and a pulsing ring. My location zooms in on the dot, and City view returns to the whole detected city.
- Show a temporary Weekly Changes tab with confirmed fuel adjustments while the matching DOE notice is pending.
- Show clickable dots for overlapping city and province fuel price cards on desktop web when there is room at the location.
- Show mapped Philippine fuel stations with station directions and zoom-dependent clusters.

### Changed
- Show station cards in a highlighted city for pins representing one to three stations, regardless of zoom or how many pins are visible.
- Align the icons and labels in the City view and My location buttons.
- Match the My location pin to City view’s blue and gray states, and keep it disabled until the map has a usable location.
- Move nearby station cards with the map during a drag and show station names with a non-interactive Prices unavailable label when company prices are missing.
- Restore the City view crosshair with permission and selection states, and use a map pin for My location.
- Use the previous DOE company roster in estimated weekly changes and apply confirmed cuts to the previous city price ranges while the updated DOE prices are pending.
- Show the same company fuel estimates used to calculate the map’s city ranges, with DOE-reported prices when those estimates are unavailable.
- Pin a compact local fuel price bar while scrolling, with the area, price source, and all three fuel ranges visible while browsing the map.
- Always show the DOE company prices section and update it whenever a city is selected, including cities with no recent DOE prices.
- Simplify the fuel map controls, show the geographic level hint below the map while it loads, and collapse the station attribution below the map after five seconds.
- Fade and shrink circular map markers as their fuel price cards move farther offscreen, keeping their tap area full-size.
- Sweep a shimmer across loading fuel cards and edge circles, center the area name, and size loading city cards to the label.
- Request map location access on tap, show a slash when permission is blocked, and highlight the crosshair while the detected city’s map position is visible.
- Show fuel stations only inside the selected city in Cities view. Cluster counts include stations within that city. Give city price cards priority over overlapping station markers.
- Make circular map markers smaller and show only the area name when prices are unavailable.

### Fixed
- Center the FORECAST label in a narrower mobile ticker badge and scroll long headlines left to reveal the full title.
- Use smaller search and location controls in the sticky fuel price bar on narrow phones.
- Shrink text on narrow header fuel cards and keep price ranges on one line.
- Keep the Gasoline 91 and Diesel header cards side by side on narrow screens.
- Keep DOE company price ranges on one line and show the peso sign in each reported price.
- Keep all five geographic map buttons on one row with 48-unit touch targets on mobile.
- Remove the repeated “Forecast:” prefix from headlines beside the FORECAST label in the news ticker.
- Fit each fuel price range on one line in the mobile price summary.
- Use the desktop fuel map layout in mobile browsers, with geographically anchored cards, collision dots, and circular edge markers.
- Align iOS and Android fuel map card sizing and basemap styling with the web.
- Use the same map-edge spacing for desktop city circles on all four sides.
- Let edge circles finish fading and shrinking according to the fuel card's distance offscreen, even after the area's geographic bounds leave the map.
- Fit province and city fuel price cards to their content so cards with the same text have the same size across both views.
- Keep desktop city dots anchored as offscreen city circles pass nearby.
- Mute the map crosshair when another area is selected, even if the detected city is still visible.
- Keep compact mobile city pins at their mapped positions when they overlap another pin or fuel card.
- Keep the selected and priced city cards visible first on mobile, fit their content inside the map, and show tappable pins where cards overlap.
- Keep overlapping city cards hidden during desktop map pans until the full card fits on screen without a collision.
- Allow desktop Cities edge circles to overlap each other and stack behind full fuel cards. Only map controls reserve space along the edge.
- Keep circles on the edge their city card crossed while dragging, even as station pins pass through their preferred spot.
- Size desktop Cities cards to the widest content row, including fuel icons and report messages.
- Keep neighboring fuel price cards anchored while panning, including cards with no recent report.
- Show the circular map indicator once the entire fuel price card leaves the visible map and hide it beyond a 96-pixel gap.
- Anchor the City of Cavite fuel card on the urban peninsula.
- Let full fuel price cards slide past the map edges on desktop web and in broader geographic views.
- Restore the detected city's map highlight when returning to your location after selecting another city.
- Keep fuel station pins steady while moving the map.
- Keep station cluster counts and positions fixed as clusters reach the edge of the map.

## [1.4.0] - 2026-11-28

### Added
- Show shimmering skeletons in map price cards while waiting for fuel prices on web and mobile.
- Show a smaller, muted publication date after each headline in the single-line fuel news ticker, and label the date on News cards and article pages.

### Changed
- Use smaller circular fuel price markers at map edges, with a tail pointing toward each area's location. Fit more of the area name and show whole-peso gasoline and diesel prices side by side.
- Omit “City” and “City of” from city names in circular fuel price markers.
- Smoothly center the map on the selected area when a fuel card is tapped.
- Show only the lowest available price per fuel on unselected map cards, using the gasoline and diesel nozzle icons and a compact gray design with white text.
- Highlight the selected map card with a teal fill and a solid mint border, and show nozzle icons beside its fuel price ranges.

### Fixed
- Keep the full fuel price card at the map edge while more than 20% of its area is visible.
- Bring fuel map arrows closer to the edges and use the same spacing at the bottom as on the other sides.
- Update web fuel map cards during drags while keeping visible cards anchored where space allows. Keep cards inside the map margins as the camera redraws and restore their preferred positions as soon as they fit. Keep regular cards separated and stable as cards touching the map margin pass behind them.

## [1.3.0] - 2026-11-27

### Added
- Show a GasUp copyright footer on Fuel Prices, Weekly Changes, and news pages.

### Changed
- Load fuel prices while the user pans or zooms the map on web and mobile.
- Reuse cached map prices in the selected city’s local summary, including Gasoline 95 when available.
- Move the DOE report details beside the company-price sort control, wrap them below it on narrow screens, and remove the report link and note from the table footer.
- Simplify the local DOE price card with a single footer for the report dates and per-liter unit, and remove the extra note and report link.
- Show the DOE company list below the fuel map and remove the Map and Company list buttons.
- Remove the details below the fuel map and temporarily hide the custom Map credits toggle.
- Give the desktop navigation header a neutral dark gray background to distinguish it from the blue news label and charcoal page body.
- Combine area selection and local prices in one card, with inline city search and a location icon that supports retrying after permission is denied.
- Show the desktop GasUp brand lockup on mobile and add space between the fuel adjustment cards and news ticker.
- Rotate up to three recent headlines in a full-width strip directly below the Fuel Prices navigation header, with one story per topic and one price adjustment at a time. Align the FUEL NEWS, CONFIRMED, or FORECAST label beneath GasUp on desktop and extend its background to the left edge of the ticker. Place the headline beside the label, omit a repeated “Confirmed:” prefix on confirmed stories, and provide previous and next arrows.
- Rename the app to GasUp in mobile and desktop headers, the installed app name, and the location permission prompt.

### Fixed
- Keep the fuel map steady while loading or showing that there are no recent city reports by reserving a shared status row below it.
- Keep Manila’s default price report hidden on reload while the app locates the device and when a device location is available.
- Remove the desktop scroll gutter so the news strip reaches the right edge and tab content aligns with the header.
- Keep the news ticker label width consistent as stories rotate.
- Keep desktop pages in place during background refreshes by hiding the top refresh indicator.
- Fix a blank homepage on web when the fuel-news headline initializes its animation.
- Show one fuel-price summary per selected area, with DOE-reported ranges when available and an estimate when no DOE report is available.
- Make map price cards clickable so selecting one centers and highlights the area named on the card.

## [1.2.0] - 2026-11-26

### Changed
- Lead with the refueling recommendation in the advice popup and show the local price range below the adjustment timing.
- Show gasoline RON 91 and diesel price ranges beside the adjustments in the header, with City of Manila as the fallback. Mark estimates and DOE report dates, show the underlying report date in advice, and open the company list with the matching fuel selected.
- Show compact gray map cards with an italic “No recent report” when neither fuel has prices. Show the fuel name alongside a single available price range.
- Use a translucent gradient on unselected map price cards so map details remain visible, and a solid deep green fill on the selected card.
- Start the fuel map at city and municipality level in Metro Manila with the City of Manila highlighted. Restore that view and highlight when users center on Metro Manila, and move to the detected area when a location fix succeeds.
- Summarize weekly adjustments by amount and reporting company count in the refueling popup. Count missing amounts separately and show a green decrease range when all current confirmed reports are decreases.
- In the refueling popup, show the amber forecast before confirmed green advice and replace the company selector with a read-only list of the latest Weekly Changes, with logos and per-liter adjustments for the selected fuel.
- Show a green current-decrease panel alongside amber nationwide forecasts when the backend supplies agreeing, unexpired confirmed reports. Identify reporting companies, effective dates and sources, and suppress reassurance for increases, conflicts or future changes.
- Use “Good time to refuel” for effective confirmed rollbacks and show the current per-liter decrease in green in the advice popup. Keep the next forecast separate in amber; forecast-only updates do not receive the confirmed-decrease message.

### Fixed
- Align the adjustment date, amount, and refueling status in the header across screen sizes.
- Use the detected location in both header fuel cards, with local estimates when city map prices are missing and an unavailable message when neither source has a range.
- Keep loaded fuel-price cards visible and anchored to the map while dragging. Update which cards are shown when the map settles.
- Show forecast adjustment ranges and estimated effective dates in the Gasoline and Diesel header notices instead of leaving the amount and date empty. Use amber for unconfirmed forecasts with clearer labels such as “Price drop not yet confirmed” in the notices and advice panel.

## [1.1.2] - 2026-11-23

### Changed
- Bump the Expo client version to `1.1.2` in the app configuration, package manifest, and lockfile. This release changes version metadata only.

## [1.1.1] - 2026-11-21

### Changed
- Bump the Expo client version to `1.1.1`.
- Schedule map-price refreshes at relevant cached expiries instead of checking every 15 seconds. Pause inactive/background maps, fetch current-view prices on return, coalesce overlapping refreshes, and back off failures while preserving city caches and the initial Nationwide/location flow. Honor six-hour server cache deadlines and earlier validity boundaries, including unavailable prices.
- Refresh fuel advice every six hours while active, immediately on native foreground or browser-tab return, and at expiry/effective-time boundaries. Fetch fresh advice on browser reload; pause automatic requests on inactive screens or hidden/backgrounded apps, share requests by fuel/company, and back off failed refreshes before returning to the six-hour interval.

## [1.1.0] - 2026-11-20

### Added
- Show DOE reported, Estimated and Outdated labels on map prices, disclose estimates in broader-area ranges, and show the original report, applied adjustments and sources when a city is selected. Label local area estimates and DOE company lists explicitly.
- Add touch pull-to-refresh on web for Overview, News, Weekly Changes and the Fuel Prices company list, with pull/release feedback and in-place data updates. Preserve map, nested scrolling and native refresh gestures.
- Add clickable gasoline and diesel adjustment summaries in the desktop header and above mobile Overview news, with red increase / green decrease arrows, separate refuel or wait badges, confirmation and Philippine effective times, and detailed advice with sources.
- Select an island group, region, province, or independent city by tapping its boundary or price card on the Fuel Prices map. The selected area shows a gold outline and its fuel price ranges.
- Add a Philippines-only Fuel Prices map with Google Maps adapters for Android, iOS and web, a City of Manila default, constrained camera and overview zoom, selectable city polygons and collision-aware RON 91 gasoline/diesel range labels. Batch visible-city prices after 750 ms, reuse session boundary/price caches across panning and selection, handle expiry and stale requests, preserve attribution and retain the company list behind a Map/List switch. Configure platform-restricted keys through ignored environment files.
- Add a theme-aware “Should I gas up?” Overview card backed by `/fuel-advice`, with fuel/company selection, green/amber/gray recommendations, API explanations, confirmed 40-liter impact examples, Philippine effective times and source links. Refresh at validity boundaries, on foreground, and with dashboard refresh; keep forecast and default-time labels explicit.
- Show province-level DOE ranges in local company comparisons and the Fuel Prices selector, with explicit coverage labels instead of presenting provincial prices as city-specific.

### Changed
- Bump the Expo client version to `1.1.0`.
- Center the detected city outline evenly when location lookup resolves, using GPS as the fallback. Remove the nationwide eastward camera offset from native city/area centering.
- Add Nationwide, Island groups, Regions, Provinces and Cities map navigation buttons. Keep the active level synchronized with manual zoom; tapping a level changes zoom around the current view, while Nationwide restores the Philippines overview.
- Add a left-side map location button that activates after a successful location fix and returns to the detected area. Center the map as soon as coordinates arrive, including when local price lookup fails.
- Restore the latest news headline and news retry message to the top of Fuel Prices, above the page title and area selector.
- Merge Overview and Fuel Prices into the Fuel Prices home tab, leaving News and Weekly Changes as the other tabs. Share city/province selection across DOE summaries, map and company comparisons, preserve view selections, label local estimates separately, collapse recent updates, keep the news headline above prices, and redirect existing `/fuel-prices` links to home.
- Enable web pull-to-refresh outside the Fuel Prices map canvas. Reuse the map refresh and top spinner while preserving camera, selection and gestures inside the interactive map.
- Keep the shared web refresh spinner visible for at least 900 ms so fast foreground refreshes finish opening before the content returns. Data updates stay immediate; longer refreshes hide the spinner when complete.
- Allow web pull-to-refresh to begin on buttons, links and tappable cards; cancel their activation after a drag while preserving taps, inputs, text selection and nested control gestures.
- Refresh Overview, the Fuel Prices company list and map, and Weekly Changes on foreground return using the shared top indicator. Retain current selections, suppress duplicate inline refresh spinners and avoid a second Overview news request.
- Use the shared top refresh indicator when News reloads after returning to the browser or app, keeping automatic refresh without showing a second spinner inside News.
- Show only the pull-to-refresh icon on web while retaining screen-reader status messages, and hide the extra News loading spinner during pull-to-refresh. Keep initial-load and pagination indicators.
- Animate mobile web pull-to-refresh with increasing rubber-band resistance, content displacement, a held spinner during refresh and a spring-like return. Respect reduced-motion preferences.
- Remove the featured “Fuel prices across the Philippines” section from Overview and stop fetching featured prices on launch and refresh.
- Restore the compact desktop header height and show each adjustment date to the left of its refueling badge; keep effective-time and default-time details in the expanded advice.
- Hide city reporting counts in City view map labels and selected-city details, and shorten labels to fit the remaining content.
- Replace overlapping city cards with a zoom-based hierarchy: nationwide, island groups, regions, provinces / independent cities, then cities / municipalities. Start with the Philippines overview, aggregate unexpired city report ranges with coverage counts, highlight selected areas, and suppress colliding cards.
- Move detailed refueling advice from Overview into a dismissible panel opened by the shared Gasoline and Diesel header notices, with the clicked fuel selected. Remove the dashboard introduction and keep mobile access above the tabs.

### Fixed
- Draw web map price cards above boundary fills and highlighted outlines while preserving mouse/touch gesture pass-through.
- Let mouse, touch and zoom gestures pass through map price cards on web and native maps. Keep cards display-only until their click interaction is introduced; map boundaries remain selectable.
- Make web pull-to-refresh accept ordinary text and SVG touch targets, capture gestures before child handlers and claim slow downward pulls before browser scrolling takes over. Keep buttons, links, inputs and nested scroll areas interactive.
- Restore flat green gasoline and yellow diesel nozzle icons and the “Effective” date prefix in the shared desktop and mobile header notices after switching away from the older summary component.
- Resolve committed merge markers in the tab layout, Overview and advice card so the web export builds; retain shared header notices without duplicating Overview advice.
- Share fuel advice across the header, dashboard and detail views; deduplicate and pace requests to respect the API cooldown, reuse valid results across tab changes and responsive remounts, and retain unexpired advice when background refreshes fail.
- Place price boxes within the visible part of a city after panning, size boxes to their contents and prioritize reported ranges over unavailable placeholders. Show the no-prices message only after all visible cities report unavailable.
- Hydrate map controllers from an already cached geographic index on focus, authentication changes and Map/List remounts. Publish the loaded index explicitly so successful cached reads cannot leave the screen stuck before MapRenderer mounts.

## [1.0.5] - 2026-11-06

### Added
- Add the Cloudflare web deployment in `CloudflareWeb/`, serving the Expo static export and a same-origin browser API gateway from the `pagas` Worker. Keep its frontend hosting and browser gateway release notes in this changelog.

### Changed
- Bump the Expo client version to `1.0.5`.
- Redesign the frontend with charcoal surfaces, responsive desktop navigation, and labeled mobile tab icons.
- Replace the Overview ticker with a static news headline, publication date, and article link above local prices.
- Bring location and city selection forward, simplify fuel price cards, and separate company comparisons from area estimates.
- Hide development token logs from the dashboard and improve responsive layouts for featured prices and weekly adjustments.
- Halve ticker repeat spacing, remove headline semicolons, color Confirmed blue, and bold only headline dates.
- Space repeated ticker headlines apart with a responsive gap for easier reading.
- Improve ticker readability with a larger headline, slower scrolling, and ↑/↓ symbols for price directions; keep the summary in the full article.
- Replace the Overview news card above Your area with a compact, looping headline and summary ticker that opens the full article. Start the text immediately at the left edge without extra labels or arrows, repeat seamlessly, and resume from the paused position.

### Fixed
- Allow database-backed news reads time to complete while the hosted server starts up.
- Retry failed older-news requests at their original page while keeping loaded articles.

## [1.0.4] - 2026-10-09

### Added
- Show sourced fuel news in the News tab, full articles with adjustment amounts and Philippine effective dates, and the latest relevant update below the Overview header. News loads independently of guest authentication and location lookup.
- Add native opt-in confirmed fuel alerts, optional forecasts, and notification links to articles for configured Expo builds.

### Changed
- Bump the Expo client version to `1.0.4`.
- Rename the default Gas Price tab to Overview and place four tabs in the order Overview, Fuel Prices, News, Weekly Changes.
- Show a city-searchable DOE company price comparison in the new Fuel Prices tab; reserve the News tab for a future feature.
- Show the total number of available DOE company prices for the selected fuel grade beside the top-five list.
- Show five lowest reported DOE company prices beneath the Your area board, with an expandable, vertically scrollable list of up to ten per fuel grade; check the DOE feed when location research came from another source.
- Show recent DOE prices for featured cities under Luzon, Visayas, and Mindanao on first load; keep those sections visible when location access is denied or a local lookup fails.
- Show only the local price result above the featured sections after location permission is granted, and remove the temporary manual area form from the home screen.
- Start the local HTTPS proxy and open its address when running `npm run web`.
- Show the researched `/ai/fuel-prices` gasoline and diesel ranges in the local price board immediately after a location lookup.
- Show DOE company and fuel-grade price ranges after a location-based lookup when DOE data is available.
- Show available fuel adjustment weeks as selectable date tabs, opening the latest week by default and loading up to 52 grouped weeks.
- Animate week selection into view and the corresponding adjustment cards, with a visible horizontal scrollbar for week tabs on web.
- Let desktop users drag the week tabs horizontally and reveal their scrollbar only while hovered, focused, or dragged.

## [1.0.3] - 2026-10-02

### Added
- Add Gas Price and Weekly Changes tabs, with Gas Price opening by default and weekly company fuel adjustments showing increases and decreases.

### Changed
- Bump the Expo client version to `1.0.3`.
- Show station marks beside correctly styled names on Weekly Changes cards, with effective dates aligned on the right.
- Remove the Weekly Changes refresh button on web; use browser reload there and pull to refresh on mobile.
- Show the Your area fuel prices in one compact horizontal row while retaining each fuel's color, estimate date, and per-liter label.

## [1.0.2] - 2026-09-29

### Fixed
- Distinguish browser location denial, unavailable positioning, and timeouts; show when coordinates were received but the local fuel-price lookup failed.
- Explain when Expo Web is opened on the app-only port instead of the HTTPS API proxy.
- Distinguish timeouts, invalid API responses, and server/proxy failures instead of reporting all of them as connection failures.
- Allow up to one minute for the first session-status request while the hosted backend starts.

### Changed
- Bump the Expo client version to `1.0.2`.
- Redesign only the Your area card as a station-inspired price board, with large prices, black Diesel, green Gasoline 91, red Gasoline 95, and clear estimate dates; keep other areas and recent updates in their existing layout.
- Hide the Logout button while retaining its code behind a toggle for future testing.
- Replace the Refresh prices button with native pull-to-refresh on iOS and Android; use browser reload on web and show platform-specific recovery guidance.
- Keep all three fuel prices in one horizontal row on mobile and narrow web cards, with compact price typography sized to the available card width.
- Start silently with guest authentication and immediately show saved fuel prices, without player-name input or a login screen.
- Replace the game overview and starter navigation with area prices for Diesel, Gasoline 91, and Gasoline 95 in pesos per liter, with locations and as-of dates.
- Keep logout for testing and use Refresh prices to reconnect silently or refresh the current area.

### Added
- Renew expired native sessions quietly on return to the foreground, and check browser sessions when the page becomes visible; keep prices and controls available while API actions wait for renewal.
- Add a temporary timestamped token log below the header showing expiry, renewal, validity, and retry failures without exposing credentials.
- Request foreground location access on web, iOS, and Android after the first feed loads, then refresh local estimates and prioritize the resolved area.
- Allow manual city/province selection when location is unavailable or declined.
- Show up to five actual price changes in Recent updates, with an empty state for unchanged prices.

### Removed
- Player-data requests and all guest setup, name entry, and player overview UI.

## [1.0.1] - 2026-09-28

### Added
- Add a Caddy-based local HTTPS proxy for testing Expo Web against the deployed Render backend with same-origin browser authentication.

### Fixed
- Translate the localhost browser origin at the development proxy so Render accepts CSRF-protected browser mutations.
- Bump the Expo client version to `1.0.1`.

## [1.0.0] - 2026-09-26

### Added
- Initial Expo Router client release for web, iOS, and Android.
- Guest setup, session restoration, authenticated player overview, loading and retry states.
- Native SecureStore persistence for the public app-instance identifier, guest credential, and short-lived access token.
- Browser authentication through secure HttpOnly cookies and CSRF-protected requests, with no authentication secrets exposed to JavaScript.
- Sign out while retaining the guest credential for explicit “Continue as guest” re-login.
- Explicit confirmation before replacing an unavailable guest identity, plus safe errors for invalid credentials, expired sessions, and network failures.
- Expo-compatible lint configuration and authentication regression checks.
