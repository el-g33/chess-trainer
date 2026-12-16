// Where the big things are kept: your games and their checks. The browser's
// small storage (localStorage, about 5 MB) can't hold a whole history, so these
// live in its large storage (IndexedDB), read once when the app starts and kept
// in memory, so the rest of the app reads and writes them at once, as before.
// Everything else stays in localStorage. Where IndexedDB can't be opened (some
// private windows, Node for the tests) these stay in localStorage too.

export const BIG_KEYS = ["chess-trainer-history", "chess-trainer-game-checks"];

const DB = "chess-trainer";
const STORE = "kept";

let db: IDBDatabase | null = null;
const memory = new Map<string, string>();

const isBig = (key: string) => BIG_KEYS.includes(key);

/** Is the large storage in use (room for a whole history)? */
export const roomy = () => db !== null;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Open the large storage and read what's in it; the first time, move your
 *  games and checks across from localStorage (removed there only once they're
 *  safely in, and read back). */
export async function openStore(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    const opened = await Promise.race([
      request(open),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), 4000)),
    ]);
    for (const key of BIG_KEYS) {
      const kept = await request(opened.transaction(STORE).objectStore(STORE).get(key)) as string | undefined;
      const old = localStorage.getItem(key);
      if (kept === undefined && old !== null) {
        const tx = opened.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(old, key);
        await done(tx);
        const back = await request(opened.transaction(STORE).objectStore(STORE).get(key));
        if (back !== old) throw new Error("not kept");
        memory.set(key, old);
      } else if (kept !== undefined) {
        memory.set(key, kept);
      }
    }
    db = opened;
    // (moved: free the small storage for everything else)
    for (const key of BIG_KEYS) {
      if (memory.has(key)) localStorage.removeItem(key);
    }
  } catch {
    // no large storage here: everything stays in localStorage
    db = null;
    memory.clear();
  }
}

export function getItem(key: string): string | null {
  if (db && isBig(key)) return memory.get(key) ?? null;
  return localStorage.getItem(key);
}

/** Kept at once (in memory, so the next read sees it), and written to the large storage behind. */
export function setItem(key: string, value: string) {
  if (!db || !isBig(key)) {
    localStorage.setItem(key, value);
    return;
  }
  memory.set(key, value);
  try {
    db.transaction(STORE, "readwrite").objectStore(STORE).put(value, key);
  } catch {
    // (closed by the browser: kept in memory for now, written next time)
  }
}

export function removeItem(key: string) {
  if (!db || !isBig(key)) {
    localStorage.removeItem(key);
    return;
  }
  memory.delete(key);
  try {
    db.transaction(STORE, "readwrite").objectStore(STORE).delete(key);
  } catch {
    // (as above)
  }
}

/** The big keys that hold something (for backups, alongside localStorage's own). */
export const bigKeysHeld = () => (db ? BIG_KEYS.filter((k) => memory.has(k)) : []);
