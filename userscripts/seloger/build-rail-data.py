"""Refresh the bundled timetable from SNCF GTFS and IGN/Etalab region contours."""

import argparse
import csv
from collections import Counter, defaultdict
from datetime import date
import io
import json
from pathlib import Path
from zipfile import ZipFile


# SNCF product identifiers after the first colon in trip_id.
PRODUCTS = {
    "OUI": "tgv", "ICE": "tgv", "LYR": "tgv",
    "IC": "intercites", "ICN": "intercites", "OGO": "intercites",
    "TER": "ter",
}


def rows(feed, name):
    with feed.open(name + ".txt") as member:
        yield from csv.DictReader(io.TextIOWrapper(member, encoding="utf-8-sig"))


def contains(ring, lon, lat):
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def region_polygons(regions):
    for feature in regions["features"]:
        geometry = feature["geometry"]
        polygons = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            polygons = [polygons]
        for outer, *holes in polygons:
            xs, ys = zip(*outer)
            yield (feature["properties"]["code"], outer, holes, min(xs), min(ys), max(xs), max(ys))


def station_region(polygons, lon, lat):
    for code, outer, holes, west, south, east, north in polygons:
        if west <= lon <= east and south <= lat <= north and contains(outer, lon, lat):
            if not any(contains(hole, lon, lat) for hole in holes):
                return code
    return None


def seconds(time):
    hours, minutes, seconds_part = map(int, time.split(":"))
    return hours * 3600 + minutes * 60 + seconds_part


def active_services(feed, sample_day):
    day = sample_day.strftime("%Y%m%d")
    weekday = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")[sample_day.weekday()]
    services = set()
    if "calendar.txt" in feed.namelist():
        services.update(
            row["service_id"] for row in rows(feed, "calendar")
            if row["start_date"] <= day <= row["end_date"] and row[weekday] == "1"
        )
    if "calendar_dates.txt" in feed.namelist():
        for row in rows(feed, "calendar_dates"):
            if row["date"] == day:
                if row["exception_type"] == "1":
                    services.add(row["service_id"])
                elif row["exception_type"] == "2":
                    services.discard(row["service_id"])
    return services


def timetable(feed, sample_day, regions):
    feed_day = date.fromisoformat(next(rows(feed, "feed_info"))["feed_start_date"]).isoformat()
    services = active_services(feed, sample_day)
    if not services:
        raise ValueError(f"No scheduled service on {sample_day}")
    routes = {row["route_id"] for row in rows(feed, "routes") if row["route_type"] == "2"}
    trips = {}
    omitted = Counter()
    for row in rows(feed, "trips"):
        if row["route_id"] not in routes or row["service_id"] not in services:
            continue
        trip = row["trip_id"]
        parts = trip.split(":", 2)
        product = parts[1] if len(parts) > 1 else "(missing)"
        mode = PRODUCTS.get(product)
        if mode:
            trips[trip] = mode
        else:
            omitted[product] += 1
    print("Omitted rail trips by product:", dict(sorted(omitted.items())))

    stops = {row["stop_id"]: row for row in rows(feed, "stops")}
    stations = {}
    times_by_trip = defaultdict(list)
    for row in rows(feed, "stop_times"):
        trip = row["trip_id"]
        if trip not in trips:
            continue
        stop = stops[row["stop_id"]]
        station_id = stop["parent_station"] or stop["stop_id"]
        station = stops[station_id]
        if station_id not in stations:
            stations[station_id] = (
                station["stop_name"], round(float(station["stop_lon"]), 5), round(float(station["stop_lat"]), 5)
            )
        # Bit 1 means boarding is possible, bit 2 means alighting is possible.
        access = (row["pickup_type"] != "1") + 2 * (row["drop_off_type"] != "1")
        arrival = seconds(row["arrival_time"])
        departure = seconds(row["departure_time"])
        times_by_trip[trip].append((int(row["stop_sequence"]), station_id, arrival, departure, access))

    polygons = list(region_polygons(regions))
    station_regions = {key: station_region(polygons, lon, lat) for key, (_, lon, lat) in stations.items()}
    patterns = Counter()
    for trip, times in times_by_trip.items():
        calls = [call for call in sorted(times) if call[-1]]
        if len(calls) < 2:
            continue
        mode = trips[trip]
        if mode == "ter":
            served_regions = {station_regions[station] for _, station, *_ in calls}
            if len(served_regions - {None}) < 2:
                continue
        base = calls[0][2]
        pattern = tuple((station, arrival - base, departure - base, access) for _, station, arrival, departure, access in calls)
        patterns[mode, pattern] += 1

    used = sorted({station for _, calls in patterns for station, *_ in calls})
    indices = {station: index for index, station in enumerate(used)}
    journeys = [
        [mode, count, [[indices[station], arrival, departure, access] for station, arrival, departure, access in calls]]
        for (mode, calls), count in sorted(patterns.items())
    ]
    if {journey[0] for journey in journeys} != set(PRODUCTS.values()):
        raise ValueError("Missing a service category. Check SNCF product IDs and the selected date.")
    return [feed_day, sample_day.isoformat(), [stations[station] for station in used], journeys]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gtfs", type=Path)
    parser.add_argument("regions", type=Path)
    parser.add_argument("sample_day", type=date.fromisoformat)
    args = parser.parse_args()
    with ZipFile(args.gtfs) as feed:
        feed_day, sample_day, stations, journeys = timetable(feed, args.sample_day, json.loads(args.regions.read_text()))
    print(f"Generated {len(stations)} stations and {sum(j[1] for j in journeys)} scheduled journeys")

    def json_row(row):
        return json.dumps(row, ensure_ascii=False, separators=(",", ":"))

    script = Path(__file__).with_name("rail-map.user.js")
    start = "  // BEGIN GENERATED TIMETABLE\n"
    end = "  // END GENERATED TIMETABLE"
    before, _, previous = script.read_text().partition(start)
    _, marker, after = previous.partition(end)
    if not marker:
        raise ValueError("Could not locate timetable block in userscript")
    block = '\n'.join([
        "  // prettier-ignore",
        "  const TIMETABLE = [",
        f"    {json_row(feed_day)}, {json_row(sample_day)},",
        "    [",
        *(f"      {json_row(station)}," for station in stations),
        "    ],",
        "    [",
        *(f"      {json_row(journey)}," for journey in journeys),
        "    ],",
        "  ];",
        "",
    ])
    script.write_text(before + start + block + end + after)


if __name__ == "__main__":
    main()
