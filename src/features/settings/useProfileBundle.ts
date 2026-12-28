import { useDbData } from "../../db/hooks";
import type { GoalsRow, ProfileRow, WeightRow } from "../../db/models";
import { todayIso } from "../../lib/dates";

/**
 * Loads the data needed to edit the profile and goals. Query keys match the
 * ones used by the Today page so a single invalidation refreshes everything.
 */
export function useProfileBundle(enabled = true) {
  const today = todayIso();
  const profile = useDbData<ProfileRow>(
    ["profile"],
    "SELECT * FROM profile WHERE id = 1",
    [],
    enabled,
  );
  const activeGoal = useDbData<GoalsRow>(
    ["goals", "active", today],
    "SELECT * FROM goals WHERE effective_from <= ? ORDER BY effective_from DESC LIMIT 1",
    [today],
    enabled,
  );
  const latestWeight = useDbData<WeightRow>(
    ["weights", "latest"],
    "SELECT * FROM weights ORDER BY date DESC LIMIT 1",
    [],
    enabled,
  );
  const earliestWeight = useDbData<WeightRow>(
    ["weights", "earliest"],
    "SELECT * FROM weights ORDER BY date ASC LIMIT 1",
    [],
    enabled,
  );

  return {
    profile: profile.data?.[0] ?? null,
    activeGoal: activeGoal.data?.[0] ?? null,
    latestWeight: latestWeight.data?.[0] ?? null,
    earliestWeight: earliestWeight.data?.[0] ?? null,
    isLoading:
      enabled &&
      (profile.isLoading ||
        activeGoal.isLoading ||
        latestWeight.isLoading ||
        earliestWeight.isLoading),
    isError:
      profile.isError || activeGoal.isError || latestWeight.isError || earliestWeight.isError,
    refetch: async () => {
      await Promise.all([
        profile.refetch(),
        activeGoal.refetch(),
        latestWeight.refetch(),
        earliestWeight.refetch(),
      ]);
    },
  };
}
