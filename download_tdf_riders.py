"""Collect Tour de France rider and stage data with the unofficial procyclingstats scraper.

Examples:
  python download_tdf_riders.py --years 2025 --only startlists
  python download_tdf_riders.py --years 2025 --only profiles --profile-limit 5
  python download_tdf_riders.py --years 2025 --only stages
  python download_tdf_riders.py --years 2023 2024 2025 2026

The scraper depends on ProCyclingStats HTML and may stop working if the site changes
or restricts requests. Respect site terms and keep requests low-volume.
"""

import argparse
import csv
import json
import re
import time
from pathlib import Path

from procyclingstats import Race, RaceStartlist, Rider, Stage

OUT = Path("data/riders")
STARTLIST_FILE = OUT / "pcs_startlists.csv"
PROFILE_FILE = OUT / "rider_profiles.json"
RESULTS_FILE = OUT / "rider_stage_results.csv"

STARTLIST_COLUMNS = [
    "year", "rider_number", "rider_name", "rider_url",
    "team_name", "team_url", "nationality",
]
RESULT_COLUMNS = [
    "year", "stage_number", "stage_name", "stage_url",
    "rider_number", "rider_name", "rider_url", "team_name",
    "stage_rank", "stage_time", "stage_status", "gc_rank", "gc_time",
]


def load_csv(path):
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def write_csv(path, rows, columns):
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def collect_startlists(years, delay):
    rows = load_csv(STARTLIST_FILE)
    completed_years = {int(r["year"]) for r in rows if r.get("year")}

    for year in years:
        if year in completed_years:
            print(f"[startlists] {year}: already saved")
            continue
        try:
            url = f"race/tour-de-france/{year}/startlist"
            riders = RaceStartlist(url).startlist()
            if not riders:
                print(f"[startlists] {year}: no riders found")
                continue
            for rider in riders:
                rows.append({"year": year, **rider})
            write_csv(STARTLIST_FILE, rows, STARTLIST_COLUMNS)
            print(f"[startlists] {year}: saved {len(riders)} riders")
        except Exception as exc:
            print(f"[startlists] {year}: ERROR {exc}")
        time.sleep(delay)


def collect_profiles(years, delay, limit):
    startlists = load_csv(STARTLIST_FILE)
    wanted = sorted({
        row["rider_url"] for row in startlists
        if int(row["year"]) in years and row.get("rider_url")
    })
    if not wanted:
        print("[profiles] No startlists found. Run --only startlists first.")
        return

    profiles = {}
    if PROFILE_FILE.exists():
        with PROFILE_FILE.open(encoding="utf-8") as f:
            profiles = json.load(f)

    fetched = 0
    for url in wanted:
        if url in profiles:
            continue
        if limit is not None and fetched >= limit:
            break
        try:
            rider = Rider(url)
            # Some profile fields may be missing; keep the other fields.
            def field(method):
                try:
                    return method()
                except Exception:
                    return None

            profiles[url] = {
                "rider_url": url,
                "name": field(rider.name),
                "nationality": field(rider.nationality),
                "birthdate": field(rider.birthdate),
                "height": field(rider.height),
                "weight": field(rider.weight),
                "image_url": field(rider.image_url),
            }
            with PROFILE_FILE.open("w", encoding="utf-8") as f:
                json.dump(profiles, f, ensure_ascii=False, indent=2)
            fetched += 1
            print(f"[profiles] {len(profiles)} saved: {url}")
        except Exception as exc:
            print(f"[profiles] {url}: ERROR {exc}")
        time.sleep(delay)


def collect_stage_results(years, delay):
    rows = load_csv(RESULTS_FILE)
    finished = {(int(r["year"]), r["stage_url"]) for r in rows if r.get("year")}

    for year in years:
        try:
            stages = Race(f"race/tour-de-france/{year}").stages()
        except Exception as exc:
            print(f"[stages] {year}: cannot get stages: {exc}")
            continue
        if not stages:
            print(f"[stages] {year}: no stages found")
            continue

        for stage_info in stages:
            url = stage_info.get("stage_url", "")
            if not url or (year, url) in finished:
                continue
            match = re.search(r"/stage-(\d+)(?:$|[/?])", url)
            if not match:
                continue  # Exclude non-stage classifications or special pages.
            number = int(match.group(1))
            try:
                stage = Stage(url)
                results = stage.results()
                try:
                    gc = stage.gc()
                except Exception as exc:
                    print(f"[stages] {year} stage {number}: GC unavailable: {exc}")
                    gc = []
                gc_by_url = {r["rider_url"]: r for r in gc if r.get("rider_url")}
                gc_by_number = {
                    str(r["rider_number"]): r
                    for r in gc if r.get("rider_number") is not None
                }
                new_rows = []
                for rider in results:
                    gc_row = gc_by_url.get(rider.get("rider_url"), {})
                    if not gc_row and rider.get("rider_number") is not None:
                        gc_row = gc_by_number.get(str(rider["rider_number"]), {})
                    new_rows.append({
                        "year": year,
                        "stage_number": number,
                        "stage_name": stage_info.get("stage_name"),
                        "stage_url": url,
                        "rider_number": rider.get("rider_number"),
                        "rider_name": rider.get("rider_name"),
                        "rider_url": rider.get("rider_url"),
                        "team_name": rider.get("team_name"),
                        "stage_rank": rider.get("rank"),
                        "stage_time": rider.get("time"),
                        "stage_status": rider.get("status"),
                        "gc_rank": gc_row.get("rank"),
                        "gc_time": gc_row.get("time"),
                    })
                if new_rows:
                    rows.extend(new_rows)
                    write_csv(RESULTS_FILE, rows, RESULT_COLUMNS)
                    finished.add((year, url))
                    print(f"[stages] {year} stage {number}: saved {len(new_rows)} results")
                else:
                    print(f"[stages] {year} stage {number}: no results, skipped")
            except Exception as exc:
                print(f"[stages] {year} stage {number}: ERROR {exc}")
            time.sleep(delay)
        time.sleep(delay)


def main():
    parser = argparse.ArgumentParser(description="Collect Tour de France data from PCS")
    parser.add_argument("--years", nargs="+", type=int, default=[2023, 2024, 2025, 2026])
    parser.add_argument("--only", choices=["all", "startlists", "profiles", "stages"], default="all")
    parser.add_argument("--profile-limit", type=int, default=None,
                        help="Fetch at most this many new rider profiles (use 5 for testing)")
    parser.add_argument("--delay", type=float, default=1.5,
                        help="Seconds between requests; please be considerate")
    args = parser.parse_args()

    OUT.mkdir(parents=True, exist_ok=True)
    years = set(args.years)
    if args.only in ("all", "startlists"):
        collect_startlists(years, args.delay)
    if args.only in ("all", "profiles"):
        collect_profiles(years, args.delay, args.profile_limit)
    if args.only in ("all", "stages"):
        collect_stage_results(years, args.delay)
    print("Output directory:", OUT.resolve())


if __name__ == "__main__":
    main()
