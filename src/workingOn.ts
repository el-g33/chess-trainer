// What you've chosen to work on: one thing at a time, an opening from your repertoire
// or a part of the game. Today's training takes turns between it and what your games
// show (src/nextUp.ts), and How you play says how it's going since you started.

export type Skill = "middlegame" | "endgame";
export type WorkingOn = { opening: string; since: string; did?: string } | { skill: Skill; since: string; did?: string };

export const WORKING_KEY = "chess-trainer-working-on";
export const SKILL_WORDS: Record<Skill, string> = { middlegame: "Middlegames", endgame: "Endgames" };

export function loadWorkingOn(): WorkingOn | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(WORKING_KEY) ?? "null") as WorkingOn | null;
    return kept && typeof kept.since === "string" && ("opening" in kept || kept.skill in SKILL_WORDS) ? kept : undefined;
  } catch {
    return undefined;
  }
}

function save(what: WorkingOn | undefined) {
  try {
    if (what) localStorage.setItem(WORKING_KEY, JSON.stringify(what));
    else localStorage.removeItem(WORKING_KEY);
  } catch {
    // storage blocked: not kept
  }
}

/** Work on this from now (in place of what you were working on), or stop. */
export function workOn(what: { opening: string } | { skill: Skill } | undefined, now = new Date()) {
  save(what && { ...what, since: now.toISOString() });
}

export const isWorkingOn = (what: string, now = loadWorkingOn()) => !!now && ("opening" in now ? now.opening : now.skill) === what;

/** You've just done something for it (a lesson, a set, a game against the coach). */
export function workedOn(what: string, now = new Date()) {
  const on = loadWorkingOn();
  if (on && isWorkingOn(what, on)) save({ ...on, did: now.toISOString() });
}

const DAY = 86_400_000;

/** Is it your choice's turn, rather than your games'? It goes first; once you've done
 *  something for it, a set from your games comes next, and a day later it's back. */
export function choiceTurn(on: WorkingOn, trains: { date: string; key: string }[], now: number): boolean {
  if (!on.did) return true;
  const did = Date.parse(on.did);
  const mine = "skill" in on ? on.skill : "";
  return now - did >= DAY || trains.some((t) => t.key !== mine && Date.parse(t.date) > did);
}

/** Before you started, and since (by day: a game that day counts as since). */
export function sinceStart<T extends { date: string }>(items: T[], since: string): { before: T[]; since: T[] } {
  const day = since.slice(0, 10);
  return { before: items.filter((i) => i.date.slice(0, 10) < day), since: items.filter((i) => i.date.slice(0, 10) >= day) };
}
