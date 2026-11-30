"""Download men's Tour de France stage GPX files from Cyclingstage (2023–2026)."""

import argparse
import csv
import re
import time
from pathlib import Path
from urllib.parse import urljoin, urlparse
from xml.etree import ElementTree as ET

import requests
from bs4 import BeautifulSoup


def find_stage_links(html, page_url, year):
    soup = BeautifulSoup(html, "html.parser")
    links = {}

    for a in soup.select("a[href]"):
        url = urljoin(page_url, a["href"])
        path = urlparse(url).path.lower()
        if not path.endswith(".gpx"):
            continue
        if f"/tour-de-france/{year}/" not in path:
            continue

        match = re.search(r"stage-0*(\d{1,2})(?:\D|$)", Path(path).name)
        if match:
            stage = int(match.group(1))
            if 1 <= stage <= 21:
                links.setdefault(stage, url)

    return links


def is_valid_gpx(data):
    try:
        root = ET.fromstring(data)
        if root.tag.split("}")[-1].lower() != "gpx":
            return False
        return any(element.tag.split("}")[-1] in ("trkpt", "rtept")
                   for element in root.iter())
    except ET.ParseError:
        return False


def main():
    parser = argparse.ArgumentParser(description="Download Tour de France stage GPX files")
    parser.add_argument("--years", nargs="+", type=int, default=[2023, 2024, 2025, 2026])
    parser.add_argument("--output", type=Path, default=Path("data/routes"))
    parser.add_argument("--force", action="store_true", help="Download again even if files exist")
    args = parser.parse_args()

    args.output.mkdir(parents=True, exist_ok=True)
    rows = []
    session = requests.Session()
    session.headers.update({"User-Agent": "TourDeFranceStudentVisualization/1.0 (course data download)"})

    for year in args.years:
        page_url = f"https://www.cyclingstage.com/tour-de-france-{year}-gpx/"
        print(f"\n[{year}] Checking {page_url}")

        try:
            response = session.get(page_url, timeout=30)
            response.raise_for_status()
            links = find_stage_links(response.text, page_url, year)
        except requests.RequestException as exc:
            print(f"  Cannot load page: {exc}")
            continue

        print(f"  Found {len(links)} GPX links")
        missing = sorted(set(range(1, 22)) - set(links))
        if missing:
            print(f"  Links not found for stages: {missing}")

        year_dir = args.output / str(year)
        year_dir.mkdir(exist_ok=True)

        for stage, url in sorted(links.items()):
            file_path = year_dir / f"stage-{stage:02d}.gpx"

            if file_path.exists() and not args.force and is_valid_gpx(file_path.read_bytes()):
                print(f"  Stage {stage:02d}: already saved")
            else:
                try:
                    download = session.get(url, timeout=45)
                    download.raise_for_status()
                    if not is_valid_gpx(download.content):
                        raise ValueError("Response is not valid GPX track/route XML")
                    file_path.write_bytes(download.content)
                    print(f"  Stage {stage:02d}: saved")
                except (requests.RequestException, ValueError) as exc:
                    print(f"  Stage {stage:02d}: FAILED - {exc}")
                    continue
                time.sleep(1)  # Keep requests to the source site modest.

            rows.append({
                "year": year,
                "stage": stage,
                "file": file_path.relative_to(args.output).as_posix(),
                "source_url": url,
            })

    manifest = args.output / "manifest.csv"
    with manifest.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=["year", "stage", "file", "source_url"])
        writer.writeheader()
        writer.writerows(rows)
    print(f"\nSaved {len(rows)} valid GPX files. Manifest: {manifest}")


if __name__ == "__main__":
    main()
