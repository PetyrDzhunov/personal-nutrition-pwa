import { useQuery, useQueryClient } from "@tanstack/react-query";
import { dbQuery } from "./client";
import type { DbParam } from "./types";

export function useDbData<T extends object>(
  key: readonly unknown[],
  sql: string,
  params: DbParam[] = [],
  enabled = true,
) {
  return useQuery<T[]>({
    queryKey: key,
    queryFn: () => dbQuery<T>(sql, params),
    enabled,
  });
}

export function useDbInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries();
}

export function parseNumberInput(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (normalized === "") {
    return null;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}
