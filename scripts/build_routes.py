"""Convert the GPX routes into compact GeoJSON, which the browser loads far faster.

    python3 scripts/build_routes.py

Reads data/routes/<year>/stage-NN.gpx (the source, left untouched), writes
data/processed/routes/<year>/stage-NN.json and rewrites js/route-files.json to
point at the results. Run it again after adding or changing a GPX file.

Every point is kept. Coordinates are rounded to 5 decimals (about 1 m) and
elevations to 0.1 m; a missing elevation stays null.
"""
import json
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def local_name(element):
    return element.tag.rsplit("}", 1)[-1]


def read_segments(path):
    segments = []
    for segment in ET.parse(path).iter():
        if local_name(segment) != "trkseg":
            continue
        points = []
        for point in segment:
            if local_name(point) != "trkpt":
                continue
            ele = next((c.text for c in point if local_name(c) == "ele"), None)
            points.append([round(float(point.get("lon")), 5), round(float(point.get("lat")), 5),
                           round(float(ele), 1) if ele and ele.strip() else None])
        if len(points) >= 2:
            segments.append(points)
    return segments


def main():
    listing = {}
    before = after = 0
    for source in sorted((ROOT / "data/routes").glob("*/stage-*.gpx")):
        year, code = source.parent.name, str(int(source.stem.split("-")[1]))
        segments = read_segments(source)
        if not segments:
            print(f"skipped (no track): {source}")
            continue
        feature = {"type": "Feature", "properties": {},
                   "geometry": {"type": "MultiLineString", "coordinates": segments}}
        target = ROOT / "data/processed/routes" / year / f"{source.stem}.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(feature, separators=(",", ":")))
        listing.setdefault(year, {})[code] = target.relative_to(ROOT).as_posix()
        before += source.stat().st_size
        after += target.stat().st_size

    ordered = {y: dict(sorted(listing[y].items(), key=lambda kv: int(kv[0]))) for y in sorted(listing)}
    (ROOT / "js/route-files.json").write_text(json.dumps(ordered, indent=2) + "\n")
    print(f"{sum(map(len, ordered.values()))} routes: {before / 1e6:.1f} MB -> {after / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
