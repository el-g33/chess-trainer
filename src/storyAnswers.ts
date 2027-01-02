// Every legal move at each "Your move" of the story lessons, as Stockfish rates it.
// A file for each course (made by tools/story-answers.mjs), fetched when the course
// is opened, so the app itself stays quick to start.
export const STORY_ANSWERS: Record<string, string[]> = {};

type File = Promise<{ ANSWERS: Record<string, string[]> }>;
const FILES: Record<string, () => File> = {
  middlegame: () => import("./stories/answers/middlegame"),
  jobava: () => import("./stories/answers/jobava"),
  lion: () => import("./stories/answers/lion"),
  pirc: () => import("./stories/answers/pirc"),
  "kings-indian": () => import("./stories/answers/kings-indian"),
  "open-game": () => import("./stories/answers/open-game"),
  slav: () => import("./stories/answers/slav"),
  "caro-kann": () => import("./stories/answers/caro-kann"),
  french: () => import("./stories/answers/french"),
  kan: () => import("./stories/answers/kan"),
  sicilian: () => import("./stories/answers/sicilian"),
  london: () => import("./stories/answers/london"),
  italian: () => import("./stories/answers/italian"),
  "queens-gambit": () => import("./stories/answers/queens-gambit"),
  "anti-english": () => import("./stories/answers/anti-english"),
  "nimzo-indian": () => import("./stories/answers/nimzo-indian"),
  stafford: () => import("./stories/answers/stafford"),
  petroff: () => import("./stories/answers/petroff"),
  philidor: () => import("./stories/answers/philidor"),
  benoni: () => import("./stories/answers/benoni"),
  "queens-gambit-accepted": () => import("./stories/answers/queens-gambit-accepted"),
  dutch: () => import("./stories/answers/dutch"),
  "kings-gambit": () => import("./stories/answers/kings-gambit"),
  "anti-pirc": () => import("./stories/answers/anti-pirc"),
  "caro-advance": () => import("./stories/answers/caro-advance"),
  "anti-scandinavian": () => import("./stories/answers/anti-scandinavian"),
  "french-advance": () => import("./stories/answers/french-advance"),
  vienna: () => import("./stories/answers/vienna"),
  alapin: () => import("./stories/answers/alapin"),
  alien: () => import("./stories/answers/alien"),
  english: () => import("./stories/answers/english"),
  scotch: () => import("./stories/answers/scotch"),
  "ruy-lopez": () => import("./stories/answers/ruy-lopez"),
  qgd: () => import("./stories/answers/qgd"),
  scandinavian: () => import("./stories/answers/scandinavian"),
  catalan: () => import("./stories/answers/catalan"),
};
const loaded = new Set<string>();

/** Makes a course's answers ready; rejects if they can't be fetched. */
export async function loadAnswers(course: string): Promise<void> {
  if (loaded.has(course)) return;
  Object.assign(STORY_ANSWERS, (await FILES[course]()).ANSWERS);
  loaded.add(course);
}
