import { z } from "zod";
import { dbBatch, dbQuery, initializeDatabase } from "../db/client";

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

export const foodSeedSchema = z.object({
  version: z.string().min(1),
  generated_at: z.string().min(1),
  sources: z.array(seedSourceSchema),
  foods: z.array(seedFoodSchema),
});

export type SeedSource = z.infer<typeof seedSourceSchema>;
export type SeedFood = z.infer<typeof seedFoodSchema>;
export type FoodSeedFile = z.infer<typeof foodSeedSchema>;

export type SeedResult =
  | { status: "imported"; version: string; count: number }
  | { status: "skipped"; version: string; count: number }
  | { status: "missing"; version: null; count: 0 };

const SEED_URL = `${import.meta.env.BASE_URL}seed/foods.json`;
const CHUNK_SIZE = 120;

const UPSERT_FOOD_SQL = `
  INSERT INTO foods (
    source, source_id, barcode, brand, name, name_original, aliases, category,
    kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sugars_100g,
    sodium_100g, salt_100g, source_license, source_updated_at, is_verified
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  ON CONFLICT (source, source_id) DO UPDATE SET
    barcode = excluded.barcode,
    brand = excluded.brand,
    name = excluded.name,
    name_original = excluded.name_original,
    aliases = excluded.aliases,
    category = excluded.category,
    kcal_100g = excluded.kcal_100g,
    protein_100g = excluded.protein_100g,
    carbs_100g = excluded.carbs_100g,
    fat_100g = excluded.fat_100g,
    fiber_100g = excluded.fiber_100g,
    sugars_100g = excluded.sugars_100g,
    sodium_100g = excluded.sodium_100g,
    salt_100g = excluded.salt_100g,
    source_license = excluded.source_license,
    source_updated_at = excluded.source_updated_at,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
`;

export async function loadFoodSeedFile(): Promise<FoodSeedFile | null> {
  let response: Response;
  try {
    response = await fetch(SEED_URL, { cache: "no-cache" });
  } catch {
    return null;
  }
  if (!response.ok) {
    return null;
  }
  const parsed: unknown = await response.json();
  return foodSeedSchema.parse(parsed);
}

export async function ensureFoodSeed(): Promise<SeedResult> {
  await initializeDatabase();
  const seed = await loadFoodSeedFile();
  if (!seed) {
    return { status: "missing", version: null, count: 0 };
  }

  const existing = await dbQuery<{ key: string; value: string }>(
    "SELECT key, value FROM settings WHERE key IN ('food_seed_version', 'food_seed_food_count')",
  );
  const version = existing.find((row) => row.key === "food_seed_version")?.value;
  const count = await dbQuery<{ count: number }>(
    "SELECT COUNT(*) AS count FROM foods WHERE source IN ('usda', 'off')",
  );
  const seedFoodCount = Number(count[0]?.count ?? 0);
  if (version === seed.version && seedFoodCount >= seed.foods.length) {
    return { status: "skipped", version: seed.version, count: seedFoodCount };
  }

  for (let offset = 0; offset < seed.foods.length; offset += CHUNK_SIZE) {
    const chunk = seed.foods.slice(offset, offset + CHUNK_SIZE);
    await dbBatch(
      chunk.map((food) => ({
        sql: UPSERT_FOOD_SQL,
        params: [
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
        ],
      })),
    );
  }

  const importedAt = new Date().toISOString();
  const metadata = JSON.stringify({
    version: seed.version,
    generated_at: seed.generated_at,
    sources: seed.sources,
    imported_at: importedAt,
  });
  await dbBatch([
    {
      sql: "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      params: ["food_seed_version", seed.version, importedAt],
    },
    {
      sql: "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      params: ["food_seed_food_count", String(seed.foods.length), importedAt],
    },
    {
      sql: "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      params: ["food_seed_meta", metadata, importedAt],
    },
  ]);

  return { status: "imported", version: seed.version, count: seed.foods.length };
}
