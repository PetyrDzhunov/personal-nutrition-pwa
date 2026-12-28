#!/usr/bin/env node
/**
 * Verify public/seed/foods.json against the same Zod schema the PWA uses
 * (src/lib/seed.ts - kept in sync below because that file is a Vite module),
 * check the manifest, load the seed into an in-memory SQLite database with the
 * app's FTS5 trigger, and run real search/barcode queries.
 *
 * Usage: node tools/data/verify_seed.mjs [--dir public/seed]
 */
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..", "..");

const dirArgIndex = process.argv.indexOf("--dir");
const seedDir = dirArgIndex >= 0 && process.argv[dirArgIndex + 1]
  ? path.resolve(process.argv[dirArgIndex + 1])
  : path.join(repoRoot, "public", "seed");

function fail(message) {
  console.error(`VALIDATION FAILED: ${message}`);
  process.exit(1);
}

function require(condition, message) {
  if (!condition) fail(message);
}

// --- schema mirrored from src/lib/seed.ts (do not edit src/) ---------------
const seedFoodSchema = z.object({
  source: z.enum(["usda", "off"]),
  source_id: z.string().min(1),
  barcode: z.string().nullish(),
  brand: z.string().nullish(),
  name: z.string().min(1),
  name_original: z.string().nullish(),
  aliases: z.string().nullish(),
  category: z.string().nullish(),
  kcal_100g: z.number().min(0),
  protein_100g: z.number().min(0).nullish(),
  carbs_100g: z.number().min(0).nullish(),
  fat_100g: z.number().min(0).nullish(),
  fiber_100g: z.number().min(0).nullish(),
  sugars_100g: z.number().min(0).nullish(),
  sodium_100g: z.number().min(0).nullish(),
  salt_100g: z.number().min(0).nullish(),
  source_license: z.string().min(1),
  source_updated_at: z.string().min(1),
});

const seedSourceSchema = z.object({
  key: z.string(),
  name: z.string(),
  license: z.string(),
  url: z.string(),
  updated_at: z.string(),
});

const foodSeedSchema = z.object({
  version: z.string().min(1),
  generated_at: z.string().min(1),
  sources: z.array(seedSourceSchema),
  foods: z.array(seedFoodSchema),
});

// --- load files ------------------------------------------------------------
const foodsPath = path.join(seedDir, "foods.json");
const manifestPath = path.join(seedDir, "manifest.json");
require(existsSync(foodsPath), `missing ${foodsPath}`);
require(existsSync(manifestPath), `missing ${manifestPath}`);

const foodsBytes = readFileSync(foodsPath);
let parsedJson;
try {
  parsedJson = JSON.parse(foodsBytes.toString("utf8"));
} catch (error) {
  fail(`foods.json is not valid JSON: ${error.message}`);
}

const parsed = foodSeedSchema.safeParse(parsedJson);
if (!parsed.success) {
  fail(`Zod validation of foods.json failed:\n${JSON.stringify(parsed.error.issues.slice(0, 20), null, 2)}`);
}
const seed = parsed.data;
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

// --- manifest / shape checks ----------------------------------------------
const sha256 = createHash("sha256").update(foodsBytes).digest("hex");
require(manifest.foods_sha256 === sha256, "manifest.foods_sha256 mismatch");
require(manifest.foods_bytes === foodsBytes.length, "manifest.foods_bytes mismatch");
require(manifest.version === seed.version, "manifest.version != foods.version");
require(manifest.generated_at === seed.generated_at, "manifest.generated_at != foods.generated_at");
require(manifest.total_foods === seed.foods.length, "manifest.total_foods mismatch");
require(seed.foods.length === 21611, `expected 21611 foods, got ${seed.foods.length}`);

const allowedKeys = new Set(Object.keys(seedFoodSchema.shape));
const counts = { usda: 0, off: 0 };
const seenSourceIds = new Set();
const offBarcodes = new Set();
const usdaAliases = [];
const usdaAppleAlias = [];
let usdaWithCyrillicAliases = 0;
let offWithCyrillicNames = 0;
const cyrillic = /[\u0400-\u04FF]/u;

for (const [index, food] of seed.foods.entries()) {
  for (const key of Object.keys(food)) {
    require(allowedKeys.has(key), `foods[${index}] unexpected key ${key}`);
  }
  const rawFood = parsedJson.foods[index];
  require(Object.keys(rawFood).length === allowedKeys.size, `foods[${index}] is missing a nullable key`);
  const uniqueKey = `${food.source}:${food.source_id}`;
  require(!seenSourceIds.has(uniqueKey), `duplicate (source, source_id): ${uniqueKey}`);
  seenSourceIds.add(uniqueKey);
  counts[food.source] += 1;
  if (food.source === "off") {
    require(typeof food.barcode === "string" && food.barcode.length > 0, `OFF food without barcode: ${uniqueKey}`);
    require(food.barcode === food.source_id, `OFF barcode != source_id: ${uniqueKey}`);
    require(!offBarcodes.has(food.barcode), `duplicate OFF barcode ${food.barcode}`);
    offBarcodes.add(food.barcode);
    if (cyrillic.test(food.name)) offWithCyrillicNames += 1;
  } else {
    require(food.barcode == null, `USDA food with barcode: ${uniqueKey}`);
    require(food.brand == null, `USDA food with brand: ${uniqueKey}`);
    if (food.aliases) {
      usdaAliases.push(food);
      usdaWithCyrillicAliases += 1;
      if (food.aliases.split(", ").includes("ябълка")) usdaAppleAlias.push(food.name);
    }
  }
}
require(counts.usda === manifest.counts_by_source.usda, "usda count mismatch");
require(counts.off === manifest.counts_by_source.off, "off count mismatch");
require(counts.off === 8010, `expected all 8010 OFF BG products, got ${counts.off}`);
require(offBarcodes.size === counts.off, "OFF barcodes not unique");
require(usdaWithCyrillicAliases >= 1000, `too few USDA foods with Cyrillic aliases: ${usdaWithCyrillicAliases}`);
require(offWithCyrillicNames >= 4000, `too few OFF foods with Cyrillic names: ${offWithCyrillicNames}`);
require(manifest.counts_by_dataset.usda_foundation > 0, "Foundation contributed no foods");
require(manifest.counts_by_dataset.usda_sr_legacy > 0, "SR Legacy contributed no foods");
require(manifest.counts_by_dataset.usda_survey_fndds > 0, "FNDDS contributed no foods");
require(
  manifest.counts_by_dataset.usda_foundation +
    manifest.counts_by_dataset.usda_sr_legacy +
    manifest.counts_by_dataset.usda_survey_fndds ===
    counts.usda,
  "USDA dataset counts do not add up",
);

// --- real SQLite + FTS5 queries (same shape/trigger as the app) ------------
const db = new DatabaseSync(":memory:");
db.exec(`
  CREATE TABLE foods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL CHECK (source IN ('usda', 'off', 'user')),
    source_id TEXT,
    barcode TEXT,
    brand TEXT,
    name TEXT NOT NULL,
    name_original TEXT,
    aliases TEXT,
    category TEXT,
    kcal_100g REAL NOT NULL CHECK (kcal_100g >= 0),
    protein_100g REAL CHECK (protein_100g >= 0),
    carbs_100g REAL CHECK (carbs_100g >= 0),
    fat_100g REAL CHECK (fat_100g >= 0),
    fiber_100g REAL CHECK (fiber_100g >= 0),
    sugars_100g REAL CHECK (sugars_100g >= 0),
    sodium_100g REAL CHECK (sodium_100g >= 0),
    salt_100g REAL CHECK (salt_100g >= 0),
    source_license TEXT NOT NULL,
    source_updated_at TEXT NOT NULL,
    is_verified INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1))
  );
  CREATE VIRTUAL TABLE foods_fts USING fts5(search_text, tokenize = 'unicode61 remove_diacritics 2');
  CREATE TRIGGER foods_ai AFTER INSERT ON foods BEGIN
    INSERT INTO foods_fts (rowid, search_text)
    VALUES (
      new.id,
      trim(COALESCE(new.name, '') || ' ' || COALESCE(new.brand, '') || ' ' || COALESCE(new.aliases, ''))
    );
  END;
`);
const insert = db.prepare(`
  INSERT INTO foods (
    source, source_id, barcode, brand, name, name_original, aliases, category,
    kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sugars_100g,
    sodium_100g, salt_100g, source_license, source_updated_at, is_verified
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
`);
db.exec("BEGIN");
for (const food of seed.foods) {
  insert.run(
    food.source,
    food.source_id,
    food.barcode ?? null,
    food.brand ?? null,
    food.name,
    food.name_original ?? null,
    food.aliases ?? null,
    food.category ?? null,
    food.kcal_100g,
    food.protein_100g ?? null,
    food.carbs_100g ?? null,
    food.fat_100g ?? null,
    food.fiber_100g ?? null,
    food.sugars_100g ?? null,
    food.sodium_100g ?? null,
    food.salt_100g ?? null,
    food.source_license,
    food.source_updated_at,
  );
}
db.exec("COMMIT");
const dbCount = db.prepare("SELECT COUNT(*) AS count FROM foods").get().count;
require(dbCount === seed.foods.length, "in-memory SQLite row count mismatch");

function ftsQuery(term, limit = 40) {
  const tokens = (term.toLocaleLowerCase("bg-BG").match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 8);
  const query = tokens.map((token) => `"${token.replaceAll('"', '""')}"*`).join(" AND ");
  return db
    .prepare(
      `SELECT f.source, f.name, f.brand, f.aliases, f.kcal_100g
       FROM foods_fts JOIN foods f ON f.id = foods_fts.rowid
       WHERE foods_fts MATCH ? ORDER BY bm25(foods_fts), f.id LIMIT ?`,
    )
    .all(query, limit);
}

const bgChecks = [
  ["ябълка", "usda"],
  ["пилешки гърди", "usda"],
  ["кисело мляко", "usda"],
  ["кашкавал", "usda"],
  ["зехтин", "usda"],
  ["домат", "usda"],
  ["сирене", "usda"],
  ["хляб", "usda"],
  ["ориз", "usda"],
  ["овесени ядки", "usda"],
  ["мед", "usda"],
  ["захар", "usda"],
  ["брашно", "usda"],
  ["макарони", "usda"],
  ["пица", "usda"],
  ["бургер", "usda"],
  ["салата", "usda"],
  ["супа", "usda"],
];
console.log("FTS5 searches (Bulgarian -> USDA):");
for (const [term, expectedSource] of bgChecks) {
  const rows = ftsQuery(term);
  const hit = rows.find((row) => row.source === expectedSource);
  require(Boolean(hit), `FTS query '${term}' returned no ${expectedSource} result`);
  require(cyrillic.test(term), "expected Cyrillic query");
  console.log(`  '${term}': ${rows.length} hits (top 40), e.g. [${hit.source}] ${hit.name}`);
}

// Apple alias must not leak to pineapple / unrelated beverages.
const appleHits = ftsQuery("ябълка");
require(
  appleHits.every((row) => !/pineapple/i.test(row.name)),
  "FTS query 'ябълка' matched a pineapple product",
);
require(usdaAppleAlias.length > 0, "no USDA food has the 'ябълка' alias");
for (const name of usdaAppleAlias) {
  require(/\bapple(s)?\b/i.test(name), `apple alias on non-apple USDA food: ${name}`);
}

// Barcode lookups (real OFF BG barcode + brand search).
const knownBarcode = "0380021234577";
const byBarcode = db
  .prepare("SELECT source, source_id, barcode, name, kcal_100g FROM foods WHERE barcode = ?")
  .all(knownBarcode);
require(byBarcode.length === 1, `expected one OFF food for barcode ${knownBarcode}`);
require(byBarcode[0].source === "off", "barcode lookup did not return OFF food");
require(cyrillic.test(byBarcode[0].name), "barcode lookup name is not Cyrillic");
console.log(
  `Barcode lookup ${knownBarcode}: [${byBarcode[0].source}] ${byBarcode[0].name} (${byBarcode[0].kcal_100g} kcal/100 g)`,
);
const offBarcodeRows = db
  .prepare("SELECT COUNT(*) AS count FROM foods WHERE source = 'off' AND barcode = source_id")
  .get().count;
require(offBarcodeRows === 8010, `expected 8010 searchable OFF barcodes, got ${offBarcodeRows}`);

console.log("");
console.log("Node/Zod validation OK");
console.log(`  foods.json bytes:    ${foodsBytes.length}`);
console.log(`  foods.json sha256:   ${sha256}`);
console.log(`  total foods:         ${seed.foods.length} (usda=${counts.usda}, off=${counts.off})`);
console.log(`  USDA bg aliases:     ${usdaWithCyrillicAliases}`);
console.log(`  OFF Cyrillic names:  ${offWithCyrillicNames}`);
console.log(`  FTS5 + barcode SQL:  OK (in-memory SQLite)`);
db.close();
