#!/usr/bin/env python3
"""Download and verify the pinned food data sources.

Everything is controlled by ``tools/data/sources.lock.json``:

* USDA FoodData Central: Foundation CSV 2025-12-18, SR Legacy CSV 2018-04,
  Survey/FNDDS CSV 2024-10-31 (CC0 1.0). USDA does not publish checksums on its
  download page, so the lock pins the archive byte size and sha256 observed at
  first download (trust-on-first-use); every run re-verifies size + sha256 and
  checks all zip member CRCs via ``zipfile.testzip``.
* Open Food Facts Bulgaria pack from kaltrak-db v26.12.03 (ODbL 1.0 / DbCL 1.0).
  kaltrak-db publishes sha256 digests; the zip sha256 is mandatory and the
  extracted SQLite file is verified too.

Raw files go to ``.cache/food-data/`` (ignored by git).

Usage:
    python tools/data/fetch_sources.py
    python tools/data/fetch_sources.py --force
    python tools/data/fetch_sources.py --source off_bg
    python tools/data/fetch_sources.py --insecure-tls   # last resort, hash still enforced

Only the Python standard library is used.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import ssl
import sys
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
CACHE_DIR = ROOT_DIR / ".cache" / "food-data"
EXTRACT_DIR = CACHE_DIR / "extracted"
LOCK_PATH = SCRIPT_DIR / "sources.lock.json"
USER_AGENT = "myfitnesspal-bg-food-etl/1.0 (personal nutrition PWA; pinned dataset download)"
CHUNK_SIZE = 1 << 20

REQUIRED_FILES = {
    "usda_foundation": ["food.csv", "food_nutrient.csv", "nutrient.csv", "food_category.csv"],
    "usda_sr_legacy": ["food.csv", "food_nutrient.csv", "nutrient.csv", "food_category.csv"],
    "usda_survey_fndds": [
        "food.csv",
        "food_nutrient.csv",
        "nutrient.csv",
        "wweia_food_category.csv",
        "survey_fndds_food.csv",
    ],
}


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(CHUNK_SIZE)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def load_lock() -> dict:
    with LOCK_PATH.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def download_file(url: str, destination: Path, allow_insecure_tls: bool) -> None:
    part = destination.with_name(destination.name + ".part")

    def fetch(context: ssl.SSLContext | None) -> None:
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(request, timeout=300, context=context) as response:
            with part.open("wb") as handle:
                while True:
                    chunk = response.read(CHUNK_SIZE)
                    if not chunk:
                        break
                    handle.write(chunk)

    try:
        fetch(None)
    except (ssl.SSLError, urllib.error.URLError) as exc:
        if not allow_insecure_tls:
            print(
                f"ERROR: verified TLS download failed for {url}: {exc}\n"
                "If the local clock or CA store is the problem, retry with --insecure-tls "
                "(the pinned sha256 is still enforced).",
                file=sys.stderr,
            )
            raise
        print(
            "WARNING: TLS certificate verification failed; retrying with an unverified "
            "context. The downloaded file is still checked against the pinned sha256.",
            file=sys.stderr,
        )
        fetch(ssl._create_unverified_context())

    actual_size = part.stat().st_size
    actual_sha = sha256_file(part)
    if actual_size != expected_size(destination) or actual_sha != expected_sha(destination):
        part.unlink(missing_ok=True)
        raise SystemExit(
            f"ERROR: checksum/size mismatch for {url}: got {actual_size} bytes "
            f"sha256={actual_sha}"
        )
    os.replace(part, destination)


_EXPECTED: dict[str, tuple[int, str]] = {}


def expected_size(destination: Path) -> int:
    return _EXPECTED[destination.name][0]


def expected_sha(destination: Path) -> str:
    return _EXPECTED[destination.name][1]


def safe_extract(archive: zipfile.ZipFile, destination: Path) -> None:
    destination.mkdir(parents=True, exist_ok=True)
    root = destination.resolve()
    for member in archive.infolist():
        if member.is_dir():
            continue
        target = (destination / member.filename).resolve()
        if target != root and root not in target.parents:
            raise SystemExit(f"ERROR: unsafe path in archive: {member.filename!r}")
        target.parent.mkdir(parents=True, exist_ok=True)
        with archive.open(member) as source, target.open("wb") as handle:
            shutil.copyfileobj(source, handle)


def fetch_one(key: str, meta: dict, allow_insecure_tls: bool, force: bool) -> None:
    archive = CACHE_DIR / meta["archive"]
    _EXPECTED[archive.name] = (meta["bytes"], meta["sha256"])

    if archive.exists() and not force:
        size = archive.stat().st_size
        digest = sha256_file(archive)
        if size == meta["bytes"] and digest == meta["sha256"]:
            print(f"[ok] {key}: cached {meta['archive']} ({size:,} bytes, sha256 {digest[:16]}...)")
        else:
            print(f"[re-download] {key}: cached file failed size/sha256 check")
            download_file(meta["url"], archive, allow_insecure_tls)
    else:
        print(f"[download] {key}: {meta['url']}")
        download_file(meta["url"], archive, allow_insecure_tls)

    # Re-verify the file that will actually be used (cached or freshly downloaded).
    size = archive.stat().st_size
    digest = sha256_file(archive)
    if size != meta["bytes"] or digest != meta["sha256"]:
        raise SystemExit(
            f"ERROR: {key}: archive verification failed (size={size}, sha256={digest})"
        )

    try:
        with zipfile.ZipFile(archive) as zf:
            bad_member = zf.testzip()
            if bad_member is not None:
                raise SystemExit(f"ERROR: {key}: CRC check failed for {bad_member!r}")
            names = zf.namelist()
            if key == "off_bg":
                if meta["extract_dir"] not in names:
                    raise SystemExit(
                        f"ERROR: {key}: expected {meta['extract_dir']!r} inside {meta['archive']}"
                    )
                target = EXTRACT_DIR / meta["extract_dir"]
                if target.exists():
                    target.unlink()
            else:
                expected_root = meta["extract_dir"] + "/"
                if not any(name.startswith(expected_root) for name in names):
                    raise SystemExit(
                        f"ERROR: {key}: expected folder {expected_root!r} inside {meta['archive']}"
                    )
                target = EXTRACT_DIR / meta["extract_dir"]
                if target.exists():
                    shutil.rmtree(target)
            safe_extract(zf, EXTRACT_DIR)
            print(f"[zip] {key}: CRC OK for {len(names)} entries; extracted to {target.relative_to(ROOT_DIR)}")
    except zipfile.BadZipFile as exc:
        raise SystemExit(f"ERROR: {key}: bad zip archive: {exc}") from exc

    extracted = EXTRACT_DIR / meta["extract_dir"]
    if key == "off_bg":
        sqlite_size = extracted.stat().st_size
        sqlite_sha = sha256_file(extracted)
        if sqlite_size != meta["sqlite_bytes"] or sqlite_sha != meta["sqlite_sha256"]:
            raise SystemExit(
                f"ERROR: {key}: extracted SQLite verification failed "
                f"(size={sqlite_size}, sha256={sqlite_sha})"
            )
        print(
            f"[sqlite] {key}: bg.sqlite {sqlite_size:,} bytes, sha256 {sqlite_sha[:16]}... OK"
        )
    else:
        missing = [
            name for name in REQUIRED_FILES[key] if not (extracted / name).exists()
        ]
        if missing:
            raise SystemExit(f"ERROR: {key}: missing expected files after extract: {missing}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="Re-download even if cached copy is valid")
    parser.add_argument(
        "--source",
        action="append",
        default=None,
        help="Only fetch this lock key (repeatable). Default: all sources.",
    )
    parser.add_argument(
        "--insecure-tls",
        action="store_true",
        help="Allow an unverified TLS context (sha256 is still enforced). Also via ALLOW_INSECURE_TLS=1.",
    )
    args = parser.parse_args(argv)

    lock = load_lock()
    sources = lock["sources"]
    selected = args.source or list(sources)
    unknown = [key for key in selected if key not in sources]
    if unknown:
        raise SystemExit(f"ERROR: unknown source key(s): {unknown}. Known: {list(sources)}")

    allow_insecure = args.insecure_tls or os.environ.get("ALLOW_INSECURE_TLS") == "1"
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    EXTRACT_DIR.mkdir(parents=True, exist_ok=True)

    for key in selected:
        fetch_one(key, sources[key], allow_insecure, args.force)

    print()
    print("All selected sources are downloaded and verified.")
    print(f"Raw data directory: {CACHE_DIR.relative_to(ROOT_DIR)} (ignored by git)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
