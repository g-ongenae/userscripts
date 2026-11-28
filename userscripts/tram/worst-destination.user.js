// ==UserScript==
// @name         À portée de tram — Comparer les destinations
// @namespace    https://github.com/g-ongenae/userscripts
// @author       g-ongenae
// @version      1.1.0
// @description  Color any city map on À portée de tram by the longest transit time to your chosen destinations.
// @description:fr Colore chaque point de la carte selon le plus long trajet vers vos destinations, dans toutes les villes du site.
// @license      MIT
// @homepageURL  https://github.com/g-ongenae/userscripts/blob/main/userscripts/tram/worst-destination.user.js
// @supportURL   https://github.com/g-ongenae/userscripts/issues
// @match        https://tram.camilleroux.com/*
// @run-at       document-idle
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const cityConfig = document.getElementById('city-config');
  const mapCard = document.getElementById('mapStage')?.closest('.map-card');
  if (!cityConfig || !mapCard) return;

  const city = JSON.parse(cityConfig.textContent);
  const palette = [
    [47, 150, 18],
    [126, 200, 80],
    [226, 228, 120],
    [244, 182, 112],
    [226, 120, 120],
  ];
  const timeLimit = 180;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(text, action) {
    const node = element('button', text, 'button');
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function toggle(text, checked, action) {
    const label = element('label', '', 'pill-toggle');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.addEventListener('change', action);
    label.append(input, text);
    return label;
  }

  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // The site models walking as a straight line or a detour via a bridge (up to 3 km).
  // Index the river segments so only those near the walking segment need testing.
  function walkingModel(rivers, bridges) {
    const buckets = new Map();
    const bucketSize = 500;

    function visitBuckets(a, b, visit) {
      for (
        let x = Math.floor(Math.min(a[0], b[0]) / bucketSize);
        x <= Math.floor(Math.max(a[0], b[0]) / bucketSize);
        x++
      ) {
        for (
          let y = Math.floor(Math.min(a[1], b[1]) / bucketSize);
          y <= Math.floor(Math.max(a[1], b[1]) / bucketSize);
          y++
        ) {
          if (visit(`${x},${y}`)) return true;
        }
      }
      return false;
    }

    for (const line of rivers) {
      for (let i = 1; i < line.length; i++) {
        const segment = [line[i - 1], line[i]];
        visitBuckets(...segment, (key) => {
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(segment);
        });
      }
    }

    const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const crosses = (a, b) =>
      visitBuckets(a, b, (key) =>
        buckets.get(key)?.some(([c, d]) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0),
      );

    return (a, b, limit) => {
      const straight = gap(a, b);
      if (straight >= limit) return Infinity;
      if (!crosses(a, b)) return straight;
      let best = Infinity;
      for (const [left, right, length] of bridges) {
        for (const [near, far] of [
          [left, right],
          [right, left],
        ]) {
          const distance = gap(a, near) + length + gap(far, b);
          if (distance <= 3000 && distance < Math.min(best, limit) && !crosses(a, near) && !crosses(far, b)) {
            best = distance;
          }
        }
      }
      return best;
    };
  }

  class MinHeap {
    entries = [];

    push(entry) {
      const entries = this.entries;
      let i = entries.length;
      entries.push(entry);
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (entries[parent][0] <= entry[0]) break;
        entries[i] = entries[parent];
        i = parent;
      }
      entries[i] = entry;
    }

    pop() {
      const entries = this.entries;
      const first = entries[0];
      const last = entries.pop();
      if (!entries.length) return first;
      let i = 0;
      while (2 * i + 1 < entries.length) {
        let child = 2 * i + 1;
        if (child + 1 < entries.length && entries[child + 1][0] < entries[child][0]) child++;
        if (entries[child][0] >= last[0]) break;
        entries[i] = entries[child];
        i = child;
      }
      entries[i] = last;
      return first;
    }
  }

  function routeModel(data) {
    const { adjacency, routeStates, stations, stationStates, routeInfo, cells, meta } = data;
    const reverse = adjacency.map(() => []);
    adjacency.forEach((edges, from) => {
      for (const [to, minutes] of edges) reverse[to].push([from, minutes]);
    });
    const rail = routeStates.map(({ routeId }) => routeInfo[routeId]?.rail);
    const walk = walkingModel(data.rivers ?? [], data.bridges ?? []);
    const speed = meta.walkMetersPerMinute;

    return (destination, bus) => {
      const distances = new Float64Array(routeStates.length).fill(Infinity);
      const heap = new MinHeap();
      const allowed = (state) => bus || rail[state];

      // Start at every possible alighting state. An arriving rider pays exit
      // access and the final walk. The order and weights of transfers stay intact.
      for (let station = 0; station < stations.length; station++) {
        if (!bus && !stations[station].rail) continue;
        const lastWalk = walk(stations[station].point, destination, timeLimit * speed) / speed;
        if (!Number.isFinite(lastWalk)) continue;
        for (const state of stationStates[station]) {
          if (!allowed(state)) continue;
          const time = lastWalk + routeStates[state].access;
          distances[state] = time;
          heap.push([time, state]);
        }
      }

      while (heap.entries.length) {
        const [time, state] = heap.pop();
        if (time !== distances[state]) continue;
        for (const [previous, weight] of reverse[state]) {
          const nextTime = time + weight;
          if (!allowed(previous) || nextTime >= distances[previous]) continue;
          distances[previous] = nextTime;
          heap.push([nextTime, previous]);
        }
      }

      // At the boarding end, include access to the platform and the first wait.
      const stationTimes = new Float64Array(stations.length).fill(Infinity);
      routeStates.forEach(({ stationIndex, access, wait }, state) => {
        stationTimes[stationIndex] = Math.min(stationTimes[stationIndex], distances[state] + access + wait);
      });

      return Float32Array.from(cells, (cell) => {
        let best = timeLimit;
        for (const [station, meters] of cell.access) {
          best = Math.min(best, stationTimes[station] + meters / speed);
        }
        return Math.min(best, walk(cell.point, destination, best * speed) / speed);
      });
    };
  }

  function polygonPath(polygons) {
    const path = new Path2D();
    for (const polygon of polygons) {
      for (const [first, ...rest] of polygon) {
        path.moveTo(...first);
        for (const point of rest) path.lineTo(...point);
        path.closePath();
      }
    }
    return path;
  }

  function comparisonMap(data, canvas) {
    const { cells, meta, boroughs, routes } = data;
    const { gridCols: cols, gridRows: rows, bounds, viewBounds } = meta;
    const [west, south, east, north] = bounds;
    const cellWidth = (east - west) / cols;
    const cellHeight = (north - south) / rows;
    const heat = element('canvas');
    heat.width = cols;
    heat.height = rows;
    const heatCtx = heat.getContext('2d');
    const ctx = canvas.getContext('2d');
    const land = polygonPath(boroughs.flatMap(({ polygons }) => polygons));
    const water = data.water.map((polygon) => polygonPath([polygon]));
    const boundaries = polygonPath([...boroughs, ...(data.arrondissements ?? [])].map(({ outline }) => outline));
    const railStops = data.stations.filter(({ rail }) => rail);
    const routePaths = new Map();
    for (const { color, points } of routes) {
      if (!routePaths.has(color)) routePaths.set(color, new Path2D());
      const path = routePaths.get(color);
      path.moveTo(...points[0]);
      for (const point of points.slice(1)) path.lineTo(...point);
    }
    const indices = cells.map(({ row, col }) => row * cols + col);

    const view = { x: (viewBounds[0] + viewBounds[2]) / 2, y: (viewBounds[1] + viewBounds[3]) / 2, zoom: 1 };
    const initialView = { ...view };
    let destinations = [];
    let hasHeat = false;
    let contours = [];
    let ratio = 1;
    let scale = 1;

    function draw() {
      const width = Math.round(canvas.clientWidth * devicePixelRatio);
      const height = Math.round(canvas.clientHeight * devicePixelRatio);
      if (!width || !height) return;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ratio = devicePixelRatio;
      scale =
        view.zoom *
        Math.min(
          (width - 32 * ratio) / (viewBounds[2] - viewBounds[0]),
          (height - 32 * ratio) / (viewBounds[3] - viewBounds[1]),
        );
      ctx.fillStyle = '#f1efe9';
      ctx.fillRect(0, 0, width, height);
      ctx.setTransform(scale, 0, 0, -scale, width / 2 - view.x * scale, height / 2 + view.y * scale);
      ctx.fillStyle = '#e4e2dc';
      ctx.fill(land, 'evenodd');

      ctx.save();
      ctx.clip(land, 'evenodd');
      if (hasHeat) ctx.drawImage(heat, west, south, east - west, north - south);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = ratio / scale;
      ctx.stroke(boundaries);
      for (const [color, path] of routePaths) {
        ctx.strokeStyle = color;
        ctx.lineWidth = (1.6 * ratio) / scale;
        ctx.stroke(path);
      }
      for (const { path } of contours) {
        ctx.strokeStyle = 'white';
        ctx.lineWidth = (3.5 * ratio) / scale;
        ctx.stroke(path);
        ctx.strokeStyle = '#222';
        ctx.lineWidth = (1.4 * ratio) / scale;
        ctx.stroke(path);
      }
      ctx.restore();

      ctx.fillStyle = '#bcd7e8';
      for (const path of water) ctx.fill(path, 'evenodd');

      const transform = ctx.getTransform();
      ctx.resetTransform();
      if (scale / ratio > 0.13) {
        ctx.font = `${11 * ratio}px sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3 * ratio;
        ctx.strokeStyle = 'white';
        ctx.fillStyle = '#333';
        for (const { name, point } of railStops) {
          const { x, y } = transform.transformPoint({ x: point[0], y: point[1] });
          if (x < 0 || x > width || y < 0 || y > height) continue;
          ctx.strokeText(name, x + 4 * ratio, y);
          ctx.fillText(name, x + 4 * ratio, y);
        }
      }
      for (const { label, at } of contours) {
        if (!at) continue;
        const { x, y } = transform.transformPoint({ x: at[0], y: at[1] });
        ctx.font = `bold ${12 * ratio}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 4 * ratio;
        ctx.strokeStyle = 'white';
        ctx.strokeText(label, x, y);
        ctx.fillStyle = '#222';
        ctx.fillText(label, x, y);
      }
      destinations.forEach(({ point }, index) => {
        const { x, y } = transform.transformPoint({ x: point[0], y: point[1] });
        ctx.beginPath();
        ctx.arc(x, y, 10 * ratio, 0, 2 * Math.PI);
        ctx.fillStyle = '#222';
        ctx.fill();
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2 * ratio;
        ctx.stroke();
        ctx.font = `bold ${11 * ratio}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'white';
        ctx.fillText(String(index + 1), x, y);
      });
    }

    function contour(grid, threshold) {
      const path = new Path2D();
      let at;
      for (let row = 0; row < rows - 1; row++) {
        for (let col = 0; col < cols - 1; col++) {
          const index = row * cols + col;
          const values = [grid[index], grid[index + 1], grid[index + cols + 1], grid[index + cols]];
          if (!values.every(Number.isFinite)) continue;
          const x = west + (col + 0.5) * cellWidth;
          const y = south + (row + 0.5) * cellHeight;
          const corners = [
            [x, y],
            [x + cellWidth, y],
            [x + cellWidth, y + cellHeight],
            [x, y + cellHeight],
          ];
          const crossings = [];
          for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4;
            if (values[i] <= threshold === values[j] <= threshold) continue;
            const t = (threshold - values[i]) / (values[j] - values[i]);
            crossings.push(corners[i].map((value, axis) => value + t * (corners[j][axis] - value)));
          }
          for (let i = 0; i < crossings.length; i += 2) {
            path.moveTo(...crossings[i]);
            path.lineTo(...crossings[i + 1]);
          }
          if (crossings.length) at = crossings[0];
        }
      }
      return { path, at, label: `${threshold} min` };
    }

    function update(places, times, max, thresholds) {
      destinations = places;
      hasHeat = Boolean(times);
      contours = [];
      if (times) {
        const grid = new Float32Array(cols * rows).fill(NaN);
        const image = heatCtx.createImageData(cols, rows);
        indices.forEach((index, i) => {
          grid[index] = times[i];
          const scaled = Math.min(4, (times[i] / max) * 4);
          const stop = Math.min(3, Math.floor(scaled));
          const fraction = scaled - stop;
          const alpha = 199 * Math.max(0, 1 - Math.max(0, times[i] / max - 1) / 0.15);
          const rgb = palette[stop].map((channel, c) => channel + (palette[stop + 1][c] - channel) * fraction);
          image.data.set([...rgb, alpha], index * 4);
        });
        heatCtx.putImageData(image, 0, 0);
        contours = thresholds.map((threshold) => contour(grid, threshold));
      }
      draw();
    }

    const worldAt = (x, y) => [
      view.x + (x * ratio - canvas.width / 2) / scale,
      view.y - (y * ratio - canvas.height / 2) / scale,
    ];

    function zoom(factor, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
      const before = worldAt(x, y);
      const next = Math.max(0.5, Math.min(14, view.zoom * factor));
      const adjustment = 1 - view.zoom / next;
      view.x += (before[0] - view.x) * adjustment;
      view.y += (before[1] - view.y) * adjustment;
      view.zoom = next;
      draw();
    }

    new ResizeObserver(draw).observe(canvas);
    return {
      update,
      worldAt,
      zoom,
      contains: ([x, y]) =>
        ctx.isPointInPath(land, x, y, 'evenodd') && !water.some((path) => ctx.isPointInPath(path, x, y, 'evenodd')),
      pan(dx, dy) {
        view.x -= (dx * ratio) / scale;
        view.y += (dy * ratio) / scale;
        draw();
      },
      reset() {
        Object.assign(view, initialView);
        draw();
      },
    };
  }

  const details = element('details');
  const summary = element('summary', 'Comparer les destinations (trajet le plus long)', 'button');
  summary.style.whiteSpace = 'normal';
  const controls = element('div', '', 'controls');
  const canvas = element('canvas');
  canvas.setAttribute('aria-label', 'Carte des temps de trajet vers toutes les destinations');
  canvas.style.cssText =
    'display:block;width:100%;height:clamp(340px,60vh,650px);touch-action:pinch-zoom;cursor:crosshair';
  const status = element('p', '', 'reach');
  status.setAttribute('role', 'status');
  const list = element('ol');
  const settings = element('div', '', 'controls');
  const initial = new URLSearchParams(location.search);
  const initialIso = (initial.get('iso') ?? '15,30').split(',').map(Number);
  const longitudeMeters = (lat0) => 111320 * Math.cos((lat0 * Math.PI) / 180);

  let network;
  let map;
  let solve;
  let places = [];
  let worstTimes;
  let loading = false;
  let calculating = false;
  let revision = 0;

  const addDeparture = button('Ajouter le départ de la carte', () => {
    const place = currentDeparture();
    addPlace(place.point, place.label);
  });
  addDeparture.title = 'Utilisez la recherche d’adresse pour choisir un nouveau départ.';
  const bus = toggle('Bus', initial.get('bus') === '1', recalculate);
  const isoControls = [15, 30, 45, 60].map((minutes) => ({
    minutes,
    label: toggle(`${minutes} min`, initialIso.includes(minutes), updateMap),
  }));
  const max = element('input');
  max.type = 'range';
  max.min = '20';
  max.max = '90';
  max.step = '5';
  const requestedMax = Number(initial.get('max'));
  max.value = requestedMax >= 20 && requestedMax <= 90 ? String(requestedMax) : '45';
  const maxLabel = element('label', '', 'pill-toggle');
  const maxValue = element('span');
  max.addEventListener('input', updateMap);
  maxLabel.append(maxValue, max);

  const legend = element('div');
  legend.style.cssText = 'margin:0.5rem 1rem;max-width:26rem';
  const colors = element('div', '', 'legend-bar');
  colors.style.background = `linear-gradient(90deg,${palette.map((rgb) => `rgb(${rgb.join(',')})`).join(',')})`;
  const legendLabels = element('div', '', 'legend-labels');
  const midLegend = element('span');
  const maxLegend = element('span');
  legendLabels.append(element('span', '0 min'), midLegend, maxLegend);
  legend.append(colors, legendLabels);

  controls.append(
    addDeparture,
    button('Zoomer +', () => map?.zoom(1.4)),
    button('Dézoomer −', () => map?.zoom(1 / 1.4)),
    button('Recentrer', () => map?.reset()),
  );
  const thresholds = element('div', '', 'control-group');
  thresholds.append(element('span', 'Isochrones', 'control-label'), ...isoControls.map(({ label }) => label));
  settings.append(bus, maxLabel, thresholds);
  details.append(summary, controls, canvas, legend, settings, status, list);
  details.className = 'map-card';
  details.style.marginBottom = '1rem';
  mapCard.before(details);
  addDeparture.disabled = true;
  updateMap();

  function currentDeparture() {
    const pair = new URLSearchParams(location.search).get('from')?.split(',').map(Number);
    const valid = pair?.length === 2 && pair.every(Number.isFinite);
    const [lat, lon] = valid ? pair : [city.defaultFrom.lat, city.defaultFrom.lon];
    const point = [lon * longitudeMeters(network.meta.lat0), lat * 111320];
    const label = document.getElementById('tripFrom')?.textContent;
    return { point, label: valid ? (label?.endsWith('…') ? null : label) : city.defaultFrom.label };
  }

  function addPlace(point, label) {
    if (!map?.contains(point)) {
      status.textContent = 'Choisissez un point sur la terre ferme dans la métropole.';
      return;
    }
    if (places.some((place) => gap(point, place.point) < 2)) {
      status.textContent = 'Cette destination est déjà dans la liste.';
      return;
    }
    const [x, y] = point;
    places.push({
      point,
      label: label || `${(y / 111320).toFixed(5)}, ${(x / longitudeMeters(network.meta.lat0)).toFixed(5)}`,
      times: new Map(),
    });
    refreshPlaces();
  }

  function refreshPlaces() {
    list.replaceChildren(
      ...places.map((place) => {
        const item = element('li', place.label + ' ');
        const remove = button('Retirer', () => {
          places = places.filter((other) => other !== place);
          refreshPlaces();
        });
        remove.setAttribute('aria-label', `Retirer ${place.label}`);
        item.append(remove);
        return item;
      }),
    );
    recalculate();
  }

  function updateMap() {
    maxValue.textContent = `Échelle · ${max.value} min`;
    midLegend.textContent = `${Math.round(Number(max.value) / 2)} min`;
    maxLegend.textContent = `${max.value} min`;
    const selected = isoControls.filter(({ label }) => label.firstChild.checked).map(({ minutes }) => minutes);
    map?.update(places, worstTimes, Number(max.value), selected);
  }

  function recalculate() {
    revision++;
    if (calculating || !solve) return;
    void calculate();
  }

  async function calculate() {
    calculating = true;
    try {
      let completed;
      do {
        completed = revision;
        const includeBus = bus.firstChild.checked;
        const snapshot = [...places];
        worstTimes = undefined;
        updateMap();
        status.textContent = snapshot.length
          ? 'Calcul des trajets…'
          : 'Cliquez sur la carte ou ajoutez le départ de la carte principale.';
        const combined = new Float32Array(network.cells.length);
        for (const place of snapshot) {
          if (!place.times.has(includeBus)) {
            // Give the browser a chance to paint and process input between destinations.
            await new Promise((resolve) => setTimeout(resolve, 0));
            if (completed !== revision) break;
            place.times.set(includeBus, solve(place.point, includeBus));
          }
          const field = place.times.get(includeBus);
          for (let i = 0; i < combined.length; i++) combined[i] = Math.max(combined[i], field[i]);
        }
        if (completed !== revision || !snapshot.length) continue;
        worstTimes = combined;
        updateMap();
        status.textContent = 'Cliquez pour ajouter une destination. Chaque couleur indique le trajet le plus long.';
      } while (completed !== revision);
    } catch (error) {
      console.error(error);
      status.textContent = 'Impossible de calculer les trajets pour ces destinations.';
    } finally {
      calculating = false;
    }
  }

  details.addEventListener('toggle', async () => {
    if (!details.open || loading || map) return;
    loading = true;
    status.textContent = 'Chargement du réseau…';
    try {
      const url = new URL(`../data/${city.slug}.json`, location.href);
      url.searchParams.set('v', city.dataVersion);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      network = await response.json();
      solve = routeModel(network);
      map = comparisonMap(network, canvas);
      updateMap();
      addDeparture.disabled = false;
      const place = currentDeparture();
      addPlace(place.point, place.label);
    } catch (error) {
      console.error(error);
      status.textContent = 'Impossible de charger le réseau. Fermez et rouvrez ce panneau pour réessayer.';
    } finally {
      loading = false;
    }
  });

  let pointer;
  canvas.addEventListener('pointerdown', (event) => {
    if (!map || !event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, x: event.offsetX, y: event.offsetY, moved: false };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.offsetX - pointer.x;
    const dy = event.offsetY - pointer.y;
    if (!pointer.moved && Math.hypot(dx, dy) < 8) return;
    pointer = { ...pointer, x: event.offsetX, y: event.offsetY, moved: true };
    map.pan(dx, dy);
  });
  canvas.addEventListener('pointerup', (event) => {
    if (pointer?.id !== event.pointerId) return;
    const moved = pointer.moved || Math.hypot(event.offsetX - pointer.x, event.offsetY - pointer.y) >= 8;
    pointer = null;
    if (!moved) addPlace(map.worldAt(event.offsetX, event.offsetY));
  });
  canvas.addEventListener('lostpointercapture', (event) => {
    if (pointer?.id === event.pointerId) pointer = null;
  });
  canvas.addEventListener(
    'wheel',
    (event) => {
      if (!map || !event.ctrlKey) return;
      event.preventDefault();
      map.zoom(Math.exp(-event.deltaY * 0.01), event.offsetX, event.offsetY);
    },
    { passive: false },
  );
})();
