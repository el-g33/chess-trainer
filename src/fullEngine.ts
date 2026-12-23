// Full-strength Stockfish: an opt-in download of about 100 MB (Settings ›
// Gameplay › Stockfish). Lite is built in and always works; this one sees
// deeper. Nothing downloads until it's asked for.
//
// The download comes in parts of 8 MB, each kept in the browser's cache as it
// arrives and checked against full.json (made at build time), so it can be
// paused, survive the app being closed, and pick up where it left off. Once
// every part is here, the parts are joined into one file in memory and
// Stockfish is started from it.

const BASE = import.meta.env.BASE_URL;
const WASM = `${BASE}stockfish/stockfish-19-single.wasm`;
const MANIFEST = `${BASE}stockfish/full.json`;
export const FULL_ENGINE_JS = `${BASE}stockfish/stockfish-19-single.js`;
export const LITE_ENGINE_JS = `${BASE}stockfish/stockfish-19-lite-single.js`;

// (not "chess-trainer-...": the offline copy removes older caches by that name)
const CACHE = "stockfish-full-19";
const KEY = "chess-trainer-full-engine";

/** What full strength is used for. */
export interface FullUses {
  deep: boolean; // deep game reviews
  games: boolean; // checking your games (your stats, My openings): off unless chosen, as Lite finds the
  // same big mistakes and is quicker (an older "checks" choice, on by default then, is left behind)
  quick: boolean; // quick reviews and the coach while you practise
}

interface Saved {
  wanted?: boolean; // a download was started (and not cancelled)
  paused?: boolean; // ...and paused by you
  ready?: boolean; // every part is here and checked
  size?: number;
  mobileOk?: boolean; // download on mobile data without asking
  uses?: Partial<FullUses>;
  failed?: boolean; // the phone ran short of memory: Lite until you try again
  told?: boolean; // ...and you were told
}

export type FullState =
  | { kind: "none" }
  | { kind: "downloading"; done: number; size: number; perSecond?: number }
  | { kind: "paused"; done: number; size: number; why: "you" | "mobile" | "offline" | "error" }
  | { kind: "ready"; size: number }
  | { kind: "failed"; size: number };

interface Manifest {
  size: number;
  part: number;
  parts: string[];
}

function load(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Saved;
  } catch {
    return {};
  }
}

let saved: Saved = typeof localStorage === "undefined" ? {} : load();

function save(changes: Partial<Saved>) {
  saved = { ...saved, ...changes };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // storage blocked: it's forgotten when the app closes
  }
}

export function fullUses(): FullUses {
  return { deep: saved.uses?.deep ?? true, games: saved.uses?.games ?? false, quick: saved.uses?.quick ?? false };
}

export function setFullUse(use: keyof FullUses, on: boolean) {
  save({ uses: { ...fullUses(), [use]: on } });
}

export function mobileDataAllowed(): boolean {
  return !!saved.mobileOk;
}

export function allowMobileData(on: boolean) {
  save({ mobileOk: on });
  if (on && state.kind === "paused" && state.why === "mobile") void startDownload();
}

// -- The connection: only some browsers (most Android phones) say whether
// it's mobile data; elsewhere it's "unknown".

interface NetworkInformation extends EventTarget {
  type?: string;
}

function connection(): NetworkInformation | undefined {
  return (navigator as Navigator & { connection?: NetworkInformation }).connection;
}

export function connectionKind(): "mobile" | "wifi" | "unknown" {
  const type = connection()?.type;
  if (type === "cellular") return "mobile";
  if (type === "wifi" || type === "ethernet") return "wifi";
  return "unknown";
}

// -- State, and who's listening (the Settings group redraws on each change)

let state: FullState = { kind: "none" };
const listeners = new Set<() => void>();

export function fullState(): FullState {
  return state;
}

export function onFullChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setState(next: FullState) {
  state = next;
  for (const listener of [...listeners]) listener();
}

// -- The download

let manifest: Promise<Manifest> | undefined;
let running: AbortController | undefined;

function getManifest(): Promise<Manifest> {
  manifest ??= fetch(MANIFEST, { cache: "no-store" }).then((r) => {
    if (!r.ok) throw new Error(`full.json: ${r.status}`);
    return r.json() as Promise<Manifest>;
  });
  manifest.catch(() => (manifest = undefined));
  return manifest;
}

const partRequest = (i: number) => new Request(`${WASM}?part=${i}`);

async function hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** How many parts, from the first, are already kept. */
async function partsKept(cache: Cache, m: Manifest): Promise<number> {
  let i = 0;
  while (i < m.parts.length && (await cache.match(partRequest(i)))) i++;
  return i;
}

/** Start (or carry on with) the download. Mobile data is checked by the caller. */
export async function startDownload() {
  if (running || saved.ready) return;
  save({ wanted: true, paused: false });
  const controller = new AbortController();
  running = controller;
  let done = 0;
  let size = saved.size ?? 0;
  try {
    // Somewhere to keep it for good, not just until the phone needs room
    void navigator.storage?.persist?.().catch(() => false);
    const m = await getManifest();
    size = m.size;
    save({ size });
    const cache = await caches.open(CACHE);
    let part = await partsKept(cache, m);
    done = Math.min(size, part * m.part);
    setState({ kind: "downloading", done, size });
    // Parts are fetched one range at a time: a server that ignores ranges
    // sends the whole file, which also works (from the start)
    let tries = 0;
    while (part < m.parts.length) {
      const from = part * m.part;
      const to = Math.min(size, from + m.part) - 1;
      const started = performance.now();
      // (a part that arrives broken twice: the whole file instead, in case the host mangles ranges)
      const headers: HeadersInit = tries < 2 ? { Range: `bytes=${from}-${to}` } : {};
      const response = await fetch(WASM, { headers, cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(`download: ${response.status}`);
      if (response.status === 200) {
        // the server ignored the range and sent the whole file: keep every part from it
        const whole = new Uint8Array(await response.arrayBuffer());
        if (whole.length !== size) throw new Error("download: the file isn't the right size");
        for (; part < m.parts.length; part++) {
          const slice = whole.slice(part * m.part, Math.min(size, (part + 1) * m.part));
          if ((await hex(slice)) !== m.parts[part]) throw new Error("download: a part arrived broken");
          await cache.put(partRequest(part), new Response(slice, { headers: { "Content-Type": "application/octet-stream" } }));
        }
        done = size;
        break;
      }
      const data = new Uint8Array(await response.arrayBuffer());
      if (data.length !== to - from + 1 || (await hex(data)) !== m.parts[part]) {
        // a broken part: fetched again, a few times, then given up on
        if (++tries > 3) throw new Error("download: a part kept arriving broken");
        continue;
      }
      tries = 0;
      await cache.put(partRequest(part), new Response(data, { headers: { "Content-Type": "application/octet-stream" } }));
      if (controller.signal.aborted) return; // paused or cancelled meanwhile
      part++;
      done = Math.min(size, part * m.part);
      const seconds = (performance.now() - started) / 1000;
      setState({ kind: "downloading", done, size, perSecond: seconds > 0 ? data.length / seconds : undefined });
    }
    if (controller.signal.aborted) return;
    save({ ready: true, wanted: false, paused: false, failed: false, told: false });
    running = undefined;
    setState({ kind: "ready", size });
    void prepare();
  } catch (error) {
    running = undefined;
    if (controller.signal.aborted) return; // paused or cancelled: they set the state
    const offline = typeof navigator.onLine === "boolean" && !navigator.onLine;
    setState({ kind: "paused", done, size, why: offline ? "offline" : "error" });
    console.warn("Full-strength Stockfish download stopped:", error);
  }
}

/** On mobile data, asked and told to wait: it starts by itself on Wi-Fi. */
export function waitForWifi() {
  save({ wanted: true, paused: false });
  setState({ kind: "paused", done: state.kind === "paused" ? state.done : 0, size: saved.size ?? 0, why: "mobile" });
}

export function pauseDownload(why: "you" | "mobile" = "you") {
  if (!running) return;
  running.abort();
  running = undefined;
  if (why === "you") save({ paused: true });
  const done = state.kind === "downloading" ? state.done : 0;
  setState({ kind: "paused", done, size: saved.size ?? 0, why });
}

/** Cancel a download, or remove a finished one: frees the space. */
export async function removeFull() {
  running?.abort();
  running = undefined;
  if (url) URL.revokeObjectURL(url);
  url = undefined;
  preparing = undefined;
  save({ wanted: false, paused: false, ready: false, failed: false, told: false });
  setState({ kind: "none" });
  try {
    await caches.delete(CACHE);
  } catch {
    // nothing kept
  }
}

// -- Using it

let url: string | undefined;
let preparing: Promise<void> | undefined;

/** Join the kept parts into one file Stockfish can start from. */
function prepare(): Promise<void> {
  preparing ??= (async () => {
    try {
      const m = await getManifest().catch(() => undefined);
      const cache = await caches.open(CACHE);
      const blobs: Blob[] = [];
      for (let i = 0; ; i++) {
        const kept = await cache.match(partRequest(i));
        if (!kept) break;
        blobs.push(await kept.blob());
      }
      const file = new Blob(blobs, { type: "application/wasm" });
      if (!blobs.length || (m && file.size !== m.size) || (saved.size && file.size !== saved.size)) {
        // lost (the browser cleared it): back to Lite, and to the download button
        save({ ready: false });
        setState({ kind: "none" });
        return;
      }
      url = URL.createObjectURL(file);
    } catch (error) {
      preparing = undefined;
      console.warn("Full-strength Stockfish couldn't be read:", error);
    }
  })();
  return preparing;
}

/** Called once when the app opens: carries on a download, or gets a finished one ready. */
export function setupFullEngine() {
  if (typeof caches === "undefined") return;
  const size = saved.size ?? 0;
  if (saved.ready) {
    setState(saved.failed ? { kind: "failed", size } : { kind: "ready", size });
    if (!saved.failed) void prepare();
  } else if (saved.wanted) {
    if (saved.paused) {
      setState({ kind: "paused", done: 0, size, why: "you" });
      void countKept();
    } else if (connectionKind() === "mobile" && !saved.mobileOk) {
      setState({ kind: "paused", done: 0, size, why: "mobile" });
      void countKept();
    } else {
      void startDownload();
    }
  }
  // On mobile data part-way: pause (unless it's allowed); back on Wi-Fi: carry on
  connection()?.addEventListener("change", () => {
    const kind = connectionKind();
    if (kind === "mobile" && !saved.mobileOk && running) pauseDownload("mobile");
    else if (kind !== "mobile" && state.kind === "paused" && state.why === "mobile") void startDownload();
  });
  window.addEventListener("online", () => {
    if (state.kind === "paused" && (state.why === "offline" || state.why === "error")) void startDownload();
  });
}

/** For a paused download: how much is already here. */
async function countKept() {
  try {
    const m = await getManifest();
    const kept = await partsKept(await caches.open(CACHE), m);
    if (state.kind === "paused") setState({ ...state, done: Math.min(m.size, kept * m.part), size: m.size });
  } catch {
    // offline: shown as 0 until it's back
  }
}

export type EngineUse = keyof FullUses | "play";

/** The address to start Stockfish from for this use: full strength when it's
 *  here, ready and chosen for this use; otherwise Lite. */
export function engineAddress(use: EngineUse): { url: string; full: boolean } {
  if (use !== "play" && url && state.kind === "ready" && fullUses()[use]) {
    // (the .js finds its .wasm from the address after #)
    return { url: `${FULL_ENGINE_JS}#${encodeURIComponent(url)}`, full: true };
  }
  return { url: LITE_ENGINE_JS, full: false };
}

/** Is full strength used for this right now? */
export function usesFull(use: EngineUse): boolean {
  return engineAddress(use).full;
}

// Told once when the phone ran short of memory
let onFailure: (() => void) | undefined;

export function whenFullFails(tell: () => void) {
  onFailure = tell;
}

/** Full strength didn't start (or stopped): Lite from now on, until you try again. */
export function fullFailed() {
  if (saved.failed) return;
  const tell = !saved.told;
  save({ failed: true, told: true });
  setState({ kind: "failed", size: saved.size ?? 0 });
  if (tell) onFailure?.();
}

/** Settings › Try again, after running short of memory. */
export function retryFull() {
  save({ failed: false });
  setState({ kind: "ready", size: saved.size ?? 0 });
  void prepare();
}
