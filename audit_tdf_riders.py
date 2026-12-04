"""Offline audit and explicitly partial career exports; never requests PCS pages.

Run a small sample first:
  python3 audit_tdf_riders.py --limit 3 --out /tmp/tdf-rider-sample
Then run without arguments for all locally known riders. The existing CSVs and
profile JSON are read-only inputs. These exports are collection-layer evidence,
not processed visualization datasets or externally verified race results.
"""
import argparse
import csv
import hashlib
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

BASE = Path(__file__).resolve().parent
DATA = BASE / "data"
OUT = DATA / "riders"
HISTORY_COLUMNS = [
    "rider_url", "year", "rider_number", "rider_name_raw", "team_name",
    "team_url", "gc_rank", "gc_time_raw", "gc_total_seconds", "gc_gap_seconds",
    "result_type", "participation_evidence", "identity_match", "source_file",
    "source_row", "verification_status",
]


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def normalize(name):
    text = name.casefold().translate(str.maketrans({"ø": "o", "ł": "l", "æ": "ae", "œ": "oe", "đ": "d"}))
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    return " ".join(sorted(re.findall(r"[a-z0-9]+", text)))


def duplicates(rows, fields):
    counts = Counter(tuple(r.get(k, "") for k in fields) for r in rows)
    return [{"key": list(k), "count": v} for k, v in counts.items() if v > 1]


def save(path, value, columns=None):
    # Keep every distinct old output; reruns with identical bytes are no-ops.
    import io
    if columns:
        stream = io.StringIO(newline="")
        writer = csv.DictWriter(stream, fieldnames=columns)
        writer.writeheader()
        writer.writerows(value)
        content = stream.getvalue().encode("utf-8-sig")
    else:
        content = (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        previous = path.read_bytes()
        if previous == content:
            return
        archive = path.parent / "backups" / hashlib.sha256(previous).hexdigest()
        archive.mkdir(parents=True, exist_ok=True)
        (archive / path.name).write_bytes(previous)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_bytes(content)
    temp.replace(path)


def run(limit=None, out=OUT):
    inputs = [OUT / "pcs_startlists.csv", OUT / "rider_profiles.json", DATA / "raw/TDF_Riders_History.csv"]
    hashes = {str(p.relative_to(BASE)): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}
    startlists = read_csv(inputs[0])
    profiles = json.loads(inputs[1].read_text())
    history = read_csv(inputs[2])
    for fields in [("year", "rider_url"), ("year", "rider_number")]:
        if duplicates(startlists, fields):
            raise ValueError(f"Startlist duplicate identities: {fields}")
    if any(not r.get(k) for r in startlists for k in ("year", "rider_url", "rider_number")):
        raise ValueError("Missing startlist identity")

    roster = {(r["year"], r["rider_number"]): r for r in startlists}
    rider_ids = sorted({r["rider_url"] for r in startlists} | set(profiles))
    aliases = defaultdict(set)
    for r in startlists:
        aliases[normalize(r["rider_name"])].add(r["rider_url"])
    for url, r in profiles.items():
        aliases[normalize(r.get("name") or "")].add(url)
    # Bibliographic links are candidates, not an external identity verification.
    candidate_aliases = defaultdict(set)
    identity_reviews = []
    for i, row in enumerate(history, 2):
        entry = roster.get((row["Year"], row["Rider No."]))
        if entry:
            candidate_aliases[normalize(row["Rider"])].add(entry["rider_url"])
            if normalize(row["Rider"]) != normalize(entry["rider_name"]):
                identity_reviews.append({"source_row": i, "year": row["Year"], "bib": row["Rider No."], "raw_name": row["Rider"], "pcs_name": entry["rider_name"], "rider_url": entry["rider_url"], "status": "same_year_bib_candidate_needs_review"})

    wanted = set(rider_ids[:limit] if limit is not None else rider_ids)
    rows_by_key = {}
    unmatched = []
    conflicts = []
    for i, row in enumerate(history, 2):
        entry = roster.get((row["Year"], row["Rider No."]))
        name = normalize(row["Rider"])
        direct = aliases.get(name, set())
        candidates = direct | candidate_aliases.get(name, set())
        if entry:
            url = entry["rider_url"]
            if direct and direct != {url}:
                conflicts.append({"source_row": i, "reason": "name_bib_disagree"})
                continue
            match = "same_year_bib_and_normalized_name" if direct == {url} else "same_year_bib_candidate"
        elif len(candidates) == 1:
            url = next(iter(candidates))
            match = "unique_normalized_name_candidate" if direct else "propagated_bib_alias_candidate"
        else:
            unmatched.append({"source_row": i, "year": row["Year"], "rider_name": row["Rider"], "candidate_urls": sorted(candidates)})
            continue
        if url not in wanted:
            continue
        key = (url, int(row["Year"]))
        result = {
            "rider_url": url, "year": int(row["Year"]), "rider_number": row["Rider No."],
            "rider_name_raw": row["Rider"], "team_name": row["Team"],
            "team_url": entry["team_url"] if entry else "", "gc_rank": row["Rank"],
            "gc_time_raw": row["Times"],
            "gc_total_seconds": row["TotalSeconds"] if row["ResultType"] == "time" else "",
            "gc_gap_seconds": row["GapSeconds"] if row["ResultType"] == "time" else "",
            "result_type": row["ResultType"], "participation_evidence": "startlist_and_local_final_gc" if entry else "local_final_gc",
            "identity_match": match, "source_file": "data/raw/TDF_Riders_History.csv",
            "source_row": i, "verification_status": "local_source_only_not_pcs_revalidated",
        }
        if key in rows_by_key:
            conflicts.append({"source_row": i, "reason": "duplicate_rider_year", "rider_url": url, "year": key[1]})
            raise ValueError(f"Conflicting historical rider/year: {key}")
        rows_by_key[key] = result
    for i, entry in enumerate(startlists, 2):
        key = (entry["rider_url"], int(entry["year"]))
        if key[0] not in wanted or key in rows_by_key:
            continue
        row = dict.fromkeys(HISTORY_COLUMNS, "")
        row.update(rider_url=key[0], year=key[1], rider_number=entry["rider_number"], rider_name_raw=entry["rider_name"], team_name=entry["team_name"], team_url=entry["team_url"], participation_evidence="startlist_only_actual_start_unverified", identity_match="pcs_url_from_local_startlist", source_file="data/riders/pcs_startlists.csv", source_row=i, verification_status="local_source_only_no_gc_outcome_inferred")
        rows_by_key[key] = row
    records = sorted(rows_by_key.values(), key=lambda r: (r["rider_url"], r["year"]))
    by_rider = defaultdict(list)
    for row in records:
        by_rider[row["rider_url"]].append(row)
    careers = {}
    for url in sorted(wanted):
        observed = by_rider[url]
        careers[url] = {
            "rider_url": url, "profile": profiles.get(url),
            "collection_status": "partial_local_evidence_only",
            "pcs_career_status": "not_collected_access_restricted",
            "season_points_and_rankings": [],
            "complete_team_history": None,
            "observed_tdf_teams": [
                {"year": r["year"], "team_name": r["team_name"], "team_url": r["team_url"] or None, "scope": "tour_de_france_only", "source_file": r["source_file"], "source_row": r["source_row"], "identity_match": r["identity_match"]}
                for r in observed
            ],
            "tdf_history_years": [r["year"] for r in observed],
            "history_complete": False,
        }
    stage_file = OUT / "rider_stage_results.csv"
    stages = read_csv(stage_file) if stage_file.exists() else []
    stage_groups = Counter((r.get("year"), r.get("stage_number")) for r in stages)
    report = {
        "source_sha256": hashes,
        "remote_collection": {"records_collected": 0, "status": "blocked_by_pcs_robots", "checked_on": "2026-12-04", "policy_url": "https://www.procyclingstats.com/robots.txt", "denied_agent": "ChatGPT-User", "live_parser_validated": False},
        "startlists": {"rows": len(startlists), "unique_riders": len(rider_ids), "by_year": dict(Counter(r["year"] for r in startlists)), "duplicate_rider_year": duplicates(startlists, ("year", "rider_url")), "duplicate_bib_year": duplicates(startlists, ("year", "rider_number")), "blank_fields": dict(Counter(k for r in startlists for k, v in r.items() if not v)), "2022_team_sizes": dict(Counter(r["team_url"] for r in startlists if r["year"] == "2022")), "external_completeness_verified": False},
        "profiles": {"rows": len(profiles), "missing_profiles": sorted(set(rider_ids) - set(profiles)), "null_or_blank_fields": dict(Counter(k for r in profiles.values() for k, v in r.items() if v is None or v == ""))},
        "stages": {"file_exists": stage_file.exists(), "rows": len(stages), "missing_stage_keys": [[year, stage] for year in range(2022, 2027) for stage in range(1, 22) if (str(year), str(stage)) not in stage_groups], "gc_absence_status": "unknown_not_genuine_absence", "duplicates": duplicates(stages, ("year", "stage_number", "rider_url"))},
        "exports": {"riders": len(careers), "tdf_rows": len(records), "before_2022_rows": sum(r["year"] < 2022 for r in records), "years": sorted({r["year"] for r in records}), "rows_with_final_gc": sum(bool(r["gc_rank"]) for r in records), "startlist_only_rows": sum(not r["gc_rank"] for r in records), "identity_match_counts": dict(Counter(r["identity_match"] for r in records)), "pcs_season_points_rows": 0, "pcs_season_ranking_rows": 0},
        "identity_reviews": identity_reviews, "identity_conflicts": conflicts,
        "unmatched_historical_rows": unmatched,
        "limitations": ["No live PCS result/profile pages requested: robots restriction.", "A missing GC row is not evidence of DNF, DNS or disqualification.", "Bib and name-based history links are labelled candidates where not independently verified.", "Team observations are TdF-only, not complete season rosters.", "No historical year filter applied; source facts have not been independently corrected."],
    }
    save(out / "rider_career_history.json", {"schema_version": 1, "coverage": "partial_local_tdf_evidence", "riders": careers})
    save(out / "rider_tdf_history.csv", records, HISTORY_COLUMNS)
    save(out / "rider_collection_audit.json", report)
    assert hashes == {str(p.relative_to(BASE)): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}
    print(json.dumps({"startlists": len(startlists), "profiles": len(profiles), "missing_profiles": len(report["profiles"]["missing_profiles"]), "stage_rows": len(stages), "exports": report["exports"], "identity_review_rows": len(identity_reviews), "identity_conflicts": len(conflicts), "unmatched_historical_rows": len(unmatched), "out": str(out)}, ensure_ascii=False, indent=2))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be positive")
    run(args.limit, args.out)
