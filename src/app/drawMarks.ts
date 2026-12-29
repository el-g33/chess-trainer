// The coach's drawings (src/drawings.ts) as shapes on the board: arrows, a knight's as an L, and what the
// board has no shape for (a glowing square, a ring, a pawn chain, a stopped plan). Squares and dots go under the pieces.

import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { makeSquare } from "chessops/util";

import type { Mark, Tone } from "../drawings";
import { ground } from "../main";

const BRUSH: Record<Tone, string> = { good: "point", bad: "pointThreat", plan: "idea" };
const colourOf = (tone: Tone) => ground.state.drawable.brushes[BRUSH[tone]].color;
const key = (square: number) => makeSquare(square) as Key;

/** From one square's middle to another's, in the shape's own units: a square is 100, y down as seen. */
function away(from: number, to: number): [number, number] {
  const flip = ground.state.orientation === "white" ? 1 : -1;
  return [((to & 7) - (from & 7)) * 100 * flip, -((to >> 3) - (from >> 3)) * 100 * flip];
}
const drawn = (at: number, html: string, below = false): DrawShape => ({ orig: key(at), customSvg: { html: `<g transform="translate(50 50)">${html}</g>` }, ...(below ? { below } : {}) });

export function markShapes(marks: Mark[]): DrawShape[] {
  return marks.flatMap((mark): DrawShape | DrawShape[] => {
    switch (mark.kind) {
      case "path": return mark.at.map((s) => drawn(s, `<rect x="-50" y="-50" width="100" height="100" fill="${colourOf(mark.tone)}" opacity="0.38"/>`, true));
      case "square": return drawn(mark.at, `<rect x="-50" y="-50" width="100" height="100" fill="${colourOf(mark.tone)}" opacity="0.6"/>`, true);
      case "ring": {
        const colour = colourOf(mark.tone);
        return drawn(mark.at, `<circle r="43" fill="${mark.dashed ? colour : "none"}" fill-opacity="0.2" stroke="${colour}" stroke-width="7"${mark.dashed ? ' stroke-dasharray="15 10"' : ""}/>`);
      }
      case "chain": {
        const spots = mark.at.map((s) => away(mark.at[0], s));
        const colour = colourOf("plan");
        return drawn(mark.at[0], `<polyline points="${spots.map((s) => s.join()).join(" ")}" fill="none" stroke="${colour}" stroke-width="12"/>${spots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="35" fill="${colour}"/>`).join("")}`, true);
      }
      case "piece": return { orig: key(mark.at), piece: { role: mark.role, color: mark.color, scale: 0.96 } };
      case "shut": return drawn(mark.at, `<path d="M-15 -15 L15 15 M15 -15 L-15 15" stroke="#ffffff" stroke-width="17" stroke-linecap="round" opacity="0.55"/><path d="M-15 -15 L15 15 M15 -15 L-15 15" stroke="${colourOf(mark.tone)}" stroke-width="10" stroke-linecap="round"/>`);
      case "stop": return drawn(mark.at, `<circle r="28" fill="#2b2c38" stroke="${colourOf("plan")}" stroke-width="6"/><path d="M-11 -11 L11 11 M11 -11 L-11 11" stroke="${colourOf("plan")}" stroke-width="8" stroke-linecap="round"/>`);
      case "arrow": {
        // a knight's arrow goes the way the knight goes: two squares, then one
        const [x, y] = away(mark.from, mark.to);
        const bend: [number, number][] = Math.abs(x * y) === 20000 ? [Math.abs(x) > Math.abs(y) ? [x, 0] : [0, y]] : [];
        const from = bend.length ? bend[0] : [0, 0];
        const long = Math.hypot(x - from[0], y - from[1]);
        const [ux, uy] = [(x - from[0]) / long, (y - from[1]) / long];
        const width = mark.thin ? 9 : 14;
        const head = width * 2.4;
        const tip = long - (mark.bare ? 30 : 12); // (short of the middle, so the piece can be seen)
        const at = (d: number, side = 0) => `${(from[0] + ux * d - uy * side).toFixed(1)} ${(from[1] + uy * d + ux * side).toFixed(1)}`;
        const first = bend.length ? [Math.sign(from[0]), Math.sign(from[1])] : [ux, uy];
        const colour = colourOf(mark.tone);
        const line = `M${first[0] * 26} ${first[1] * 26} ${bend.map((c) => `L${c.join(" ")}`).join("")} L${at(mark.bare ? tip : tip - head + 1)}`;
        return drawn(mark.from, `<g opacity="0.9"><path d="${line}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linejoin="round" ${mark.dashed ? `stroke-dasharray="${width * 1.3} ${width * 0.8}"` : 'stroke-linecap="round"'}/>`
          + (mark.bare ? "" : `<path d="M${at(tip)} L${at(tip - head, width * 1.4)} L${at(tip - head, -width * 1.4)} Z" fill="${colour}"/>`)
          + (mark.tone === "bad" && !mark.bare && document.body.classList.contains("cb-arrows") ? `<g transform="translate(${x + 30} ${y - 30})"><circle r="15" fill="${colour}"/><text y="7" text-anchor="middle" font-size="22" font-weight="700" fill="#fff">!</text></g>` : "") + "</g>");
      }
    }
  });
}
