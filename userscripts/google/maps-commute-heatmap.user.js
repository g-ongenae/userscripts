// ==UserScript==
// @name         Google Maps — Commute Heat Map
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.0.0
// @description  Find areas from which you can walk, cycle or drive to your saved Google Maps destinations in up to an hour.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/google/maps-commute-heatmap.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://www.google.com/maps
// @match        https://www.google.com/maps/*
// @match        https://www.google.fr/maps
// @match        https://www.google.fr/maps/*
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_getResourceText
// @grant        GM_xmlhttpRequest
// @connect      api.heigit.org
// @require      https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js#sha256=20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=
// @require      https://cdn.jsdelivr.net/npm/polygon-clipping@0.15.7/dist/polygon-clipping.umd.min.js#sha256=f4YZ6EqGzo3UAMm1BDDpyM+PJgJ7Ge60efEJ9cGp1og=
// @resource     leafletCSS https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css#sha256=p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=
// ==/UserScript==

/* global GM_getValue, GM_setValue, GM_getResourceText, GM_xmlhttpRequest, L, polygonClipping */

(() => {
  'use strict';

  const MODES = {
    walking: ['Walk', 'foot-walking'],
    bicycling: ['Cycle', 'cycling-regular'],
    driving: ['Drive', 'driving-car'],
  };
  const BANDS = [
    [10, '#126a42'],
    [20, '#4fa658'],
    [30, '#a6ca55'],
    [40, '#f4c64f'],
    [50, '#f28b3c'],
    [60, '#cb4b43'],
  ];
  const LIMIT = 5;
  const NUMBER = '-?\\d+(?:\\.\\d+)?';
  const PAIR = new RegExp(`^\\s*(${NUMBER})\\s*,\\s*(${NUMBER})\\s*$`);
  const PLACE_POINT = new RegExp(`!3d(${NUMBER})!4d(${NUMBER})(?=!|/|$)`, 'g');
  const CAMERA = new RegExp(`/@(${NUMBER}),(${NUMBER}),(\\d+(?:\\.\\d+)?)([zma])`);
  const places = GM_getValue('destinations', []);
  const savedMode = GM_getValue('travel-mode', 'walking');
  let generated;
  let busy = false;
  let map;
  let markers;
  let heat;

  function parsePair(value) {
    const match = value?.match(PAIR);
    if (!match) return null;
    const [, lat, lon] = match.map(Number);
    return Math.abs(lat) <= 85.05112878 && Math.abs(lon) <= 180 ? [lat, lon] : null;
  }

  function decode(value) {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }

  function googleSelection(url) {
    const path = url.pathname;
    const pin = path.match(/^\/maps\/place\/([^/]+)/)?.[1];
    const search = path.match(/^\/maps\/search\/([^/]+)/)?.[1];
    if (pin) {
      // The camera @lat,lon can be shifted to accommodate the place sidebar.
      const data = decode(path.split('/data=')[1] ?? '');
      const points = [...data.matchAll(PLACE_POINT)];
      const point = points.find(({ index }) => data.slice(index - 4, index) === '!8m2') ?? points[0];
      const name = decode(pin.replace(/\+/g, ' '));
      const pinCoords = parsePair(name);
      const coords = pinCoords ?? (point && parsePair(`${point[1]},${point[2]}`));
      if (coords) return { coords, name: pinCoords ? '' : name };
    }
    const query = search
      ? decode(search.replace(/\+/g, ' '))
      : (url.searchParams.get('query') ?? url.searchParams.get('q'));
    const coords = parsePair(query);
    return coords ? { coords, name: '' } : null;
  }

  function googleCamera(url) {
    const match = url.pathname.match(CAMERA);
    const coords = match ? parsePair(`${match[1]},${match[2]}`) : parsePair(url.searchParams.get('center'));
    if (!coords) return null;
    const zoom = match?.[4] === 'z' ? Number(match[3]) : Number(url.searchParams.get('zoom'));
    return { coords, zoom: zoom ? Math.min(zoom, 17) : 13 };
  }

  function requestContours(destinations, mode, key) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: `https://api.heigit.org/openrouteservice/v2/isochrones/${MODES[mode][1]}`,
        headers: { Authorization: key, 'Content-Type': 'application/json' },
        data: JSON.stringify({
          locations: destinations.map(({ coords: [lat, lon] }) => [lon, lat]),
          location_type: 'destination',
          range_type: 'time',
          range: [BANDS.at(-1)[0] * 60],
          interval: BANDS[0][0] * 60,
        }),
        anonymous: true,
        timeout: 45000,
        onload({ status, responseText }) {
          if (status === 401 || status === 403) {
            reject(new Error('HeiGIT rejected the API key. Check your key and its permissions.'));
          } else if (status === 429) {
            reject(new Error('The routing quota was reached. Try again later.'));
          } else if (status === 400 || status === 404) {
            reject(new Error('Routing is unavailable for one of these destinations. Try a nearby road or path.'));
          } else if (status !== 200) {
            reject(new Error(`The routing service returned HTTP ${status}. Try again later.`));
          } else {
            try {
              resolve(JSON.parse(responseText));
            } catch {
              reject(new Error('The routing service returned unreadable data.'));
            }
          }
        },
        onerror: () => reject(new Error('Could not connect to the routing service.')),
        ontimeout: () => reject(new Error('The routing request timed out. Try again.')),
      });
    });
  }

  function computeBands(response, destinations) {
    const contours = destinations.map(() => new Map());
    for (const feature of response.features ?? []) {
      const { group_index: index, value: seconds } = feature.properties ?? {};
      const { type, coordinates } = feature.geometry ?? {};
      if (type === 'Polygon') contours[index]?.set(seconds / 60, [coordinates]);
      if (type === 'MultiPolygon') contours[index]?.set(seconds / 60, coordinates);
    }
    for (const [index, group] of contours.entries()) {
      if (BANDS.some(([minutes]) => !group.get(minutes)?.length)) {
        throw new Error(`Incomplete routing contours for ${destinations[index].name}. Try a nearby road or path.`);
      }
    }
    const shared = BANDS.map(([minutes, color]) => {
      const areas = contours.map((group) => group.get(minutes));
      const coordinates = areas.length === 1 ? areas[0] : polygonClipping.intersection(...areas);
      return { color, geometry: { type: 'MultiPolygon', coordinates } };
    });
    return { contours, shared };
  }

  function containsPoint([lon, lat], polygons) {
    function inRing(ring) {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [x, y] = ring[i];
        const [previousX, previousY] = ring[j];
        if (y > lat !== previousY > lat && lon < x + ((previousX - x) * (lat - y)) / (previousY - y)) {
          inside = !inside;
        }
      }
      return inside;
    }
    return polygons.some(([outer, ...holes]) => inRing(outer) && !holes.some(inRing));
  }

  function create(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function link(text, url) {
    const anchor = create('a', text);
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }

  function directions(origin, destination) {
    const url = new URL('/maps/dir/', location.origin);
    url.search = new URLSearchParams({
      api: '1',
      origin: origin.join(','),
      destination: destination.join(','),
      travelmode: mode.value,
    });
    return url.href;
  }

  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const styles = new CSSStyleSheet();
  styles.replaceSync(`
    :host { all: initial; font: 14px/1.45 system-ui, sans-serif; color: #172a24; }
    button, input, select { font: inherit; color: inherit; }
    button, input, select { border: 1px solid #bbc9c1; border-radius: 6px; background: #fff; }
    button, select { cursor: pointer; padding: .48rem .7rem; }
    input { box-sizing: border-box; min-width: 0; width: 100%; padding: .45rem .6rem; }
    button:hover:not(:disabled) { background: #e9f2ed; }
    button:disabled { opacity: .55; cursor: default; }
    button:focus-visible, input:focus-visible, select:focus-visible, a:focus-visible { outline: 2px solid #156c4e; outline-offset: 2px; }
    a { color: #125d45; }
    .launch { position: fixed; z-index: 10000; right: 1rem; top: 4.75rem; border-radius: 2rem; box-shadow: 0 2px 8px #172a2430; }
    .primary { background: #175f47; color: #fff; border-color: #175f47; font-weight: 650; }
    .primary:hover:not(:disabled) { background: #104933; }
    dialog { box-sizing: border-box; padding: 0; border: 0; border-radius: 14px; width: min(1200px, 96vw);
      height: min(810px, 94dvh); max-width: none; max-height: none; color: inherit; background: #fff;
      box-shadow: 0 12px 48px #12271b59; }
    dialog::backdrop { background: #14261d70; }
    .layout { display: grid; grid-template: auto minmax(0, 1fr) / minmax(275px, 315px) minmax(0, 1fr); height: 100%; }
    header { display: flex; align-items: center; justify-content: space-between; grid-column: 1 / -1;
      padding: .7rem 1rem; border-bottom: 1px solid #dce5df; }
    h2 { font-size: 1.15rem; margin: 0; }
    aside { overflow: auto; padding: 1rem; border-right: 1px solid #dce5df; background: #fbfdfb; }
    .controls { display: grid; gap: .65rem; }
    .controls > *, .controls p, .controls ul { margin: 0; }
    .row { display: flex; gap: .4rem; align-items: center; }
    .row input { flex: 1; }
    .wide { width: 100%; }
    .places { padding: 0; list-style: none; }
    .places li { display: flex; gap: .5rem; align-items: center; justify-content: space-between;
      padding: .35rem 0; border-bottom: 1px solid #dce5df; overflow-wrap: anywhere; }
    .places button { flex: none; padding: .18rem .5rem; }
    summary { cursor: pointer; }
    .key-input { margin-top: .35rem; }
    .muted { color: #475e53; font-size: .85rem; }
    .map-panel, .map { position: relative; width: 100%; height: 100%; }
    .map { background: #e6ede7; }
    .legend { position: absolute; z-index: 500; pointer-events: none; left: .6rem; bottom: 1.55rem;
      max-width: calc(100% - 1.2rem); box-sizing: border-box; background: #fffc; padding: .45rem .65rem;
      border-radius: 6px; color: #172a24; font-size: .82rem; }
    .scale { display: flex; flex-wrap: wrap; gap: .2rem .55rem; }
    .scale span { white-space: nowrap; }
    .swatch { display: inline-block; width: .72rem; height: .72rem; margin-right: .2rem; border-radius: 2px; }
    .commute-dot { background: #143e54; color: #fff; border: 2px solid #fff; border-radius: 50%;
      box-sizing: border-box; font: bold 12px/20px system-ui; text-align: center; }
    .spot { margin: .35rem 0 0; padding-inline-start: 1.2rem; }
    @media (max-width: 650px) {
      .layout { grid-template: auto minmax(0, 2fr) minmax(0, 3fr) / minmax(0, 1fr); }
      aside { border-right: none; border-bottom: 1px solid #dce5df; }
    }
  `);
  const leafletStyles = new CSSStyleSheet();
  leafletStyles.replaceSync(GM_getResourceText('leafletCSS'));
  root.adoptedStyleSheets = [leafletStyles, styles];

  const launch = create('button', 'Commute heat map', 'launch');
  const dialog = create('dialog');
  const layout = create('div', '', 'layout');
  const header = create('header');
  const title = create('h2', 'Commute heat map');
  title.id = 'commute-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const close = create('button', 'Back to Google Maps');
  close.autofocus = true;
  header.append(title, close);
  const sidebar = create('aside');
  const controls = create('div', '', 'controls');
  const addSelected = create('button', 'Add selected place');
  const addCenter = create('button', 'Add Google Maps center');
  const locationHelp = create('p', '', 'muted');
  const manual = create('form', '', 'row');
  const coordinates = create('input');
  coordinates.placeholder = 'Latitude, longitude';
  coordinates.setAttribute('aria-label', 'Destination latitude, longitude');
  const addManual = create('button', 'Add');
  manual.append(coordinates, addManual);
  const list = create('ol', '', 'places');
  list.setAttribute('aria-label', 'Destinations');
  const travel = create('label', 'Travel mode ', 'row');
  const mode = create('select');
  for (const [id, [label]] of Object.entries(MODES)) mode.add(new Option(label, id));
  mode.value = Object.hasOwn(MODES, savedMode) ? savedMode : 'walking';
  travel.append(mode);
  const settings = create('details');
  const key = create('input', '', 'key-input');
  key.type = 'password';
  key.autocomplete = 'off';
  key.setAttribute('aria-label', 'HeiGIT API key');
  key.placeholder = 'Paste your HeiGIT API key';
  key.value = GM_getValue('routing-key', '');
  settings.append(
    create('summary', 'Routing API key'),
    link('Get a free HeiGIT key', 'https://account.heigit.org/'),
    key,
  );
  const generate = create('button', 'Generate heat map', 'primary wide');
  const status = create('p');
  status.setAttribute('role', 'status');
  controls.append(addSelected, locationHelp, addCenter, manual, list, travel, settings, generate, status);
  sidebar.append(controls);

  const mapPanel = create('div', '', 'map-panel');
  const mapElement = create('div', '', 'map');
  const legend = create('div', '', 'legend');
  const scale = create('div', '', 'scale');
  for (const [index, [minutes, color]] of BANDS.entries()) {
    const entry = create('span', index === 0 ? '≤10' : `${BANDS[index - 1][0]}–${minutes}`);
    const swatch = create('i', '', 'swatch');
    swatch.style.backgroundColor = color;
    entry.prepend(swatch);
    scale.append(entry);
  }
  legend.append(create('strong', 'Minutes to reach every destination'), scale, 'No color: outside the 60-min overlap');
  legend.hidden = true;
  mapPanel.append(mapElement, legend);
  layout.append(header, sidebar, mapPanel);
  dialog.append(layout);
  root.append(launch, dialog);
  document.body.append(host);

  function updateControls() {
    const selection = googleSelection(new URL(location.href));
    const camera = googleCamera(new URL(location.href));
    addSelected.disabled = busy || !selection || places.length >= LIMIT;
    addSelected.textContent = selection?.name ? `Add ${selection.name}` : 'Add selected pin or place';
    addCenter.hidden = Boolean(selection) || !camera;
    addCenter.disabled = busy || places.length >= LIMIT;
    locationHelp.textContent = selection
      ? selection.coords.join(', ')
      : 'Select a pin or place in Google Maps, or enter coordinates.';
    addManual.disabled = busy || places.length >= LIMIT;
    coordinates.disabled = addManual.disabled;
    mode.disabled = busy;
    key.disabled = busy;
    generate.disabled = busy || !places.length || Boolean(generated);
    generate.textContent = busy ? 'Calculating…' : generated ? 'Heat map ready' : 'Generate heat map';
    list.replaceChildren();
    for (const [index, place] of places.entries()) {
      const item = create('li', `${index + 1}. ${place.name}`);
      const remove = create('button', '×');
      remove.setAttribute('aria-label', `Remove ${place.name}`);
      remove.disabled = busy;
      remove.addEventListener('click', () => {
        places.splice(index, 1);
        savePlaces();
      });
      item.append(remove);
      list.append(item);
    }
  }

  function placeBounds() {
    return L.latLngBounds(places.map(({ coords }) => coords));
  }

  function refreshMarkers() {
    markers.clearLayers();
    for (const [index, place] of places.entries()) {
      L.marker(place.coords, {
        icon: L.divIcon({ className: 'commute-dot', html: String(index + 1), iconSize: [24, 24] }),
        title: place.name,
        alt: place.name,
      }).addTo(markers);
    }
  }

  function clearHeat() {
    generated = undefined;
    map.closePopup();
    heat.clearLayers();
    legend.hidden = true;
    status.textContent = places.length ? '' : 'Add up to five destinations to begin.';
  }

  function savePlaces() {
    GM_setValue('destinations', places);
    clearHeat();
    updateControls();
    refreshMarkers();
    if (places.length) map.fitBounds(placeBounds(), { padding: [28, 28], maxZoom: 15, animate: false });
  }

  function addPlace(coords, name = '') {
    if (!coords || busy || places.length >= LIMIT) return;
    const rounded = coords.map((value) => Number(value.toFixed(6)));
    if (places.some((place) => place.coords[0] === rounded[0] && place.coords[1] === rounded[1])) {
      status.textContent = 'That destination is already saved.';
      return;
    }
    places.push({ coords: rounded, name: name || rounded.join(', ') });
    savePlaces();
  }

  function inspectSpot({ latlng }) {
    if (!generated) return;
    const { lat, lng } = map.wrapLatLng(latlng);
    const popup = create('div', 'Estimated travel from here');
    const trips = create('ul', '', 'spot');
    for (const [index, place] of places.entries()) {
      const band = BANDS.find(([minutes]) => containsPoint([lng, lat], generated.contours[index].get(minutes)));
      const item = create('li');
      item.append(
        link(place.name, directions([lat, lng], place.coords)),
        band ? ` · ≤${band[0]} min` : ' · outside 60 min',
      );
      trips.append(item);
    }
    popup.append(trips);
    L.popup().setLatLng(latlng).setContent(popup).openOn(map);
  }

  launch.addEventListener('click', () => {
    dialog.showModal();
    updateControls();
    settings.open = !key.value.trim();
    if (map) {
      map.invalidateSize();
      if (generated?.pendingBounds) {
        map.fitBounds(generated.pendingBounds, { padding: [28, 28], maxZoom: 15, animate: false });
        generated.pendingBounds = undefined;
      }
      return;
    }
    map = L.map(mapElement, { zoomAnimation: false });
    map.createPane('commute-heat').style.cssText = 'z-index: 350; opacity: .7; pointer-events: none';
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      referrerPolicy: 'strict-origin-when-cross-origin',
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | Routing: <a href="https://openrouteservice.org/">openrouteservice.org</a> by HeiGIT',
    }).addTo(map);
    markers = L.layerGroup().addTo(map);
    heat = L.layerGroup().addTo(map);
    map.on('click', inspectSpot);
    const selection = googleSelection(new URL(location.href));
    const camera = googleCamera(new URL(location.href));
    if (places.length) map.fitBounds(placeBounds(), { padding: [28, 28], maxZoom: 15 });
    else if (selection) map.setView(selection.coords, 13);
    else if (camera) map.setView(camera.coords, camera.zoom);
    else map.setView([20, 0], 2);
    refreshMarkers();
    clearHeat();
  });

  close.addEventListener('click', () => dialog.close());
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !dialog.open) return;
      event.preventDefault();
      event.stopPropagation();
      dialog.close();
    },
    true,
  );
  addSelected.addEventListener('click', () => {
    const selection = googleSelection(new URL(location.href));
    if (selection) addPlace(selection.coords, selection.name);
  });
  addCenter.addEventListener('click', () =>
    addPlace(googleCamera(new URL(location.href))?.coords, 'Google Maps center'),
  );
  manual.addEventListener('submit', (event) => {
    event.preventDefault();
    const point = parsePair(coordinates.value);
    if (!point) {
      status.textContent = 'Enter decimal latitude and longitude separated by a comma.';
      coordinates.focus();
      return;
    }
    addPlace(point);
    coordinates.value = '';
  });
  mode.addEventListener('change', () => {
    GM_setValue('travel-mode', mode.value);
    clearHeat();
    updateControls();
  });
  key.addEventListener('change', () => GM_setValue('routing-key', key.value.trim()));

  generate.addEventListener('click', async () => {
    if (busy || !places.length || generated) return;
    const token = key.value.trim();
    if (!token) {
      settings.open = true;
      status.textContent = 'Enter your HeiGIT API key to calculate travel times.';
      key.focus();
      return;
    }
    GM_setValue('routing-key', token);
    busy = true;
    updateControls();
    status.textContent = 'Calculating travel times…';
    try {
      const response = await requestContours(places, mode.value, token);
      const result = computeBands(response, places);
      const bounds = placeBounds();
      for (const { geometry, color } of result.shared.toReversed()) {
        if (!geometry.coordinates.length) continue;
        const layer = L.geoJSON(geometry, {
          pane: 'commute-heat',
          interactive: false,
          style: { fillColor: color, fillOpacity: 1, stroke: false },
        }).addTo(heat);
        bounds.extend(layer.getBounds());
      }
      generated = result;
      legend.hidden = !heat.getLayers().length;
      status.textContent = legend.hidden
        ? 'No shared area within 60 minutes. Click the map to check each commute.'
        : 'Click the map for each commute and Google Maps directions.';
      if (dialog.open) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15, animate: false });
      else generated.pendingBounds = bounds;
    } catch (error) {
      clearHeat();
      status.textContent = error.message;
    } finally {
      busy = false;
      updateControls();
    }
  });
})();
