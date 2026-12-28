const LOCK_NAME = "personal-nutrition-pwa.sqlite-owner";

export type SingleTabAccess = {
  acquired: boolean;
  release: () => void;
};

/**
 * `opfs-sahpool` supports one open connection at a time. Hold a Web Lock for
 * the lifetime of the tab so a second tab cannot open the same database.
 */
export function acquireSingleTabAccess(): Promise<SingleTabAccess> {
  if (typeof navigator === "undefined" || !("locks" in navigator) || !navigator.locks) {
    return Promise.resolve({ acquired: true, release: () => undefined });
  }

  return new Promise((resolve) => {
    let release: () => void = () => undefined;
    const request = navigator.locks.request(
      LOCK_NAME,
      { mode: "exclusive", ifAvailable: true },
      async (lock) => {
        if (!lock) {
          resolve({ acquired: false, release: () => undefined });
          return;
        }
        resolve({ acquired: true, release: () => release() });
        await new Promise<void>((done) => {
          release = done;
        });
      },
    );
    void request.catch(() => {
      resolve({ acquired: true, release: () => undefined });
    });
  });
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) {
      return false;
    }
    if (await navigator.storage.persisted()) {
      return true;
    }
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
