"""Collect stage results and stage types (2022-2026) from Wikipedia.

    python3 scripts/build_results.py

Writes data/processed/stage_results.json. Text is from Wikipedia, licensed
CC BY-SA 4.0, so the app credits it wherever these results are shown. Each
winner is compared with TDF_Stages_History.csv and differences are printed.
"""
import csv
import json
import re
import time
import unicodedata
from datetime import date
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
YEARS = range(2022, 2027)
PAGES = ("Stage_1_to_Stage_11", "Stage_12_to_Stage_21")
TYPE_RE = re.compile(r"\|\s*(\d{1,2})\s*\|\|.*?(?:'''|\[\[)?(Flat stage|Hilly stage|Medium-mountain stage|Mountain stage|Individual time trial|Mountain time trial|Team time trial)", re.I)


def fetch(title):
    url = f"https://en.wikipedia.org/w/index.php?title={quote(title)}&action=raw"
    with urlopen(Request(url, headers={"User-Agent": "tdf-class-project"}), timeout=30) as response:
        return response.read().decode("utf-8")


def split_cells(body):
    """Split template arguments on "|", ignoring those inside {{...}} or [[...]]."""
    cells, current, depth = [], "", 0
    for token in re.split(r"(\{\{|\}\}|\[\[|\]\]|\|)", body):
        if token in ("{{", "[["):
            depth += 1
        elif token in ("}}", "]]"):
            depth -= 1
        if token == "|" and depth == 0:
            cells.append(current.strip())
            current = ""
        else:
            current += token
    return cells + [current.strip()]


def templates(text):
    """Yield the body of every outermost {{...}} in order."""
    depth, start = 0, 0
    for match in re.finditer(r"\{\{|\}\}", text):
        if match.group() == "{{":
            if depth == 0:
                start = match.end()
            depth += 1
        elif depth:
            depth -= 1
            if depth == 0:
                yield text[start:match.start()]


def rider_name(cell):
    link = re.search(r"\[\[([^\]]+)\]\]", cell)
    if link:
        name = link.group(1).split("|")[-1]
    else:  # e.g. {{flagathlete|Name|NOR}}; a team time trial row has only a team code
        athlete = re.search(r"\{\{\s*flag ?athlete\s*\|([^|}]+)", cell, re.I)
        if not athlete:
            return None
        name = athlete.group(1)
    return re.sub(r"\s*\([^)]*\)\s*$", "", name).strip()


def stage_tables(text):
    text = re.sub(r"<!--.*?-->|<ref[^>/]*/>|<ref[^>]*>.*?</ref>", "", text, flags=re.S)
    stage, rows = None, []
    for body in templates(text):
        cells = split_cells(body)
        kind = cells[0].lower().replace(" ", "")
        if kind == "cyclingresultstart":
            title = re.search(r"title\s*=\s*Stage\s+(\d+)\s+result", body, re.I)
            stage, rows = (int(title.group(1)) if title else None), []
        elif kind == "cyclingresultend" and stage:
            yield stage, rows
            stage = None
        elif kind == "cyclingresult" and stage and len(cells) > 3 and cells[1].isdigit():
            clock = cells[5] if len(cells) > 5 else ""
            clock = re.sub(r"\{\{[^}]*\}\}|'''|&nbsp;", " ", clock).strip()
            rows.append({"rank": int(cells[1]), "name": rider_name(cells[2]), "time": clock})


def stage_types(text):
    """Read the published stage-characteristics table from a Tour article."""
    found = {}
    for match in TYPE_RE.finditer(text):
        raw = match.group(2).lower()
        if "team time" in raw:
            kind = "TTT"
        elif "time trial" in raw:
            kind = "ITT"
        elif "mountain" in raw:
            kind = "Mountain"
        elif "hilly" in raw:
            kind = "Hilly"
        else:
            kind = "Flat"
        found[int(match.group(1))] = kind
    return found


def words(text):
    text = text.lower().translate(str.maketrans({"ø": "o", "ł": "l", "đ": "d", "æ": "ae", "ß": "ss"}))
    return set(re.findall(r"[a-z]+", unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()))


def known_winners():
    winners = {}
    with open(ROOT / "data/raw/TDF_Stages_History.csv", encoding="utf-8-sig") as file:
        for row in csv.DictReader(file):
            if row["Year"].isdigit() and int(row["Year"]) in YEARS and row["Start"] != "Transfert":
                name = re.sub(r"\s*\(.*$", "", row["Winner of stage"]).strip()
                winners.setdefault((int(row["Year"]), int(row["Stages"])), name)
    return winners


def main():
    stages = []
    for year in YEARS:
        found = {}
        types = stage_types(fetch(f"{year}_Tour_de_France"))
        for page in PAGES:
            title = f"{year}_Tour_de_France,_{page}"
            for stage, rows in stage_tables(fetch(title)):
                if rows and stage not in found:
                    found[stage] = {"year": year, "stage": stage, "stage_type": types.get(stage, "Unknown"),
                                    "url": f"https://en.wikipedia.org/wiki/{title}", "results": rows}
            time.sleep(1)
        stages += [found[s] for s in sorted(found)]
        print(f"{year}: {len(found)} stages")

    winners = known_winners()
    for stage in stages:
        key = (stage["year"], stage["stage"])
        first = stage["results"][0]
        if first["name"] is None:
            print(f"  {key}: team result, no riders (stage file winner: {winners.get(key)})")
        elif not (words(first["name"]) <= words(winners.get(key, "")) or words(winners.get(key, "")) <= words(first["name"])):
            print(f"  {key}: Wikipedia winner {first['name']!r} != stage file {winners.get(key)!r}")
    missing = sorted(set(winners) - {(s["year"], s["stage"]) for s in stages})
    if missing:
        print("  no table for:", missing)

    output = {"source": "Wikipedia", "license": "CC BY-SA 4.0",
              "collected": date.today().isoformat(), "stages": stages}
    target = ROOT / "data/processed/stage_results.json"
    target.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")))
    rows = [r for s in stages for r in s["results"]]
    print(f"{len(stages)} stages, {len(rows)} rows, {sum(r['name'] is None for r in rows)} without a rider")


if __name__ == "__main__":
    main()
