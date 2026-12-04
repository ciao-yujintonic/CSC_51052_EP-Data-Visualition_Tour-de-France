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
import shutil
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.robotparser import RobotFileParser

OUT = Path(__file__).resolve().parent / "data/riders"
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
    "gc_status",
]


def backup(path):
    """Keep the input bytes before replacing any existing collection output."""
    if path.exists():
        target = OUT / "backups" / datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        target.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target / path.name)


def check_access():
    """Fail closed; do not disguise an AI agent as an ordinary browser."""
    url = "https://www.procyclingstats.com/robots.txt"
    with urlopen(Request(url, headers={"User-Agent": "ChatGPT-User"}), timeout=30) as response:
        rules = response.read().decode("utf-8")
    policy = RobotFileParser()
    policy.parse(rules.splitlines())
    for path in ("/race/tour-de-france/2022/startlist", "/rider/tadej-pogacar"):
        if not policy.can_fetch("ChatGPT-User", "https://www.procyclingstats.com" + path):
            raise RuntimeError("PCS robots.txt denies AI-agent access; collection stopped. No bypass permitted.")


def unique_rows(rows, keys):
    seen = {}
    for row in rows:
        key = tuple(str(row.get(k, "")) for k in keys)
        if any(not value for value in key):
            raise ValueError(f"Missing key: {keys}: {key}")
        if key in seen and seen[key] != row:
            raise ValueError(f"Conflicting duplicate: {key}")
        seen[key] = row
    return list(seen.values())


def validate_classification(rows, label, roster):
    """Never infer ranks from list positions or join GC by an unchecked bib."""
    if not rows:
        raise ValueError(f"{label}: empty table, not a confirmed absence of results")
    unique_rows(rows, ("rider_url",))
    ranked = []
    for row in rows:
        url = row.get("rider_url")
        if url not in roster:
            raise ValueError(f"{label}: unknown rider URL {url}")
        number = row.get("rider_number")
        if number not in (None, "") and str(number) != str(roster[url]["rider_number"]):
            raise ValueError(f"{label}: rider/bib conflict for {url}")
        rank = str(row.get("rank", ""))
        status = str(row.get("status", "")).upper()
        if rank.isdigit() and int(rank) > 0:
            if row.get("time") in (None, ""):
                raise ValueError(f"{label}: missing time for ranked rider {url}")
            ranked.append(int(rank))
        elif status not in {"DNF", "DNS", "OTL", "DSQ", "DQ"} and rank.upper() not in {"DNF", "DNS", "OTL", "DSQ", "DQ"}:
            raise ValueError(f"{label}: missing/unrecognized rank for {url}")
    if not ranked or 1 not in ranked or len(ranked) != len(set(ranked)):
        raise ValueError(f"{label}: suspicious individual-rider ranks; manual table inspection required")


def load_csv(path):
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def write_csv(path, rows, columns):
    backup(path)
    temp = path.with_suffix(path.suffix + ".tmp")
    with temp.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
    temp.replace(path)


def collect_startlists(years, delay, refresh=False):
    rows = load_csv(STARTLIST_FILE)
    rows = unique_rows(rows, ("year", "rider_url"))
    unique_rows(rows, ("year", "rider_number"))
    completed_years = {int(r["year"]) for r in rows if r.get("year")}

    for year in years:
        if year in completed_years and not refresh:
            print(f"[startlists] {year}: existing rows retained, completeness UNVERIFIED; use --refresh to recheck")
            continue
        try:
            url = f"race/tour-de-france/{year}/startlist"
            riders = RaceStartlist(url).startlist()
            if not riders:
                print(f"[startlists] {year}: no riders found")
                time.sleep(delay)
                continue
            new_rows = [{k: str(year) if k == "year" else str(rider[k]) if rider.get(k) is not None else "" for k in STARTLIST_COLUMNS} for rider in riders]
            new_rows = unique_rows(new_rows, ("year", "rider_url"))
            unique_rows(new_rows, ("year", "rider_number"))
            merged = unique_rows(rows + new_rows, ("year", "rider_url"))
            unique_rows(merged, ("year", "rider_number"))
            write_csv(STARTLIST_FILE, merged, STARTLIST_COLUMNS)
            rows = merged
            print(f"[startlists] {year}: saved {len(riders)} riders")
        except Exception as exc:
            print(f"[startlists] {year}: ERROR {exc}")
        time.sleep(delay)


def collect_profiles(years, delay, limit, refresh=False):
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
        if url in profiles and not refresh:
            continue
        if limit is not None and fetched >= limit:
            break
        fetched += 1
        try:
            rider = Rider(url)
            # Some profile fields may be missing; keep the other fields.
            def field(method_name):
                try:
                    return getattr(rider, method_name)()
                except Exception as exc:
                    print(f"[profiles] {url}: field {method_name} failed: {exc}")
                    return None

            candidate = {
                "rider_url": url,
                "name": field("name"),
                "nationality": field("nationality"),
                "birthdate": field("birthdate"),
                "height": field("height"),
                "weight": field("weight"),
                "image_url": field("image_url"),
            }
            # A failed refresh must not erase previously populated fields.
            profiles[url] = {**profiles.get(url, {}), **{k: v for k, v in candidate.items() if v is not None}}
            for key, value in candidate.items():
                profiles[url].setdefault(key, value)
            backup(PROFILE_FILE)
            temp = PROFILE_FILE.with_suffix(".json.tmp")
            with temp.open("w", encoding="utf-8") as f:
                json.dump(profiles, f, ensure_ascii=False, indent=2)
            temp.replace(PROFILE_FILE)
            print(f"[profiles] {len(profiles)} saved: {url}")
        except Exception as exc:
            print(f"[profiles] {url}: ERROR {exc}")
        time.sleep(delay)


def collect_stage_results(years, delay, limit=3):
    rows = load_csv(RESULTS_FILE)
    # A single saved row does not establish that an entire stage is complete.
    finished = set()
    startlists = load_csv(STARTLIST_FILE)
    attempted = 0

    for year in years:
        try:
            stages = Race(f"race/tour-de-france/{year}").stages()
        except Exception as exc:
            print(f"[stages] {year}: cannot get stages: {exc}")
            time.sleep(delay)
            continue
        if not stages:
            print(f"[stages] {year}: no stages found")
            time.sleep(delay)
            continue
        time.sleep(delay)

        for stage_info in stages:
            url = stage_info.get("stage_url", "")
            if not url or (year, url) in finished:
                continue
            match = re.search(r"/stage-(\d+)(?:$|[/?])", url)
            if not match:
                continue  # Exclude non-stage classifications or special pages.
            number = int(match.group(1))
            if limit is not None and attempted >= limit:
                return
            attempted += 1
            try:
                roster = {r["rider_url"]: r for r in startlists if int(r["year"]) == year}
                if not roster:
                    raise ValueError("No startlist available to validate rider identities")
                stage = Stage(url)
                results = stage.results()
                validate_classification(results, "stage", roster)
                try:
                    gc = stage.gc()
                    validate_classification(gc, "gc", roster)
                except Exception as exc:
                    print(f"[stages] {year} stage {number}: GC unavailable: {exc}")
                    # Preserve the old output; do not turn parser failures into blank GC.
                    raise ValueError("GC fetch/parse failed; stage not saved or marked complete") from exc
                gc_by_url = {r["rider_url"]: r for r in gc if r.get("rider_url")}
                new_rows = []
                for rider in results:
                    gc_row = gc_by_url.get(rider.get("rider_url"), {})
                    status = str(rider.get("status") or rider.get("rank") or "").upper()
                    if not gc_row and status not in {"DNF", "DNS", "OTL", "DSQ", "DQ"}:
                        raise ValueError(f"GC missing for classified rider {rider.get('rider_url')}; requires source review")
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
                        "gc_status": "present" if gc_row else "not_classified_" + status.lower(),
                    })
                if new_rows:
                    rows = [r for r in rows if not (int(r["year"]) == year and r["stage_url"] == url)] + new_rows
                    rows = unique_rows(rows, ("year", "stage_url", "rider_url"))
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
    parser.add_argument("--years", nargs="+", type=int, default=[2022, 2023, 2024, 2025, 2026])
    parser.add_argument("--only", choices=["all", "startlists", "profiles", "stages", "audit"], default="audit")
    parser.add_argument("--profile-limit", type=int, default=3,
                        help="Fetch at most this many new rider profiles (use 5 for testing)")
    parser.add_argument("--stage-limit", type=int, default=3,
                        help="Small-sample cap; raise only after live table validation")
    parser.add_argument("--refresh", action="store_true", help="Recheck existing startlists/profiles; retain originals in backups")
    parser.add_argument("--delay", type=float, default=5.0,
                        help="Seconds between requests; please be considerate")
    args = parser.parse_args()

    if args.only == "audit":
        from audit_tdf_riders import run
        run()
        return
    if args.delay < 5:
        parser.error("--delay must be at least 5 seconds")
    if args.profile_limit < 1 or args.stage_limit < 1:
        parser.error("sample limits must be positive")
    try:
        check_access()
    except Exception as exc:
        parser.exit(2, f"Collection blocked: {exc}\n")
    # Lazy import lets the local audit run without the scraper dependency.
    global Race, RaceStartlist, Rider, Stage
    from procyclingstats import Race, RaceStartlist, Rider, Stage

    OUT.mkdir(parents=True, exist_ok=True)
    years = sorted(set(args.years))
    if args.only in ("all", "startlists"):
        collect_startlists(years, args.delay, args.refresh)
    if args.only in ("all", "profiles"):
        collect_profiles(years, args.delay, args.profile_limit, args.refresh)
    if args.only in ("all", "stages"):
        collect_stage_results(years, args.delay, args.stage_limit)
    print("Output directory:", OUT.resolve())


if __name__ == "__main__":
    main()
