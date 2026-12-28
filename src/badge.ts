// The move-rating badge drawn on the piece that just moved: a round badge in the
// top-right corner of its square, one plain shape for each rating (a star for a
// masterstroke, a key for the key move, a crown for the top move, ticks for good
// moves, then a wobble, a drop and a cross), so they can be told apart without
// their colours. Drawn in a 100 x 100 square (one board square). (The names shown
// for the ratings are in ratingNames.ts; the move list keeps the chess marks, ?! ? ??.)

/** Each rating's badge colour. */
export const RATING_COLOUR: Record<string, string> = {
  Brilliant: "#7C4DFF", // Masterstroke
  Great: "#4C5FD5", // Key move
  Best: "#2F8F5B", // Top move
  Excellent: "#3FA66B", // Strong
  Good: "#6E9A80", // Solid
  Book: "#9A7247", // Theory
  Forced: "#6F7683", // Only move
  Playable: "#4F8FC0", // (a slip only a hard-to-find reply makes one)
  Checking: "#7A8190", // (being looked at more closely)
  Inaccuracy: "#E3A81B", // Imprecise
  Mistake: "#EC7A1F",
  Miss: "#C2457F", // Missed chance
  "Missed Win": "#9C3D8A",
  Blunder: "#E0352B",
  Checkmate: "#3A3330",
};

const line = (width: number) => `fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
const solid = (width: number) => `fill="#fff" stroke="#fff" stroke-width="${width}" stroke-linejoin="round"`;
const star = Array.from({ length: 10 }, (_, i) => {
  const radius = i % 2 ? 17 : 40;
  const angle = (Math.PI * i) / 5 - Math.PI / 2;
  return `${(50 + radius * Math.cos(angle)).toFixed(1)},${(52 + radius * Math.sin(angle)).toFixed(1)}`;
}).join(" ");
const target = `<circle cx="50" cy="50" r="30" ${line(10)}/><circle cx="50" cy="50" r="9" fill="#fff"/>`;

/** Each rating's shape, in white on a 100 x 100 grid round its middle. */
const SHAPE: Record<string, string> = {
  Brilliant: `<polygon points="${star}" ${solid(4)}/>`,
  Great: `<circle cx="33" cy="50" r="15" ${line(11)}/><path d="M48 50 H84 M82 50 V66 M67 50 V62" ${line(11)}/>`,
  Best: `<path d="M16 72 L12 32 L33 48 L50 22 L67 48 L88 32 L84 72 Z" ${solid(5)}/>`,
  Excellent: `<path d="M12 54 L30 72 L58 34 M48 66 L54 72 L86 34" ${line(11)}/>`,
  Good: `<path d="M22 54 L42 73 L78 32" ${line(14)}/>`,
  Book: `<path d="M50 32 C41 25 28 24 18 27 V74 C28 71 41 72 50 79 C59 72 72 71 82 74 V27 C72 24 59 25 50 32 Z M50 34 V76" ${line(9)}/>`,
  Forced: `<path d="M18 50 H78 M56 28 L80 50 L56 72" ${line(13)}/>`,
  Playable: `<path d="M24 38 H76 M24 62 H76" ${line(13)}/>`,
  Checking: '<circle cx="24" cy="50" r="8.5" fill="#fff"/><circle cx="50" cy="50" r="8.5" fill="#fff"/><circle cx="76" cy="50" r="8.5" fill="#fff"/>',
  Inaccuracy: `<path d="M16 56 C28 32 40 32 50 50 C60 68 72 68 84 44" ${line(13)}/>`,
  Mistake: `<path d="M50 20 V76 M26 54 L50 78 L74 54" ${line(14)}/>`,
  Miss: target,
  "Missed Win": target,
  Blunder: `<path d="M26 26 L74 74 M74 26 L26 74" ${line(16)}/>`,
  Checkmate: `<path d="M40 20 L32 80 M68 20 L60 80 M22 38 H82 M18 62 H78" ${line(10)}/>`,
};

/** The badge for a rating, as SVG for a 100 x 100 square. */
export function badgeSvg(rating: string): string {
  const [cx, cy, scale] = [78, 22, 0.36];
  return `<circle cx="${cx}" cy="${cy + 2}" r="21" fill="#000" fill-opacity="0.28"/>` +
    `<circle cx="${cx}" cy="${cy}" r="21" fill="#fff"/><circle cx="${cx}" cy="${cy}" r="18" fill="${RATING_COLOUR[rating]}"/>` +
    `<g transform="translate(${cx - 50 * scale} ${cy - 50 * scale}) scale(${scale})">${SHAPE[rating]}</g>`;
}
