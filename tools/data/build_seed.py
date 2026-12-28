#!/usr/bin/env python3
"""Build the offline food seed for the Bulgarian nutrition PWA.

Reads the pinned raw exports from ``.cache/food-data/extracted`` (downloaded and
verified by ``fetch_sources.py``) and writes:

* ``public/seed/foods.json`` - the file loaded by ``src/lib/seed.ts``;
* ``public/seed/manifest.json`` - provenance, checksums, counts and licences.

Sources: USDA FoodData Central Foundation / SR Legacy / FNDDS (CC0 1.0) and the
Open Food Facts Bulgaria pack from kaltrak-db v26.12.03 (ODbL 1.0 / DbCL 1.0).

Only the Python standard library is used. The output is deterministic for a
given lock file and raw inputs (compact JSON, stable ordering, no timestamps
from the wall clock).
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import re
import sqlite3
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parents[1]
CACHE_DIR = ROOT_DIR / ".cache" / "food-data"
EXTRACT_DIR = CACHE_DIR / "extracted"
OUT_DIR = ROOT_DIR / "public" / "seed"
LOCK_PATH = SCRIPT_DIR / "sources.lock.json"
TERMS_PATH = SCRIPT_DIR / "bg_food_terms.json"

# field -> ordered Nutrient IDs (first available wins). Only kcal energy ids are
# listed; every id below is KCAL in the USDA nutrient table.
USDA_NUTRIENT_SCHEMES = {
    # Foundation / SR Legacy food_nutrient.nutrient_id uses the FDC Nutrient ID.
    "fdc": {
        "energy": ["1008", "2047", "2048"],
        "protein": ["1003"],
        "fat": ["1004"],
        "carbs": ["1005"],
        "fiber": ["1079"],
        "sugars": ["2000", "1063"],
        "sodium": ["1093"],
    },
    # FNDDS food_nutrient.nutrient_id uses the legacy nutrient number (208, 203,
    # ...), which is the ``nutrient_nbr`` column of nutrient.csv in that export.
    "legacy": {
        "energy": ["208", "957", "958"],
        "protein": ["203"],
        "fat": ["204"],
        "carbs": ["205"],
        "fiber": ["291"],
        "sugars": ["269", "269.3"],
        "sodium": ["307"],
    },
}

USDA_DATASETS = [
    {
        "key": "usda_foundation",
        "data_type": "foundation_food",
        "scheme": "fdc",
        "category_mode": "food_category",
    },
    {
        "key": "usda_sr_legacy",
        "data_type": "sr_legacy_food",
        "scheme": "fdc",
        "category_mode": "food_category",
    },
    {
        "key": "usda_survey_fndds",
        "data_type": "survey_fndds_food",
        "scheme": "legacy",
        "category_mode": "wweia",
    },
]

NUTRIENT_FIELDS = [
    "kcal_100g",
    "protein_100g",
    "carbs_100g",
    "fat_100g",
    "fiber_100g",
    "sugars_100g",
    "sodium_100g",
    "salt_100g",
]
OPTIONAL_TEXT_FIELDS = ["barcode", "brand", "name_original", "aliases", "category"]
TOKEN_RE = re.compile(r"[a-z0-9]+")
CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")


def load_json(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def clean_text(value: object) -> str:
    """Collapse all whitespace (including NBSP) and trim."""
    if value is None:
        return ""
    return " ".join(str(value).replace("\u00a0", " ").split())


def parse_number(value: object) -> float | None:
    if value is None:
        return None
    text = str(value).strip()
    if text == "":
        return None
    try:
        number = float(text)
    except ValueError:
        return None
    if not math.isfinite(number):
        return None
    return number


def has_cyrillic(text: str) -> bool:
    return bool(CYRILLIC_RE.search(text))


def read_csv_rows(path: Path):
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        yield from csv.DictReader(handle)


def compile_terms(terms_doc: dict) -> list[dict]:
    compiled: list[dict] = []
    for term in terms_doc["terms"]:
        bg = clean_text(term["bg"])
        if not bg:
            raise ValueError("Empty bg term in dictionary")
        forms: list[str] = [bg]
        for variant in term.get("variants", []):
            cleaned = clean_text(variant)
            if cleaned and cleaned not in forms:
                forms.append(cleaned)
        en_phrases = [
            [word for word in TOKEN_RE.findall(str(phrase).lower())]
            for phrase in term.get("en", [])
        ]
        starts = [
            [word for word in TOKEN_RE.findall(str(prefix).lower())]
            for prefix in term.get("start", [])
        ]
        excludes = set()
        for phrase in term.get("exclude", []):
            excludes.update(TOKEN_RE.findall(str(phrase).lower()))
        if not en_phrases and not starts:
            raise ValueError(f"Term '{bg}' has neither en nor start matcher")
        compiled.append(
            {
                "bg": bg,
                "forms": forms,
                "en_phrases": [p for p in en_phrases if p],
                "starts": [p for p in starts if p],
                "excludes": excludes,
            }
        )
    return compiled


def match_bulgarian_terms(description: str, compiled_terms: list[dict]) -> list[str]:
    """Return Bulgarian alias forms reasonably matching a USDA description.

    English words must match whole tokens (so "apple" never matches
    "pineapple"); optional ``start`` prefixes anchor risky generic words such as
    "salt", "sugar", "water", "honey" to the beginning of the description;
    optional ``exclude`` words veto a match.
    """
    lowered = clean_text(description).lower()
    token_list = TOKEN_RE.findall(lowered)
    token_set = set(token_list)
    matched: list[str] = []
    for entry in compiled_terms:
        if entry["excludes"] and token_set & entry["excludes"]:
            continue
        # A term hits when every configured constraint is satisfied: the
        # optional ``start`` prefix(es) AND the optional ``en`` phrase(s).
        hit = True
        if entry["starts"]:
            hit = any(token_list[: len(prefix)] == prefix for prefix in entry["starts"])
        if hit and entry["en_phrases"]:
            hit = any(all(word in token_set for word in phrase) for phrase in entry["en_phrases"])
        if hit:
            for form in entry["forms"]:
                if form not in matched:
                    matched.append(form)
    return matched


def validate_food_record(food: dict) -> None:
    if food["source"] not in ("usda", "off"):
        raise ValueError(f"Bad source: {food['source']!r}")
    if not isinstance(food["source_id"], str) or food["source_id"] == "":
        raise ValueError("source_id must be a non-empty string")
    if not isinstance(food["name"], str) or food["name"] == "":
        raise ValueError(f"name missing for {food['source']}:{food['source_id']}")
    for field in NUTRIENT_FIELDS:
        value = food.get(field)
        if field == "kcal_100g":
            if not isinstance(value, (int, float)) or isinstance(value, bool) or value < 0:
                raise ValueError(f"kcal_100g invalid for {food['source']}:{food['source_id']}")
            continue
        if value is not None and (
            not isinstance(value, (int, float)) or isinstance(value, bool) or value < 0
        ):
            raise ValueError(f"{field} invalid for {food['source']}:{food['source_id']}")
    for field in ("source_license", "source_updated_at"):
        if not isinstance(food[field], str) or food[field] == "":
            raise ValueError(f"{field} missing for {food['source']}:{food['source_id']}")
    for field in OPTIONAL_TEXT_FIELDS:
        value = food.get(field)
        if value is not None and not isinstance(value, str):
            raise ValueError(f"{field} must be a string or null")


def build_usda(
    lock: dict,
    compiled_terms: list[dict],
    stats: dict,
    counts_by_dataset: dict,
) -> list[dict]:
    records: list[dict] = []
    for dataset in USDA_DATASETS:
        source_key = dataset["key"]
        meta = lock["sources"][source_key]
        dataset_dir = EXTRACT_DIR / meta["extract_dir"]
        food_csv = dataset_dir / "food.csv"
        nutrient_csv = dataset_dir / "food_nutrient.csv"
        if not food_csv.exists() or not nutrient_csv.exists():
            raise FileNotFoundError(
                f"Missing extracted USDA files in {dataset_dir}. Run fetch_sources.py first."
            )

        foods: dict[str, dict] = {}
        for row in read_csv_rows(food_csv):
            if (row.get("data_type") or "").strip() != dataset["data_type"]:
                continue
            fdc_id = (row.get("fdc_id") or "").strip()
            description = clean_text(row.get("description"))
            if fdc_id and description:
                foods[fdc_id] = row

        if dataset["category_mode"] == "food_category":
            categories = {
                (row.get("id") or "").strip(): clean_text(row.get("description"))
                for row in read_csv_rows(dataset_dir / "food_category.csv")
            }

            def category_for(fdc_id: str) -> str | None:
                category_id = (foods[fdc_id].get("food_category_id") or "").strip()
                return categories.get(category_id) or None

        else:
            wweia_categories = {
                (row.get("wweia_food_category") or "").strip(): clean_text(
                    row.get("wweia_food_category_description")
                )
                for row in read_csv_rows(dataset_dir / "wweia_food_category.csv")
            }
            fndds_categories = {
                (row.get("fdc_id") or "").strip(): (row.get("wweia_category_number") or "").strip()
                for row in read_csv_rows(dataset_dir / "survey_fndds_food.csv")
            }

            def category_for(fdc_id: str) -> str | None:
                return wweia_categories.get(fndds_categories.get(fdc_id, "")) or None

        scheme = USDA_NUTRIENT_SCHEMES[dataset["scheme"]]
        wanted_ids = {nid for ids in scheme.values() for nid in ids}
        values: dict[str, dict[str, float]] = {}
        duplicate_nutrients = 0
        for row in read_csv_rows(nutrient_csv):
            fdc_id = (row.get("fdc_id") or "").strip()
            if fdc_id not in foods:
                continue
            nutrient_id = (row.get("nutrient_id") or "").strip()
            if nutrient_id not in wanted_ids:
                continue
            amount = parse_number(row.get("amount"))
            if amount is None:
                continue
            food_values = values.setdefault(fdc_id, {})
            if nutrient_id in food_values:
                duplicate_nutrients += 1
                continue  # first non-empty value wins; verified no duplicates upstream
            food_values[nutrient_id] = amount

        dataset_stats = {
            "rows_in_food_csv": len(foods),
            "included": 0,
            "skipped_without_energy": 0,
            "negative_values_ignored": 0,
            "duplicate_nutrient_rows": duplicate_nutrients,
            "with_bg_aliases": 0,
        }
        source_license = meta["license"]
        source_updated_at = meta["source_updated_at"]

        for fdc_id in sorted(foods, key=lambda value: (len(value), value)):
            description = clean_text(foods[fdc_id].get("description"))
            food_values = values.get(fdc_id, {})

            def pick(field: str) -> float | None:
                for nutrient_id in scheme[field]:
                    amount = food_values.get(nutrient_id)
                    if amount is not None:
                        return amount
                return None

            energy = pick("energy")
            if energy is None or energy < 0:
                dataset_stats["skipped_without_energy"] += 1
                continue

            def optional(field: str, digits: int = 2) -> float | None:
                amount = pick(field)
                if amount is None:
                    return None
                if amount < 0:
                    dataset_stats["negative_values_ignored"] += 1
                    return None
                return round(amount, digits)

            protein = optional("protein")
            fat = optional("fat")
            carbs = optional("carbs")
            fiber = optional("fiber")
            sugars = optional("sugars")
            sodium = optional("sodium")
            salt = round(sodium * 2.5 / 1000.0, 4) if sodium is not None else None

            aliases_list = match_bulgarian_terms(description, compiled_terms)
            if aliases_list:
                dataset_stats["with_bg_aliases"] += 1

            food = {
                "source": "usda",
                "source_id": fdc_id,
                "barcode": None,
                "brand": None,
                "name": description,
                "name_original": description,
                "aliases": ", ".join(aliases_list) if aliases_list else None,
                "category": category_for(fdc_id),
                "kcal_100g": round(energy, 2),
                "protein_100g": protein,
                "carbs_100g": carbs,
                "fat_100g": fat,
                "fiber_100g": fiber,
                "sugars_100g": sugars,
                "sodium_100g": sodium,
                "salt_100g": salt,
                "source_license": source_license,
                "source_updated_at": source_updated_at,
            }
            validate_food_record(food)
            records.append(food)
            dataset_stats["included"] += 1

        counts_by_dataset[source_key] = dataset_stats["included"]
        stats["datasets"][source_key] = dataset_stats
        print(
            f"[usda] {source_key}: {dataset_stats['included']} foods "
            f"({dataset_stats['skipped_without_energy']} without energy skipped, "
            f"{dataset_stats['with_bg_aliases']} with Bulgarian aliases)"
        )
    return records


def build_off(lock: dict, stats: dict, counts_by_dataset: dict) -> list[dict]:
    meta = lock["sources"]["off_bg"]
    db_path = EXTRACT_DIR / meta["extract_dir"]
    if not db_path.exists():
        raise FileNotFoundError(
            f"Missing extracted OFF database {db_path}. Run fetch_sources.py first."
        )

    connection = sqlite3.connect(f"{db_path.resolve().as_uri()}?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    try:
        meta_rows = {row["key"]: row["value"] for row in connection.execute("SELECT key, value FROM meta")}
        if meta_rows.get("pack") != "bg":
            raise ValueError(f"Unexpected kaltrak pack: {meta_rows.get('pack')!r}")
        if str(meta_rows.get("schema_version")) != "1":
            raise ValueError(f"Unexpected kaltrak schema_version: {meta_rows.get('schema_version')!r}")
        row_counts = json.loads(meta_rows.get("row_counts", "{}"))
        total_rows = connection.execute("SELECT COUNT(*) FROM foods").fetchone()[0]
        if int(row_counts.get("off", -1)) != total_rows:
            raise ValueError(
                f"kaltrak meta row_counts.off={row_counts.get('off')} != foods rows {total_rows}"
            )
        columns = {row["name"] for row in connection.execute("PRAGMA table_info(foods)")}
        required_columns = {
            "id",
            "source",
            "source_id",
            "name",
            "name_en",
            "lang",
            "brand",
            "barcode",
            "kcal",
            "protein",
            "fat",
            "carbs",
            "fibre",
        }
        missing = required_columns - columns
        if missing:
            raise ValueError(f"kaltrak foods table is missing columns: {sorted(missing)}")

        records: list[dict] = []
        dataset_stats = {
            "rows_in_pack": total_rows,
            "included": 0,
            "skipped_invalid": 0,
            "with_english_alias": 0,
            "with_cyrillic_name": 0,
        }
        source_license = meta["license"]
        source_updated_at = meta["source_updated_at"]

        query = (
            "SELECT id, source_id, name, name_en, lang, brand, barcode, "
            "kcal, protein, fat, carbs, fibre FROM foods ORDER BY id"
        )
        for row in connection.execute(query):
            source_id = clean_text(row["source_id"])
            barcode = clean_text(row["barcode"]) or source_id
            if not source_id:
                dataset_stats["skipped_invalid"] += 1
                continue

            raw_name = clean_text(row["name"])
            name_en = clean_text(row["name_en"])
            brand = clean_text(row["brand"]) or None

            # Display name: Bulgarian when either name field has Cyrillic,
            # otherwise the pack's original (country-selected) name.
            display_name = raw_name
            if not has_cyrillic(display_name) and name_en and has_cyrillic(name_en):
                display_name = name_en
            if not display_name:
                dataset_stats["skipped_invalid"] += 1
                continue

            kcal = parse_number(row["kcal"])
            protein = parse_number(row["protein"])
            fat = parse_number(row["fat"])
            carbs = parse_number(row["carbs"])
            fibre = parse_number(row["fibre"])
            numeric = [value for value in (kcal, protein, fat, carbs, fibre) if value is not None]
            if kcal is None or kcal < 0 or any(value < 0 for value in numeric):
                dataset_stats["skipped_invalid"] += 1
                continue

            aliases: list[str] = []

            def add_alias(value: str | None) -> None:
                if not value:
                    return
                if value.casefold() == display_name.casefold():
                    return
                if any(existing.casefold() == value.casefold() for existing in aliases):
                    return
                aliases.append(value)

            add_alias(name_en)
            add_alias(raw_name)
            add_alias(brand)

            food = {
                "source": "off",
                "source_id": source_id,
                "barcode": barcode or None,
                "brand": brand,
                "name": display_name,
                "name_original": raw_name,
                "aliases": ", ".join(aliases) if aliases else None,
                "category": None,
                "kcal_100g": kcal,
                "protein_100g": protein,
                "carbs_100g": carbs,
                "fat_100g": fat,
                "fiber_100g": fibre,
                "sugars_100g": None,
                "sodium_100g": None,
                "salt_100g": None,
                "source_license": source_license,
                "source_updated_at": source_updated_at,
            }
            validate_food_record(food)
            records.append(food)
            dataset_stats["included"] += 1
            if name_en and name_en.casefold() != display_name.casefold():
                dataset_stats["with_english_alias"] += 1
            if has_cyrillic(display_name):
                dataset_stats["with_cyrillic_name"] += 1
    finally:
        connection.close()

    counts_by_dataset["off_bg"] = dataset_stats["included"]
    stats["datasets"]["off_bg"] = dataset_stats
    print(
        f"[off] off_bg: {dataset_stats['included']} foods "
        f"({dataset_stats['with_cyrillic_name']} Cyrillic display names, "
        f"{dataset_stats['skipped_invalid']} invalid skipped)"
    )
    return records


def build_seed_sources(lock: dict) -> list[dict]:
    """Short source list embedded in foods.json (matches seedSourceSchema)."""
    entries: list[dict] = []
    for key, meta in lock["sources"].items():
        if key.startswith("usda_"):
            url = "https://fdc.nal.usda.gov/"
        else:
            url = "https://world.openfoodfacts.org"
        entries.append(
            {
                "key": key,
                "name": f"{meta['name']} ({meta['version']})" if "version" in meta else meta["name"],
                "license": meta["license"],
                "url": url,
                "updated_at": meta["source_updated_at"],
            }
        )
    return entries


def build_manifest(lock: dict, foods_bytes: bytes, counts_by_source: dict, counts_by_dataset: dict, stats: dict) -> dict:
    sources: list[dict] = []
    for key, meta in lock["sources"].items():
        entry = {
            "key": key,
            "name": meta["name"],
            "dataset": meta.get("dataset"),
            "version": meta["version"],
            "source_updated_at": meta["source_updated_at"],
            "license": meta["license"],
            "url": meta["url"],
            "bytes": meta["bytes"],
            "sha256": meta["sha256"],
        }
        if "page_url" in meta:
            entry["dataset_page"] = meta["page_url"]
        if "release_url" in meta:
            entry["release_url"] = meta["release_url"]
            entry["repo_url"] = meta.get("repo_url")
            entry["upstream_url"] = meta.get("upstream_url")
            entry["sqlite_sha256"] = meta["sqlite_sha256"]
            entry["sqlite_bytes"] = meta["sqlite_bytes"]
        sources.append(entry)

    return {
        "schema": 1,
        "version": lock["seed_version"],
        "generated_at": lock["generated_at"],
        "foods_file": "foods.json",
        "foods_bytes": len(foods_bytes),
        "foods_sha256": hashlib.sha256(foods_bytes).hexdigest(),
        "total_foods": sum(counts_by_source.values()),
        "counts_by_source": counts_by_source,
        "counts_by_dataset": counts_by_dataset,
        "sources": sources,
        "licenses": {
            "usda": "CC0 1.0 Universal (Public Domain Dedication)",
            "off": "Open Database License (ODbL) 1.0; individual contents under the Database Contents License (DbCL) 1.0",
        },
        "attribution": {
            "usda": "Contains data from USDA FoodData Central (https://fdc.nal.usda.gov/), public domain under CC0 1.0.",
            "off": "Contains data from Open Food Facts (https://world.openfoodfacts.org), available under the Open Database License (ODbL) 1.0. Individual contents under the Database Contents License (DbCL) 1.0.",
            "off_pack": "Bulgaria country pack from kaltrak-db v26.12.03 (https://github.com/mihai-stancu/kaltrak-db), built 2026-12-03.",
            "bulgarian_aliases": "Bulgarian search aliases for USDA descriptions are a hand-maintained dictionary in tools/data/bg_food_terms.json.",
        },
        "verification": {
            "usda": "USDA publishes no official checksums on its download page. Bytes and sha256 of each archive are pinned in tools/data/sources.lock.json; fetch_sources.py verifies size + sha256 and tests every zip entry CRC (zipfile.testzip).",
            "off": "kaltrak-db publishes sha256 digests in its release manifest. fetch_sources.py enforces the pinned zip sha256 and the inner bg.sqlite sha256/bytes.",
        },
        "build_stats": stats,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=OUT_DIR,
        help="Output directory (default: public/seed)",
    )
    args = parser.parse_args(argv)

    lock = load_json(LOCK_PATH)
    terms_doc = load_json(TERMS_PATH)
    compiled_terms = compile_terms(terms_doc)

    stats: dict = {"datasets": {}}
    counts_by_dataset: dict[str, int] = {}

    usda_records = build_usda(lock, compiled_terms, stats, counts_by_dataset)
    off_records = build_off(lock, stats, counts_by_dataset)
    foods = usda_records + off_records

    seen: set[tuple[str, str]] = set()
    for food in foods:
        key = (food["source"], food["source_id"])
        if key in seen:
            raise ValueError(f"Duplicate (source, source_id): {key}")
        seen.add(key)

    counts_by_source = {
        "usda": sum(1 for food in foods if food["source"] == "usda"),
        "off": sum(1 for food in foods if food["source"] == "off"),
    }
    if len(foods) != counts_by_source["usda"] + counts_by_source["off"]:
        raise ValueError("Unexpected source value in generated foods")

    payload = {
        "version": lock["seed_version"],
        "generated_at": lock["generated_at"],
        "sources": build_seed_sources(lock),
        "foods": foods,
    }
    foods_bytes = (
        json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
    ).encode("utf-8")
    manifest = build_manifest(lock, foods_bytes, counts_by_source, counts_by_dataset, stats)

    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "foods.json").write_bytes(foods_bytes)
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
        encoding="utf-8",
        newline="\n",
    )

    print()
    print(f"version:       {payload['version']}")
    print(f"generated_at:  {payload['generated_at']}")
    print(f"total foods:   {len(foods)} (usda={counts_by_source['usda']}, off={counts_by_source['off']})")
    print(f"foods.json:    {len(foods_bytes):,} bytes")
    print(f"sha256:        {manifest['foods_sha256']}")
    print(f"manifest:      {out_dir / 'manifest.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
