import { create } from "zustand";
import { initializeDatabase } from "../db/client";
import { ensureFoodSeed } from "../lib/seed";
import { acquireSingleTabAccess, requestPersistentStorage } from "../lib/singleTab";

export type RuntimePhase = "starting" | "initializing" | "ready" | "error" | "blocked";
export type SeedState = "idle" | "loading" | "imported" | "skipped" | "missing" | "error";

type RuntimeState = {
  phase: RuntimePhase;
  error: string | null;
  seedState: SeedState;
  seedVersion: string | null;
  seedCount: number;
  persisted: boolean;
};

export const useRuntimeStore = create<RuntimeState>(() => ({
  phase: "starting",
  error: null,
  seedState: "idle",
  seedVersion: null,
  seedCount: 0,
  persisted: false,
}));

let started = false;

export async function startRuntime(): Promise<void> {
  if (started) {
    return;
  }
  started = true;
  const setState = useRuntimeStore.setState;
  setState({ phase: "starting", error: null });

  const access = await acquireSingleTabAccess();
  if (!access.acquired) {
    setState({ phase: "blocked" });
    document.documentElement.dataset.databaseStatus = "blocked";
    return;
  }

  setState({ phase: "initializing" });
  document.documentElement.dataset.databaseStatus = "initializing";
  const persisted = await requestPersistentStorage();
  setState({ persisted });

  try {
    await initializeDatabase();
    setState({ phase: "ready", error: null });
    document.documentElement.dataset.databaseStatus = "ready";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setState({ phase: "error", error: message });
    document.documentElement.dataset.databaseStatus = "error";
    document.documentElement.dataset.databaseError = message;
    return;
  }

  setState({ seedState: "loading" });
  try {
    const result = await ensureFoodSeed();
    setState({
      seedState: result.status === "imported" ? "imported" : result.status,
      seedVersion: result.version,
      seedCount: result.count,
    });
    document.documentElement.dataset.seedStatus = result.status;
  } catch (error) {
    setState({ seedState: "error" });
    document.documentElement.dataset.seedStatus = "error";
    document.documentElement.dataset.seedError =
      error instanceof Error ? error.message : String(error);
  }
}
