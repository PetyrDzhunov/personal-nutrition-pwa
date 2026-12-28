import { MEASUREMENT_LABELS, type MeasurementType } from "../../db/models";

export const DEFAULT_WATER_GOAL_ML = 2000;

export const MEASUREMENT_TYPES = Object.keys(MEASUREMENT_LABELS) as MeasurementType[];

/** Видове, които са видими по подразбиране. */
export const PRIMARY_MEASUREMENT_TYPES: MeasurementType[] = ["waist", "hips", "chest"];

/** Останалите видове се показват чрез избор. */
export const SECONDARY_MEASUREMENT_TYPES: MeasurementType[] = ["neck", "arm", "thigh", "calf"];

export const MEASUREMENT_COLORS: Record<MeasurementType, string> = {
  waist: "#e76f51",
  hips: "#1f5c48",
  chest: "#c9952e",
  neck: "#4c6ef5",
  arm: "#8b5cf6",
  thigh: "#0e9aa7",
  calf: "#b45309",
};

export const CHART_COLORS = {
  weight: "#1f5c48",
  kcal: "#e0a82e",
  protein: "#1f5c48",
  carbs: "#d9a02b",
  fat: "#7c6ba8",
  water: "#3b82c4",
  target: "#e76f51",
  grid: "rgba(21,59,47,0.10)",
  axis: "#5f766d",
} as const;
