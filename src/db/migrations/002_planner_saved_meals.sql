ALTER TABLE meal_plan_items ADD COLUMN saved_meal_id INTEGER REFERENCES saved_meals (id) ON DELETE SET NULL;

CREATE INDEX idx_meal_plan_items_saved_meal ON meal_plan_items (saved_meal_id);
