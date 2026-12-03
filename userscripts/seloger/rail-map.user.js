// ==UserScript==
// @name         SeLoger — Trains sur la carte
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.1.2
// @description  Show high-speed and interregional train services on SeLoger's map and compare direct journeys between stations.
// @description:fr Affiche les trains à grande vitesse et interrégionaux sur la carte SeLoger et compare les trajets directs entre gares.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/seloger/rail-map.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://www.seloger.com/*
// @resource     railTimetable https://raw.githubusercontent.com/g-ongenae/userscripts/e0e68ca9af1d922ed03438d1763277f0cc3b5abb/userscripts/seloger/rail-data.json
// @run-at       document-idle
// @noframes
// @grant        unsafeWindow
// @grant        GM_getResourceText
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

/* global unsafeWindow, GM_getResourceText, GM_getValue, GM_setValue, cloneInto */

(() => {
  'use strict';

  const SOURCE = 'userscript-seloger-rail';
  const SELECTED = `${SOURCE}-selected`;
  const MODES = {
    ter: { label: 'TER interrégionaux', color: '#007e72', width: 2 },
    intercites: { label: 'Intercités / OUIGO classique', color: '#a45211', width: 2.5 },
    tgv: { label: 'TGV / grande vitesse', color: '#6631bc', width: 3 },
  };
  const enabled = { ter: true, intercites: true, tgv: true, ...GM_getValue('rail-layers', {}) };

  const [feedDate, sampleDay, stations, journeys] = JSON.parse(GM_getResourceText('railTimetable'));
  const stationLabel = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' });
  const point = (index) => stations[index].slice(1);
  const layerId = (mode, type) => `${SOURCE}-${mode}-${type}`;
  function inPage(value) {
    return typeof cloneInto === 'function' ? cloneInto(value, unsafeWindow) : value;
  }

  function findMap(container) {
    const node = container.wrappedJSObject ?? container;
    const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'));
    const fiber = node[key];
    // react-map-gl mounts a context provider under the host div. Its map ref
    // provides the original Mapbox instance, including source and style APIs.
    for (const host of [fiber, fiber?.alternate]) {
      const map = host?.child?.memoizedProps?.value?.map?.getMap?.();
      if (map?.getContainer() === node) return map;
    }
    return null;
  }

  function railFeatures() {
    const features = [];
    const segments = new Set();
    const served = new Set();
    for (const [mode, , calls] of journeys) {
      let previous;
      for (const [station] of calls) {
        const stationKey = `${mode}:${station}`;
        if (!served.has(stationKey)) {
          served.add(stationKey);
          features.push({
            type: 'Feature',
            properties: { mode, station },
            geometry: { type: 'Point', coordinates: point(station) },
          });
        }
        if (previous !== undefined && previous !== station) {
          const key = `${mode}:${Math.min(previous, station)}:${Math.max(previous, station)}`;
          if (!segments.has(key)) {
            segments.add(key);
            features.push({
              type: 'Feature',
              properties: { mode },
              geometry: { type: 'LineString', coordinates: [point(previous), point(station)] },
            });
          }
        }
        previous = station;
      }
    }
    return { type: 'FeatureCollection', features };
  }

  function directJourneys(from, to) {
    const matches = new Map();
    for (const [mode, count, calls] of journeys) {
      let departure;
      for (const [station, arrival, leaves, access] of calls) {
        if (station === to && access & 2 && departure !== undefined && arrival >= departure) {
          const summary = matches.get(mode) ?? { count: 0, fastest: Infinity };
          summary.count += count;
          summary.fastest = Math.min(summary.fastest, arrival - departure);
          matches.set(mode, summary);
          break;
        }
        if (station === from && access & 1) departure = leaves;
      }
    }
    return [...matches].sort((a, b) => a[1].fastest - b[1].fastest);
  }

  function duration(seconds) {
    const mins = Math.round(seconds / 60);
    return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')}`;
  }

  function create(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  const normalize = (text) =>
    text
      .toLocaleLowerCase('fr')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  function stationPicker(label, changed) {
    const field = create('div', '', 'field');
    const text = create('label', label);
    const input = create('input');
    const choices = create('select');
    choices.setAttribute('aria-label', `Gare de ${label.toLowerCase()}`);
    let selection;
    input.type = 'search';
    input.placeholder = 'Nom de la gare';
    text.append(input);
    field.append(text, choices);

    function updateOptions() {
      const query = normalize(input.value);
      choices.replaceChildren(new Option(query ? 'Choisir une gare' : 'Saisir un nom', ''));
      choices.options[0].disabled = true;
      if (query) {
        stationNames
          .filter(({ search }) => search.includes(query))
          .slice(0, 25)
          .forEach(({ name, index }) => choices.add(new Option(name, index)));
        if (selection !== undefined) choices.value = String(selection);
        if (choices.selectedIndex < 0) choices.selectedIndex = 0;
        if (choices.options.length === 2) choices.selectedIndex = 1;
        if (choices.options.length === 1) choices.options[0].text = 'Aucune gare trouvée';
      }
      choices.disabled = choices.options.length === 1;
      selection = choices.value === '' ? undefined : Number(choices.value);
      changed();
    }

    input.addEventListener('input', updateOptions);
    choices.addEventListener('change', () => {
      selection = Number(choices.value);
      changed();
    });
    choices.add(new Option('Saisir un nom', ''));
    choices.disabled = true;
    return {
      field,
      get value() {
        return selection;
      },
    };
  }

  const stationNames = stations
    .map(([name], index) => ({ name, index, search: normalize(name) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  let geojson;

  function makeControls(updateLayers, updateSelection) {
    const host = create('div');
    host.dataset.selogerRail = '';
    const root = host.attachShadow({ mode: 'open' });
    const css = create(
      'style',
      `
      :host { position: absolute; top: 54px; left: 12px; z-index: 3; display: block;
        width: max-content; max-width: calc(100% - 24px); pointer-events: auto; }
      details { color: #20232a; background: #fff; border: 1px solid #d6dae0; border-radius: 12px;
        font: 13px/1.4 system-ui, sans-serif; box-shadow: 0 2px 10px #17223829; }
      summary { cursor: pointer; font-weight: 700; padding: 9px 13px; }
      section { box-sizing: border-box; width: min(318px, 68vw); max-width: 100%;
        padding: 0 13px 12px; max-height: min(59vh, 390px); overflow: auto; }
      fieldset { border: 0; padding: 0; margin: 0; display: grid; gap: 5px; }
      fieldset label { display: flex; align-items: center; gap: 7px; cursor: pointer; }
      input[type=checkbox] { margin: 0; accent-color: #3d3455; }
      .swatch { width: 17px; height: 3px; border-radius: 2px; }
      .fine { margin: 8px 0 0; color: #525960; font-size: 11px; }
      hr { border: 0; border-top: 1px solid #e4e6ea; margin: 10px 0; }
      .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .field label { display: grid; gap: 3px; font-size: 12px; font-weight: 650; }
      input[type=search], select { box-sizing: border-box; width: 100%; color: inherit; background: white;
        font: 12px/1.4 system-ui, sans-serif; padding: 5px; border: 1px solid #b5bdc8; border-radius: 5px; }
      select { margin-top: 4px; }
      select:disabled { display: none; }
      .result { margin-top: 7px; }
      .result:empty { display: none; }
      .trip { padding: 4px 0; }
      a { color: #4a2d84; }
    `,
    );
    const details = create('details');
    const summary = create('summary', 'Trains');
    const panel = create('section');
    const options = create('fieldset');
    options.setAttribute('aria-label', 'Services affichés');
    for (const [mode, { label, color }] of Object.entries(MODES).reverse()) {
      const option = create('label', '');
      const checkbox = create('input');
      checkbox.type = 'checkbox';
      checkbox.checked = enabled[mode];
      const swatch = create('span', '', 'swatch');
      swatch.style.backgroundColor = color;
      checkbox.addEventListener('change', () => {
        enabled[mode] = checkbox.checked;
        GM_setValue('rail-layers', enabled);
        updateLayers();
      });
      option.append(checkbox, swatch, label);
      options.append(option);
    }

    const result = create('div', '', 'result');
    result.setAttribute('aria-live', 'polite');
    function showJourneys() {
      const from = origin.value;
      const to = destination.value;
      updateSelection([from, to].filter((station) => station !== undefined));
      result.replaceChildren();
      if (from === undefined || to === undefined) return;
      if (from === to) {
        result.textContent = 'Choisissez deux gares différentes.';
        return;
      }
      const matches = directJourneys(from, to);
      if (!matches.length) result.textContent = 'Aucun train direct trouvé dans cet échantillon.';
      for (const [mode, { count, fastest }] of matches) {
        const row = create('div', '', 'trip');
        row.append(
          create('strong', duration(fastest)),
          ` · ${count} départ${count > 1 ? 's' : ''} · ${MODES[mode].label}`,
        );
        result.append(row);
      }
    }

    const origin = stationPicker('Départ', showJourneys);
    const destination = stationPicker('Arrivée', showJourneys);
    const fields = create('div', '', 'fields');
    fields.append(origin.field, destination.field);
    const source = create('a', 'Horaires SNCF');
    source.href = 'https://transport.data.gouv.fr/datasets/horaires-sncf';
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    const note = create('p', '', 'fine');
    note.append(
      source,
      ` · ${stationLabel.format(new Date(sampleDay))} (export du ${stationLabel.format(new Date(feedDate))}).`,
    );
    panel.append(
      options,
      create('p', 'Liaisons schématiques entre les gares.', 'fine'),
      create('hr'),
      create('strong', 'Trajets directs'),
      fields,
      result,
      note,
    );
    details.append(summary, panel);
    root.append(css, details);
    details.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !details.open || event.defaultPrevented) return;
      event.stopPropagation();
      details.open = false;
      summary.focus();
    });
    return host;
  }

  function mount(container, map) {
    geojson ??= railFeatures();
    let selected = [];
    let frame = 0;
    let active = true;
    const layers = [];

    function updateSelection(stations) {
      selected = stations;
      if (map.getLayer(SELECTED)) map.setFilter(SELECTED, inPage(selectionFilter()));
    }

    function selectionFilter() {
      return ['in', ['get', 'station'], ['literal', selected]];
    }

    function updateVisibility() {
      for (const [mode, id] of layers) {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', enabled[mode] ? 'visible' : 'none');
      }
    }

    const host = makeControls(updateVisibility, updateSelection);
    container.append(host);
    const modeFilter = (mode, geometry) => ['all', ['==', ['geometry-type'], geometry], ['==', ['get', 'mode'], mode]];
    const definitions = [];
    for (const [mode, { color, width }] of Object.entries(MODES)) {
      for (const [type, suffix, paint] of [
        ['line', 'halo', { 'line-width': width + 1.8, 'line-color': '#fff', 'line-opacity': 0.8 }],
        ['line', 'line', { 'line-width': width, 'line-color': color, 'line-opacity': 0.83 }],
        [
          'circle',
          'stations',
          {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 1.5, 10, 4.5],
            'circle-color': '#fff',
            'circle-stroke-color': color,
            'circle-stroke-width': 1.4,
          },
        ],
      ]) {
        const id = layerId(mode, suffix);
        layers.push([mode, id]);
        definitions.push({
          id,
          type,
          paint,
          source: SOURCE,
          filter: modeFilter(mode, type === 'line' ? 'LineString' : 'Point'),
          layout: type === 'line' ? { 'line-cap': 'round', 'line-join': 'round' } : {},
          mode,
        });
      }
    }

    function syncStyle() {
      frame = 0;
      if (!active || !container.isConnected || !map.isStyleLoaded()) return;
      const missing = definitions.filter(({ id }) => !map.getLayer(id));
      const needsSelection = !map.getLayer(SELECTED);
      if (!missing.length && !needsSelection) return;
      if (!map.getSource(SOURCE)) map.addSource(SOURCE, inPage({ type: 'geojson', data: geojson }));
      // Copy cross-realm values by iteration so Firefox never calls a sandbox
      // callback through the page's Array methods.
      let anchor;
      for (const layer of map.getStyle().layers ?? []) {
        if (layer.type === 'symbol') {
          anchor = layer.id;
          break;
        }
      }
      for (const { mode, ...layer } of missing) {
        layer.layout.visibility = enabled[mode] ? 'visible' : 'none';
        map.addLayer(inPage(layer), anchor);
      }
      if (needsSelection) {
        map.addLayer(
          inPage({
            id: SELECTED,
            type: 'circle',
            source: SOURCE,
            filter: selectionFilter(),
            paint: {
              'circle-radius': 6,
              'circle-color': '#fff',
              'circle-stroke-width': 3,
              'circle-stroke-color': '#212037',
            },
          }),
          anchor,
        );
      }
    }

    function scheduleStyle() {
      if (active && !frame) frame = requestAnimationFrame(syncStyle);
    }

    const listener = typeof exportFunction === 'function' ? exportFunction(scheduleStyle, unsafeWindow) : scheduleStyle;
    map.on('styledata', listener);
    map.on('idle', listener);
    scheduleStyle();

    return {
      container,
      host,
      dispose() {
        active = false;
        host.remove();
        cancelAnimationFrame(frame);
        map.off('styledata', listener);
        map.off('idle', listener);
        // Mapbox removes its style when the app destroys the map.
        if (!map.style) return;
        for (const id of [...layers.map(([, id]) => id), SELECTED]) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (map.getSource(SOURCE)) map.removeSource(SOURCE);
      },
    };
  }

  let current;
  let scanFrame = 0;
  function scan() {
    scanFrame = 0;
    const container =
      location.pathname.replace(/\/$/, '') === '/classified-map'
        ? document.querySelector('#serp-map-container-id #map.mapboxgl-map')
        : null;
    if (current?.container === container && current.host.isConnected) return;
    current?.dispose();
    current = null;
    if (!container) return;
    const map = findMap(container);
    if (map) current = mount(container, map);
  }

  function scheduleScan() {
    if (!scanFrame) scanFrame = requestAnimationFrame(scan);
  }

  new MutationObserver(scheduleScan).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('popstate', scheduleScan);
  scheduleScan();
})();
