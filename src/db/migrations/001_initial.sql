CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  display_name TEXT,
  age_years INTEGER CHECK (age_years BETWEEN 14 AND 120),
  sex TEXT CHECK (sex IN ('female', 'male')),
  height_cm REAL CHECK (height_cm > 0),
  activity_level TEXT CHECK (activity_level IN ('sedentary', 'light', 'moderate', 'active', 'very_active')),
  goal_type TEXT CHECK (goal_type IN ('lose', 'maintain', 'gain')),
  target_weight_kg REAL CHECK (target_weight_kg > 0),
  weekly_rate_kg REAL CHECK (weekly_rate_kg >= 0 AND weekly_rate_kg <= 1),
  water_goal_ml INTEGER CHECK (water_goal_ml > 0),
  onboarding_complete INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_complete IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  effective_from TEXT NOT NULL UNIQUE,
  calories INTEGER NOT NULL CHECK (calories > 0 AND calories <= 10000),
  protein_g REAL NOT NULL CHECK (protein_g >= 0),
  carbs_g REAL NOT NULL CHECK (carbs_g >= 0),
  fat_g REAL NOT NULL CHECK (fat_g >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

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
  source_license TEXT,
  source_updated_at TEXT,
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (source, source_id)
);

CREATE INDEX idx_foods_barcode ON foods (barcode);
CREATE INDEX idx_foods_name ON foods (name COLLATE NOCASE);
CREATE INDEX idx_foods_brand ON foods (brand COLLATE NOCASE);

CREATE VIRTUAL TABLE foods_fts USING fts5(
  search_text,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER foods_ai AFTER INSERT ON foods BEGIN
  INSERT INTO foods_fts (rowid, search_text)
  VALUES (
    new.id,
    trim(COALESCE(new.name, '') || ' ' || COALESCE(new.brand, '') || ' ' || COALESCE(new.aliases, ''))
  );
END;

CREATE TRIGGER foods_ad AFTER DELETE ON foods BEGIN
  DELETE FROM foods_fts WHERE rowid = old.id;
END;

CREATE TRIGGER foods_au AFTER UPDATE OF name, brand, aliases ON foods BEGIN
  DELETE FROM foods_fts WHERE rowid = old.id;
  INSERT INTO foods_fts (rowid, search_text)
  VALUES (
    old.id,
    trim(COALESCE(new.name, '') || ' ' || COALESCE(new.brand, '') || ' ' || COALESCE(new.aliases, ''))
  );
END;

CREATE TABLE food_servings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  food_id INTEGER NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  grams REAL NOT NULL CHECK (grams > 0),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_food_servings_food ON food_servings (food_id, sort_order);

CREATE TABLE meal_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO meal_slots (id, key, name, sort_order) VALUES
  (1, 'breakfast', 'Закуска', 10),
  (2, 'lunch', 'Обяд', 20),
  (3, 'dinner', 'Вечеря', 30),
  (4, 'snack', 'Междинно', 40);

CREATE TABLE recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  servings_count REAL NOT NULL CHECK (servings_count > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE recipe_ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id INTEGER NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  food_id INTEGER REFERENCES foods (id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  grams REAL NOT NULL CHECK (grams > 0),
  kcal REAL NOT NULL CHECK (kcal >= 0),
  protein_g REAL NOT NULL DEFAULT 0,
  carbs_g REAL NOT NULL DEFAULT 0,
  fat_g REAL NOT NULL DEFAULT 0,
  fiber_g REAL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_recipe_ingredients_recipe ON recipe_ingredients (recipe_id, sort_order);

CREATE TABLE saved_meals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE saved_meal_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  saved_meal_id INTEGER NOT NULL REFERENCES saved_meals (id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('food', 'recipe')),
  food_id INTEGER REFERENCES foods (id) ON DELETE SET NULL,
  recipe_id INTEGER REFERENCES recipes (id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  servings REAL NOT NULL DEFAULT 1 CHECK (servings > 0),
  grams REAL CHECK (grams > 0),
  kcal REAL NOT NULL CHECK (kcal >= 0),
  protein_g REAL NOT NULL DEFAULT 0,
  carbs_g REAL NOT NULL DEFAULT 0,
  fat_g REAL NOT NULL DEFAULT 0,
  fiber_g REAL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_saved_meal_items_meal ON saved_meal_items (saved_meal_id, sort_order);

CREATE TABLE diary_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  meal_id INTEGER NOT NULL REFERENCES meal_slots (id),
  source_type TEXT NOT NULL CHECK (source_type IN ('food', 'recipe', 'saved_meal', 'quick_add')),
  source_id INTEGER,
  label TEXT NOT NULL,
  details TEXT,
  servings REAL NOT NULL DEFAULT 1 CHECK (servings > 0),
  grams REAL CHECK (grams > 0),
  kcal REAL NOT NULL CHECK (kcal >= 0),
  protein_g REAL NOT NULL DEFAULT 0,
  carbs_g REAL NOT NULL DEFAULT 0,
  fat_g REAL NOT NULL DEFAULT 0,
  fiber_g REAL,
  sugars_g REAL,
  sodium_mg REAL,
  logged_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_diary_date_meal ON diary_entries (date, meal_id);

CREATE TABLE weights (
  date TEXT PRIMARY KEY,
  weight_kg REAL NOT NULL CHECK (weight_kg > 0),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE measurements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('waist', 'hips', 'chest', 'neck', 'arm', 'thigh', 'calf')),
  value_cm REAL NOT NULL CHECK (value_cm > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (date, type)
);

CREATE INDEX idx_measurements_date ON measurements (date);

CREATE TABLE water_logs (
  date TEXT PRIMARY KEY,
  amount_ml INTEGER NOT NULL DEFAULT 0 CHECK (amount_ml >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE meal_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  start_date TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE meal_plan_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id INTEGER NOT NULL REFERENCES meal_plans (id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  meal_id INTEGER NOT NULL REFERENCES meal_slots (id),
  recipe_id INTEGER REFERENCES recipes (id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  servings REAL NOT NULL DEFAULT 1 CHECK (servings > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_meal_plan_items_plan_date ON meal_plan_items (plan_id, date, meal_id);

CREATE TABLE grocery_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id INTEGER NOT NULL REFERENCES meal_plans (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity REAL,
  unit TEXT,
  checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_grocery_items_plan ON grocery_items (plan_id);
