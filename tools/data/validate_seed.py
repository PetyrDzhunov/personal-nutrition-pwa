#!/usr/bin/env python3
"""Validate the generated food seed against the contract of src/lib/seed.ts.

Checks performed:
* manifest <-> foods.json consistency (version, sha256, byte size, counts);
* every food record: required/optional fields, types, non-negative numbers,
  non-empty names/source_ids, allowed source values;
* no duplicate (source, source_id); OFF barcodes unique and present;
* all rows of the pinned OFF pack are represented, all expected USDA datasets
  contribute, counts coherent with the manifest;
* Bulgarian alias coverage + absence of known false positives;
* sample lookups in memory (Bulgarian terms on USDA, real OFF barcodes).

This is the Python-side validation. ``tools/data/verify_seed.mjs`` repeats the
schema validation with the same Zod schema used by the app and queries the seed
through an in-memory SQLite database with FTS5.

Only the Python standard library is used.
"""

from __future__ import annotations

import argparse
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

ALLOWED_SOURCES = ("usda", "off")
REQUIRED_KEYS = [
    "source",
    "source_id",
    "barcode",
    "brand",
    "name",
    "name_original",
    "aliases",
    "category",
    "kcal_100g",
    "protein_100g",
    "carbs_100g",
    "fat_100g",
    "fiber_100g",
    "sugars_100g",
    "sodium_100g",
    "salt_100g",
    "source_license",
    "source_updated_at",
]
OPTIONAL_NUMERIC = [
    "protein_100g",
    "carbs_100g",
    "fat_100g",
    "fiber_100g",
    "sugars_100g",
    "sodium_100g",
    "salt_100g",
]
OPTIONAL_TEXT = ["barcode", "brand", "name_original", "aliases", "category"]
CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")
TOKEN_RE = re.compile(r"[a-z0-9]+")
REQUIRED_BG_TERMS = [
    "ябълка",
    "банан",
    "домат",
    "краставица",
    "пилешки гърди",
    "яйце",
    "мляко",
    "кисело мляко",
    "ориз",
    "овесени ядки",
    "хляб",
    "картоф",
    "спанак",
    "леща",
    "боб",
    "риба тон",
    "сирене",
    "кашкавал",
    "краве масло",
    "зехтин",
    "мед",
    "захар",
    "брашно",
    "макарони",
    "пица",
    "бургер",
    "салата",
    "супа",
]


def fail(message: str) -> None:
    raise SystemExit(f"VALIDATION FAILED: {message}")


def require(condition: bool, message: str) -> None:
    if not condition:
        fail(message)


def is_finite_number(value: object) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(float(value))
    )


def clean_text(value: object) -> str:
    return " ".join(str(value).replace("\u00a0", " ").split())


def tokens(text: str) -> list[str]:
    return TOKEN_RE.findall(clean_text(text).lower())


def validate_record(food: dict, index: int, lock: dict) -> None:
    where = f"foods[{index}] {food.get('source')}:{food.get('source_id')}"
    require(isinstance(food, dict), f"{where}: not an object")
    for key in REQUIRED_KEYS:
        require(key in food, f"{where}: missing key {key}")
    extra = set(food) - set(REQUIRED_KEYS)
    require(not extra, f"{where}: unexpected keys {sorted(extra)}")

    source = food["source"]
    require(source in ALLOWED_SOURCES, f"{where}: source must be one of {ALLOWED_SOURCES}")
    require(isinstance(food["source_id"], str) and food["source_id"] != "", f"{where}: source_id")
    require(isinstance(food["name"], str) and food["name"].strip() != "", f"{where}: name")
    require("\n" not in food["name"] and "\r" not in food["name"], f"{where}: newline in name")

    for key in OPTIONAL_TEXT:
        value = food[key]
        require(value is None or isinstance(value, str), f"{where}: {key} must be string/null")
        if isinstance(value, str):
            require(value.strip() != "", f"{where}: {key} must be null instead of empty string")

    require(is_finite_number(food["kcal_100g"]), f"{where}: kcal_100g must be a finite number")
    require(food["kcal_100g"] >= 0, f"{where}: kcal_100g negative")
    for key in OPTIONAL_NUMERIC:
        value = food[key]
        require(
            value is None or (is_finite_number(value) and value >= 0),
            f"{where}: {key} must be null or a non-negative finite number",
        )

    require(
        isinstance(food["source_license"], str) and food["source_license"].strip() != "",
        f"{where}: source_license",
    )
    require(
        isinstance(food["source_updated_at"], str) and food["source_updated_at"].strip() != "",
        f"{where}: source_updated_at",
    )

    if source == "off":
        require(food["barcode"] is not None, f"{where}: OFF record must have a barcode")
        require(food["barcode"] == food["source_id"], f"{where}: OFF barcode should equal source_id")
        require(
            food["source_license"] == lock["sources"]["off_bg"]["license"],
            f"{where}: unexpected OFF license",
        )
        require(
            food["source_updated_at"] == lock["sources"]["off_bg"]["source_updated_at"],
            f"{where}: unexpected OFF source_updated_at",
        )
        for key in ("sugars_100g", "sodium_100g", "salt_100g"):
            require(food[key] is None, f"{where}: OFF pack has no {key}; expected null")
    else:
        require(food["barcode"] is None, f"{where}: USDA record must not have a barcode")
        require(food["brand"] is None, f"{where}: USDA record must not have a brand")
        require(
            food["source_license"] == "CC0 1.0",
            f"{where}: unexpected USDA license {food['source_license']!r}",
        )
        usda_dates = {
            meta["source_updated_at"]
            for key, meta in lock["sources"].items()
            if key.startswith("usda_")
        }
        require(
            food["source_updated_at"] in usda_dates,
            f"{where}: unexpected USDA source_updated_at {food['source_updated_at']!r}",
        )


def validate_aliases(food: dict) -> None:
    aliases = food.get("aliases")
    if not aliases:
        return
    require(
        isinstance(aliases, str) and aliases == aliases.strip() and aliases != "",
        f"{food['source']}:{food['source_id']}: malformed aliases string",
    )
    if food["source"] == "usda":
        # USDA aliases are dictionary forms (no commas inside a form), joined
        # with ", ". OFF names/brands may legitimately contain commas.
        parts = [part.strip() for part in aliases.split(",")]
        require(all(parts), f"{food['source']}:{food['source_id']}: empty alias chunk")
        require(
            len(parts) == len({part.casefold() for part in parts}),
            f"{food['source']}:{food['source_id']}: duplicate alias",
        )


def validate_false_positives(foods: list[dict]) -> None:
    """Spot-check the riskiest generic Bulgarian terms against descriptions."""
    rules = {
        # alias -> (tokens that must be present in the USDA description)
        "ябълка": ({"apple", "apples"}, None),
        "краве масло": ({"butter"}, {"peanut", "almond", "cashew", "nut", "nuts", "cocoa", "apple", "pumpkin", "sunflower", "shea", "soy", "soybean"}),
        "сметана": ({"cream"}, {"ice", "substitute", "cheese", "puff", "crackers"}),
        "сол": ({"salt"}, None),
        "захар": ({"sugar", "sugars"}, {"substitute", "sweetsop"}),
        "мед": ({"honey"}, {"sausage"}),
        "вода": ({"water"}, None),
        "краставица": ({"cucumber", "cucumbers"}, {"pickle", "pickled", "pickles", "sea"}),
        "кашкавал": ({"cheese"}, None),
        "портокал": ({"orange", "oranges"}, None),
    }
    for food in foods:
        if food["source"] != "usda" or not food["aliases"]:
            continue
        alias_parts = {part.strip() for part in food["aliases"].split(",")}
        desc_tokens = tokens(food["name"])
        desc_set = set(desc_tokens)
        for alias, (required, forbidden) in rules.items():
            if alias not in alias_parts:
                continue
            require(
                bool(required & desc_set),
                f"false positive: alias '{alias}' on USDA description without {sorted(required)}: {food['name']!r}",
            )
            if forbidden:
                require(
                    not (forbidden & desc_set),
                    f"false positive: alias '{alias}' on excluded USDA description: {food['name']!r}",
                )
            if alias in ("сол", "захар", "мед", "вода", "портокал"):
                first_token = desc_tokens[0] if desc_tokens else ""
                expected = {
                    "сол": ("salt",),
                    "захар": ("sugar", "sugars"),
                    "мед": ("honey",),
                    "вода": ("water",),
                    "портокал": ("orange", "oranges"),
                }[alias]
                require(
                    first_token in expected or desc_tokens[:2] == ["beverages", expected[0]],
                    f"false positive: anchored alias '{alias}' on {food['name']!r}",
                )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", type=Path, default=OUT_DIR, help="Seed directory (default: public/seed)")
    args = parser.parse_args(argv)

    seed_dir: Path = args.dir
    foods_path = seed_dir / "foods.json"
    manifest_path = seed_dir / "manifest.json"
    require(foods_path.exists(), f"missing {foods_path}")
    require(manifest_path.exists(), f"missing {manifest_path}")

    with LOCK_PATH.open("r", encoding="utf-8") as handle:
        lock = json.load(handle)
    with TERMS_PATH.open("r", encoding="utf-8") as handle:
        terms_doc = json.load(handle)

    foods_bytes = foods_path.read_bytes()
    digest = hashlib.sha256(foods_bytes).hexdigest()
    try:
        payload = json.loads(foods_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        fail(f"foods.json is not valid UTF-8 JSON: {exc}")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    # --- top level shape (mirrors foodSeedSchema in src/lib/seed.ts) -------
    require(isinstance(payload, dict), "foods.json must be an object")
    require(set(payload) == {"version", "generated_at", "sources", "foods"}, f"top-level keys: {sorted(payload)}")
    require(isinstance(payload["version"], str) and payload["version"] != "", "version")
    require(isinstance(payload["generated_at"], str) and payload["generated_at"] != "", "generated_at")
    require(isinstance(payload["sources"], list), "sources must be an array")
    for source in payload["sources"]:
        require(isinstance(source, dict), "source entry must be an object")
        require(set(source) == {"key", "name", "license", "url", "updated_at"}, f"source keys: {sorted(source)}")
        for key in ("key", "name", "license", "url", "updated_at"):
            require(isinstance(source[key], str), f"source.{key} must be a string")
    require(isinstance(payload["foods"], list), "foods must be an array")

    # --- manifest consistency ----------------------------------------------
    require(manifest.get("foods_sha256") == digest, "manifest sha256 does not match foods.json")
    require(manifest.get("foods_bytes") == len(foods_bytes), "manifest byte size does not match foods.json")
    require(manifest.get("version") == payload["version"], "manifest version != foods version")
    require(manifest.get("generated_at") == payload["generated_at"], "manifest generated_at mismatch")
    require(payload["version"] == lock["seed_version"], "foods version != lock seed_version")
    require(payload["generated_at"] == lock["generated_at"], "foods generated_at != lock generated_at")
    require(len(payload["foods"]) == manifest.get("total_foods"), "manifest total_foods mismatch")
    require(len({source["key"] for source in payload["sources"]}) == len(payload["sources"]), "duplicate source key")

    foods: list[dict] = payload["foods"]
    seen: set[tuple[str, str]] = set()
    counts = {"usda": 0, "off": 0}
    off_barcodes: set[str] = set()
    usda_with_aliases = 0
    usda_with_cyrillic = 0
    off_with_cyrillic = 0
    for index, food in enumerate(foods):
        validate_record(food, index, lock)
        validate_aliases(food)
        key = (food["source"], food["source_id"])
        require(key not in seen, f"duplicate (source, source_id): {key}")
        seen.add(key)
        counts[food["source"]] += 1
        if food["source"] == "off":
            require(food["barcode"] not in off_barcodes, f"duplicate OFF barcode {food['barcode']}")
            off_barcodes.add(food["barcode"])
            if CYRILLIC_RE.search(food["name"]):
                off_with_cyrillic += 1
        else:
            if food["aliases"]:
                usda_with_aliases += 1
                if CYRILLIC_RE.search(food["aliases"]):
                    usda_with_cyrillic += 1

    require(counts == manifest.get("counts_by_source"), f"counts_by_source mismatch: {counts}")
    by_dataset = manifest.get("counts_by_dataset", {})
    require(isinstance(by_dataset, dict), "counts_by_dataset missing")
    usda_keys = [key for key in by_dataset if key.startswith("usda_")]
    require(set(usda_keys) == {"usda_foundation", "usda_sr_legacy", "usda_survey_fndds"}, f"usda datasets: {usda_keys}")
    require(sum(by_dataset[key] for key in usda_keys) == counts["usda"], "usda dataset counts do not add up")
    require(by_dataset.get("off_bg") == counts["off"], "off_bg count mismatch")
    for key in usda_keys:
        require(by_dataset[key] > 0, f"dataset {key} contributed no foods")

    # --- raw source completeness -------------------------------------------
    terms_count = len(terms_doc["terms"])
    require(terms_count >= 80, f"Bulgarian term dictionary too small: {terms_count}")
    require(usda_with_cyrillic >= 1000, f"too few USDA foods with Cyrillic aliases: {usda_with_cyrillic}")
    require(off_with_cyrillic >= 4000, f"too few OFF foods with Cyrillic names: {off_with_cyrillic}")

    off_meta = lock["sources"]["off_bg"]
    off_db = EXTRACT_DIR / off_meta["extract_dir"]
    require(off_db.exists(), f"missing raw OFF database {off_db}; run fetch_sources.py")
    connection = sqlite3.connect(f"{off_db.resolve().as_uri()}?mode=ro", uri=True)
    try:
        pack_rows = connection.execute("SELECT COUNT(*) FROM foods").fetchone()[0]
        pack_meta = {row[0]: row[1] for row in connection.execute("SELECT key, value FROM meta")}
    finally:
        connection.close()
    require(pack_rows == int(json.loads(pack_meta["row_counts"])["off"]), "OFF pack meta/count mismatch")
    require(
        counts["off"] == pack_rows,
        f"OFF seed count {counts['off']} != pack rows {pack_rows}; all valid pack rows must be included",
    )

    # --- Bulgarian terms coverage ------------------------------------------
    aliases_by_food = [food["aliases"] or "" for food in foods if food["source"] == "usda"]
    term_hits: dict[str, int] = {}
    for term in REQUIRED_BG_TERMS:
        hits = sum(1 for aliases in aliases_by_food if term in aliases)
        term_hits[term] = hits
        require(hits > 0, f"Bulgarian term '{term}' does not match any USDA food")

    validate_false_positives(foods)

    # --- sample lookups ----------------------------------------------------
    usda_by_alias = {
        "ябълка": lambda aliases: "ябълка" in aliases,
        "пилешки гърди": lambda aliases: "пилешки гърди" in aliases,
        "кисело мляко": lambda aliases: "кисело мляко" in aliases,
        "кашкавал": lambda aliases: "кашкавал" in aliases,
        "зехтин": lambda aliases: "зехтин" in aliases,
    }
    for label, predicate in usda_by_alias.items():
        found = [
            food["name"]
            for food in foods
            if food["source"] == "usda" and predicate(food["aliases"] or "")
        ]
        require(len(found) > 0, f"no USDA results for '{label}'")
        print(f"  query '{label}': {len(found)} USDA foods, e.g. {found[0]!r}")

    known_barcode = "0380021234577"
    matches = [food for food in foods if food["source"] == "off" and food["barcode"] == known_barcode]
    require(len(matches) == 1, f"expected exactly one OFF food with barcode {known_barcode}")
    require(CYRILLIC_RE.search(matches[0]["name"]), "sample OFF barcode should have a Cyrillic name")
    print(f"  query barcode {known_barcode}: {matches[0]['name']!r} ({matches[0]['kcal_100g']} kcal/100 g)")

    print()
    print("Python validation OK")
    print(f"  version:              {payload['version']}")
    print(f"  generated_at:         {payload['generated_at']}")
    print(f"  foods:                {len(foods):,} (usda={counts['usda']:,}, off={counts['off']:,})")
    print(f"  foods.json bytes:     {len(foods_bytes):,}")
    print(f"  foods.json sha256:    {digest}")
    print(f"  USDA bg aliases:      {usda_with_aliases:,} foods ({usda_with_cyrillic:,} with Cyrillic)")
    print(f"  OFF Cyrillic names:   {off_with_cyrillic:,} of {counts['off']:,}")
    print(f"  bg dictionary terms:  {terms_count}")
    print(f"  dataset counts:       {by_dataset}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
