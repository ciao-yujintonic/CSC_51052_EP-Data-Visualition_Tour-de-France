"""Collect every finisher's time behind the winner, per edition.

Reads data/raw/TDF_Riders_History.csv and writes data/processed/gc_gaps.json:
{"2005": [0, 280, ...], ...}, seconds, sorted. Starts in 2005, the first edition
in data/riders/rider_tdf_history.csv. Run from the repository root:

    python3 scripts/build_gc_gaps.py
"""
import csv
import json
from collections import defaultdict

FIRST_YEAR = 2005

gaps = defaultdict(list)
with open("data/raw/TDF_Riders_History.csv", encoding="utf-8-sig") as file:
    for row in csv.DictReader(file):
        if int(row["Year"]) >= FIRST_YEAR and row["Rank"].isdigit() and row["GapSeconds"]:
            gaps[row["Year"]].append(int(float(row["GapSeconds"])))

with open("data/processed/gc_gaps.json", "w") as file:
    json.dump({year: sorted(values) for year, values in sorted(gaps.items())}, file, separators=(",", ":"))
print(f"{sum(map(len, gaps.values()))} finishers, {len(gaps)} editions")
