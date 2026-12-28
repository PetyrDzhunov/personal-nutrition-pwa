import { describe, expect, it } from "vitest";
import {
  calculateBmr,
  calculateCalorieTarget,
  calculateRecipe,
  calculateTdee,
  isMacroMismatch,
  kjToKcal,
  lowCalorieWarning,
  macroGramsFromPercent,
  macroPercentagesFromGrams,
  nutrientsForGrams,
  perServingToPer100g,
  saltToSodiumMg,
  scaleNutrients,
  sumNutrients,
} from "./nutrition";

describe("енергийни изчисления", () => {
  it("изчислява Mifflin–St Jeor за мъж и жена", () => {
    expect(calculateBmr({ sex: "male", age: 30, heightCm: 180, weightKg: 80 })).toBeCloseTo(1780);
    expect(calculateBmr({ sex: "female", age: 30, heightCm: 165, weightKg: 60 })).toBeCloseTo(
      1320.25,
    );
  });

  it("прилага коефициента на активност и целта за тегло", () => {
    expect(calculateTdee(1800, "moderate")).toBeCloseTo(2790);
    const target = calculateCalorieTarget({
      bmr: 1800,
      activityLevel: "moderate",
      goalType: "lose",
      weeklyRateKg: 0.5,
    });
    expect(target).toBeCloseTo(2240);
    expect(target % 10).toBe(0);
  });

  it("предупреждава при ниска калорийна цел според пола", () => {
    expect(lowCalorieWarning(1199, "female")).toContain("1200");
    expect(lowCalorieWarning(1499, "male")).toContain("1500");
    expect(lowCalorieWarning(1200, "female")).toBeNull();
  });
});

describe("макроси и единици", () => {
  it("преобразува проценти в грамове и обратно", () => {
    const grams = macroGramsFromPercent(2000, { protein: 25, carbs: 45, fat: 30 });
    expect(grams).toEqual({ protein_g: 125, carbs_g: 225, fat_g: 66.7 });
    const percentages = macroPercentagesFromGrams(grams);
    expect(percentages.protein).toBeCloseTo(25, 0);
    expect(percentages.carbs).toBeCloseTo(45, 0);
    expect(percentages.fat).toBeCloseTo(30, 0);
  });

  it("преобразува kJ в kcal и сол в натрий", () => {
    expect(kjToKcal(418.4)).toBe(100);
    expect(saltToSodiumMg(2.5)).toBe(1000);
  });

  it("преобразува стойности за порция в стойности за 100 г", () => {
    expect(perServingToPer100g({ kcal: 150, protein: 15, carbs: 10, fat: 5 }, 150)).toEqual({
      kcal_100g: 100,
      protein_100g: 10,
      carbs_100g: 6.7,
      fat_100g: 3.3,
    });
    expect(() => perServingToPer100g({ kcal: 100 }, 0)).toThrow();
  });

  it("изчислява 150 г от храна с известни стойности за 100 г", () => {
    const result = nutrientsForGrams(
      {
        kcal_100g: 120,
        protein_100g: 10,
        carbs_100g: 15,
        fat_100g: 3,
        fiber_100g: null,
        sugars_100g: 5,
        sodium_100g: 80,
      },
      150,
    );
    expect(result).toEqual({
      kcal: 180,
      protein_g: 15,
      carbs_g: 22.5,
      fat_g: 4.5,
      fiber_g: null,
      sugars_g: 7.5,
      sodium_mg: 120,
    });
  });

  it("не превръща липсващите стойности в нула при сумиране", () => {
    const empty = sumNutrients([]);
    expect(empty.fiber_g).toBeNull();
    const scaled = scaleNutrients(empty, 2);
    expect(scaled.sugars_g).toBeNull();
    expect(scaled.kcal).toBe(0);
  });

  it("отбелязва несъответствие между калории и макроси", () => {
    expect(isMacroMismatch(600, { protein_g: 20, carbs_g: 50, fat_g: 10 })).toBe(true);
    expect(isMacroMismatch(380, { protein_g: 20, carbs_g: 50, fat_g: 10 })).toBe(false);
  });
});

describe("рецепти", () => {
  it("изчислява рецепта за 4 порции и удвоява стойностите за 2 порции", () => {
    const recipe = calculateRecipe(
      [
        {
          label: "Пилешко",
          grams: 400,
          kcal_100g: 165,
          protein_100g: 31,
          carbs_100g: 0,
          fat_100g: 3.6,
          fiber_100g: 0,
        },
        {
          label: "Ориз",
          grams: 200,
          kcal_100g: 360,
          protein_100g: 7,
          carbs_100g: 79,
          fat_100g: 1,
          fiber_100g: 1.3,
        },
        {
          label: "Домат",
          grams: 200,
          kcal_100g: 18,
          protein_100g: 0.9,
          carbs_100g: 3.9,
          fat_100g: 0.2,
          fiber_100g: 1.2,
        },
      ],
      4,
    );
    expect(recipe.total.kcal).toBeCloseTo(1416, 0);
    expect(recipe.perServing.kcal).toBeCloseTo(354, 0);
    expect(recipe.total.protein_g).toBeCloseTo(139.8, 1);
    const twoServings = scaleNutrients(recipe.perServing, 2);
    expect(twoServings.kcal).toBeCloseTo(recipe.perServing.kcal * 2, 1);
    expect(twoServings.protein_g).toBeCloseTo(recipe.perServing.protein_g * 2, 1);
  });
});
