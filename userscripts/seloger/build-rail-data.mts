import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import { unzipSync } from 'fflate';

type Row = Record<string, string>;
type Point = [lon: number, lat: number];
type Polygon = Point[][];
type Regions = {
  features: {
    properties: { code: string };
    geometry: { type: 'Polygon'; coordinates: Polygon } | { type: 'MultiPolygon'; coordinates: Polygon[] };
  }[];
};
type Station = [name: string, ...point: Point];
type Mode = 'tgv' | 'intercites' | 'ter';
type Call = [station: string, arrival: number, departure: number, access: number];
type IndexedCall = [station: number, arrival: number, departure: number, access: number];
type Journey = [mode: Mode, count: number, calls: IndexedCall[]];
type Timetable = [feedDay: string, sampleDay: string, stations: Station[], journeys: Journey[]];

// SNCF product identifiers after the first colon in trip_id.
const products = new Map<string, Mode>([
  ['OUI', 'tgv'],
  ['ICE', 'tgv'],
  ['LYR', 'tgv'],
  ['IC', 'intercites'],
  ['ICN', 'intercites'],
  ['OGO', 'intercites'],
  ['TER', 'ter'],
]);

function contains(ring: Point[], lon: number, lat: number) {
  let inside = false;
  for (let index = 1; index < ring.length; index++) {
    const [x1, y1] = ring[index - 1];
    const [x2, y2] = ring[index];
    if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

function regionPolygons(regions: Regions) {
  return regions.features.flatMap(({ properties: { code }, geometry }) => {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    return polygons.map(([outer, ...holes]) => {
      const lons = outer.map(([lon]) => lon);
      const lats = outer.map(([, lat]) => lat);
      return {
        code,
        outer,
        holes,
        west: Math.min(...lons),
        south: Math.min(...lats),
        east: Math.max(...lons),
        north: Math.max(...lats),
      };
    });
  });
}

function stationRegion(polygons: ReturnType<typeof regionPolygons>, lon: number, lat: number) {
  return polygons.find(
    ({ outer, holes, west, south, east, north }) =>
      west <= lon &&
      lon <= east &&
      south <= lat &&
      lat <= north &&
      contains(outer, lon, lat) &&
      !holes.some((hole) => contains(hole, lon, lat)),
  )?.code;
}

function seconds(time: string) {
  const [hours, minutes, remainder] = time.split(':').map(Number);
  return hours * 3600 + minutes * 60 + remainder;
}

function activeServices(rows: (name: string, optional?: boolean) => Row[], sampleDay: string) {
  const day = sampleDay.replaceAll('-', '');
  const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
    new Date(sampleDay).getUTCDay()
  ];
  const services = new Set(
    rows('calendar', true)
      .filter((row) => row.start_date <= day && day <= row.end_date && row[weekday] === '1')
      .map((row) => row.service_id),
  );
  for (const row of rows('calendar_dates', true)) {
    if (row.date !== day) continue;
    if (row.exception_type === '1') services.add(row.service_id);
    if (row.exception_type === '2') services.delete(row.service_id);
  }
  return services;
}

function timetable(zip: Uint8Array, sampleDay: string, regions: Regions): Timetable {
  const feed = unzipSync(zip);
  function rows(name: string, optional = false): Row[] {
    const file = feed[name + '.txt'];
    if (file) return parse(file, { bom: true, columns: true, skip_empty_lines: true });
    if (optional) return [];
    throw new Error(`Missing ${name}.txt in the GTFS archive.`);
  }

  const rawFeedDay = rows('feed_info')[0].feed_start_date;
  const feedDay = rawFeedDay.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const services = activeServices(rows, sampleDay);
  if (!services.size) throw new Error(`No scheduled service on ${sampleDay}.`);

  const routes = new Set(
    rows('routes')
      .filter((row) => row.route_type === '2')
      .map((row) => row.route_id),
  );
  const trips = new Map<string, Mode>();
  const omitted = new Map<string, number>();
  for (const row of rows('trips')) {
    if (!routes.has(row.route_id) || !services.has(row.service_id)) continue;
    const product = row.trip_id.split(':', 2)[1] ?? '(missing)';
    const mode = products.get(product);
    if (mode) trips.set(row.trip_id, mode);
    else omitted.set(product, (omitted.get(product) ?? 0) + 1);
  }
  console.log('Omitted rail trips by product:', Object.fromEntries(omitted));

  const stops = new Map(rows('stops').map((row) => [row.stop_id, row]));
  const stations = new Map<string, Station>();
  const timesByTrip = new Map<string, { sequence: number; call: Call }[]>();
  for (const row of rows('stop_times')) {
    if (!trips.has(row.trip_id)) continue;
    const stop = stops.get(row.stop_id);
    const stationId = stop?.parent_station || row.stop_id;
    const station = stops.get(stationId);
    if (!station) throw new Error(`Missing station ${stationId}.`);
    if (!stations.has(stationId)) {
      stations.set(stationId, [
        station.stop_name,
        Number(Number(station.stop_lon).toFixed(5)),
        Number(Number(station.stop_lat).toFixed(5)),
      ]);
    }
    // Bit 1 means boarding is possible, bit 2 means alighting is possible.
    const access = Number(row.pickup_type !== '1') + 2 * Number(row.drop_off_type !== '1');
    const times = timesByTrip.get(row.trip_id) ?? [];
    times.push({
      sequence: Number(row.stop_sequence),
      call: [stationId, seconds(row.arrival_time), seconds(row.departure_time), access],
    });
    timesByTrip.set(row.trip_id, times);
  }

  const polygons = regionPolygons(regions);
  const stationRegions = new Map(Array.from(stations, ([id, [, lon, lat]]) => [id, stationRegion(polygons, lon, lat)]));
  const patterns = new Map<string, { mode: Mode; count: number; calls: Call[] }>();
  for (const [trip, times] of timesByTrip) {
    const mode = trips.get(trip)!;
    const calls = times
      .sort((a, b) => a.sequence - b.sequence)
      .map(({ call }) => call)
      .filter((call) => call[3]);
    if (calls.length < 2) continue;
    if (mode === 'ter') {
      const servedRegions = new Set(calls.map(([station]) => stationRegions.get(station)));
      servedRegions.delete(undefined);
      if (servedRegions.size < 2) continue;
    }

    const base = calls[0][1];
    const relativeCalls: Call[] = calls.map(([station, arrival, departure, access]) => [
      station,
      arrival - base,
      departure - base,
      access,
    ]);
    const key = JSON.stringify([mode, relativeCalls]);
    const pattern = patterns.get(key) ?? { mode, calls: relativeCalls, count: 0 };
    pattern.count++;
    patterns.set(key, pattern);
  }

  const ordered = [...patterns.keys()].sort().map((key) => patterns.get(key)!);
  const used = [...new Set(ordered.flatMap(({ calls }) => calls.map(([station]) => station)))].sort();
  const indices = new Map(used.map((station, index) => [station, index]));
  const journeys: Journey[] = ordered.map(({ mode, count, calls }) => [
    mode,
    count,
    calls.map(([station, arrival, departure, access]) => [indices.get(station)!, arrival, departure, access]),
  ]);
  if (new Set(journeys.map(([mode]) => mode)).size !== new Set(products.values()).size) {
    throw new Error('Missing a service category. Check SNCF product IDs and the selected date.');
  }
  return [feedDay, sampleDay, used.map((station) => stations.get(station)!), journeys];
}

const [gtfsPath, regionsPath, sampleDay] = process.argv.slice(2);
if (
  !gtfsPath ||
  !regionsPath ||
  !/^\d{4}-\d{2}-\d{2}$/.test(sampleDay ?? '') ||
  !Number.isFinite(Date.parse(sampleDay)) ||
  new Date(sampleDay).toISOString().slice(0, 10) !== sampleDay
) {
  throw new Error('Usage: node userscripts/seloger/build-rail-data.mts sncf.zip regions.geojson YYYY-MM-DD');
}
const [feedDay, date, stations, journeys] = timetable(
  readFileSync(gtfsPath),
  sampleDay,
  JSON.parse(readFileSync(regionsPath, 'utf8')),
);
const lines = [
  '[',
  `  ${JSON.stringify(feedDay)},`,
  `  ${JSON.stringify(date)},`,
  '  [',
  stations.map((station) => `    ${JSON.stringify(station)}`).join(',\n'),
  '  ],',
  '  [',
  journeys.map((journey) => `    ${JSON.stringify(journey)}`).join(',\n'),
  '  ]',
  ']',
  '',
];
writeFileSync(new URL('./rail-data.json', import.meta.url), lines.join('\n'));
console.log(
  `Generated ${stations.length} stations and ${journeys.reduce((sum, [, count]) => sum + count, 0)} scheduled journeys.`,
);
