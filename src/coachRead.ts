// What did a slip concede, and how did it happen? Read off Stockfish's lines after the move played and after the better
// one: what falls in one future and not in the other, who gains a tempo, what gets space, a file, a square. Every
// answer has a headline for the idea ("You missed a chance to play a fork") and a sentence for how it comes about.
// Worked out and tested offline on the owner's own slips (private repo, trial/method), a new set of 50 each time.
// Used by src/headline.ts (what Why? says) and src/story.ts (the boards that show it). Pure: no screen, no Stockfish.
import { attacks, between } from "chessops/attacks";
import { Chess } from "chessops/chess";
import { makeSquare, opposite, parseUci } from "chessops/util";
import { afterMove, isCastling } from "./coach";
import { exchangeGain, forkOf } from "./tactics";
import { ideaOf, stuck } from "./winIdea";
import { WORTH, turned } from "./futures";
import { items } from "./ledger";
const V: any = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const sq = makeSquare;
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const origin = (w: any, sqr: number, ply: number) => {
  let s = sqr;
  for (let j = ply - 1; j >= 0; j--) if (w.moves[j].to === s) s = w.moves[j].from;
  return s;
};
export function norm(p: any, u: string) {
  let m: any = parseUci(u);
  if (!m) return;
  const it = p.board.get(m.from);
  if (it?.role === "king" && Math.abs((m.from & 7) - (m.to & 7)) >= 2 && !p.board.get(m.to)) {
    const r = [...p.castles.castlingRights].find((s: any) => s >> 3 === m.from >> 3 && s > m.from === m.to > m.from);
    if (r !== undefined) m = { from: m.from, to: r };
  }
  return m;
}
export function walk(p0: any, line: string, max = 12) {
  const at = [p0],
    moves: any[] = [];
  for (const u of line.split(" ").slice(0, max)) {
    const m = norm(at.at(-1), u);
    if (!m || !at.at(-1).isLegal(m)) break;
    moves.push(m);
    at.push(afterMove(at.at(-1), m));
  }
  return { at, moves, line };
}
const lead = (p: any, s: any) => {
  let n = 0;
  for (const c of p.board.occupied) {
    const x = p.board.get(c);
    n += (x.color === s ? 1 : -1) * V[x.role];
  }
  return n;
};
/** where material has settled: no capture just made or about to be, no check pending */
function settle(w: any, side: any) {
  let best = 0;
  const n = w.moves.length;
  for (let i = 1; i <= n; i++) {
    const took = (k: number) => k < n && k >= 0 && w.at[k].board.get(w.moves[k].to) && w.at[k].board.get(w.moves[k].to).color !== w.at[k].turn;
    if (!took(i - 1) && !took(i) && i <= 10) best = i;
  }
  if (!best) best = n;
  return { ply: best, net: lead(w.at[best], side) - lead(w.at[0], side) };
}
/** what a side's pieces are really in danger of losing, were it the other's turn */
export function danger(p: any, side: any) {
  const t = turned(p, opposite(side));
  const o = new Map<number, number>();
  for (const s of p.board[side]) {
    if (p.board.get(s).role === "king") continue;
    for (const f of p.kingAttackers(s, opposite(side), p.board.occupied)) {
      const g = exchangeGain(t, { from: f, to: s });
      if (g >= 1 && g > (o.get(s) ?? 0)) o.set(s, g);
    }
  }
  return o;
}
const mv = (p: any, m: any, you: any, bare = false) => {
  const it = p.board.get(m.from);
  const mine = it.color === you;
  const who = bare ? "" : mine ? "your " : "their ";
  if (isCastling(p, m)) return bare ? "castling" : mine ? "you castle" : "they castle";
  const t = p.board.get(m.to);
  return `${who}${it.role} ${t ? `takes on` : "to"} ${sq(m.to)}`;
};
const pieceOn = (r: string, s: number) => (r === "pawn" ? `${sq(s)} pawn` : `${r} on ${sq(s)}`);

/** everything a line tells: threats, chases, material, king, centre */
function read(w: any, you: any) {
  const them = opposite(you);
  const f: any = { checks: 0, threats: { you: 0, them: 0 }, chased: [] as any[], back: undefined, castled: { you: false, them: false }, ev: [] as any[], noCastle: false, dev: { you: 0, them: 0 } };
  const N = Math.min(w.moves.length, 9);
  const home = new Map<number, number>(); // where each piece stands now -> where it stood at the start
  for (const s of w.at[0].board.occupied) home.set(s, s);
  const been = new Map<number, number>();
  for (let i = 0; i < N; i++) {
    const p = w.at[i],
      m = w.moves[i],
      n = w.at[i + 1],
      mover = p.turn,
      side = mover === you ? "you" : "them",
      other = opposite(mover);
    const it = p.board.get(m.from);
    if (isCastling(p, m)) {
      f.castled[side] = true;
      f.castled[side + "At"] = i;
      continue;
    }
    const start = home.get(m.from) ?? m.from;
    home.delete(m.from);
    home.set(m.to, start);
    been.set(start, (been.get(start) ?? 0) + 1);
    if ((it.role === "knight" || it.role === "bishop") && m.from >> 3 === (mover === "white" ? 0 : 7)) f.dev[side]++;
    // comes back to where it was
    if (m.to === start && it.role !== "king" && mover === you && (been.get(start) ?? 0) >= 2 && !f.back)
      f.back = { role: it.role, square: start, ply: i, turns: been.get(start), own: start === w.moves[0].from };
    if (n.isCheck()) {
      if (mover === them) {
        f.checks++;
        f.firstCheck ??= i;
      }
    }
    // a threat: something new is in danger after this move, or a check
    const was = danger(p, other),
      now = danger(n, other);
    const fresh = [...now].filter(([s, g]) => g > (was.get(s) ?? 0) + 0.5 && s !== m.to);
    const recapture = i > 0 && p.board.get(m.to) && w.moves[i - 1].to === m.to;
    if ((fresh.length || n.isCheck()) && !recapture) {
      f.threats[side]++;
      f.ev.push({ side, ply: i, m, p, chk: n.isCheck(), hit: fresh.sort((x, y) => V[n.board.get(y[0]).role] - V[n.board.get(x[0]).role])[0]?.[0], n });
      const next = w.moves[i + 1];
      const hit = fresh.find(([s]) => next && next.from === s && s !== m.to);
      if (hit && !n.isCheck()) {
        const r = n.board.get(hit[0]).role;
        f.chased.push({
          side: other === you ? "you" : "them",
          role: r,
          from: hit[0],
          to: next.to,
          ply: i,
          by: m,
          byRole: it.role,
          develops: (it.role === "knight" || it.role === "bishop") && m.from >> 3 === (mover === "white" ? 0 : 7),
          pawn: it.role === "pawn",
          took: !!n.board.get(next.to),
        });
      }
    }
  }
  const kingHome = (p: any) => [...p.castles.castlingRights].some((s: number) => s >> 3 === (you === "white" ? 0 : 7));
  f.canCastle = kingHome(w.at[0]);
  f.stillCan = kingHome(w.at[Math.min(N, 7)]);
  return f;
}
const count = (xs: any[], t: (x: any) => boolean) => xs.filter(t).length;
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)];

/** Taking a knight with the bishop that sits behind its own pawn by your king ("light" or "dark": the squares it leaves weak). */
function guardBishop(b: any, m: any): "light" | "dark" | undefined {
  const you = b.turn;
  if (b.board.get(m.from)?.role !== "bishop" || b.board.get(m.to)?.role !== "knight") return undefined;
  const [file, up] = [m.from & 7, you === "white" ? 8 : -8];
  if (![1, 6].includes(file) || m.from >> 3 !== (you === "white" ? 1 : 6)) return undefined;
  const front = b.board.get(m.from + up);
  if (front?.role !== "pawn" || front.color !== you) return undefined;
  const king = b.board.kingOf(you);
  const [kf, home] = [king & 7, king >> 3 === (you === "white" ? 0 : 7)];
  // (castled behind it, or still on its way there)
  const toCome = kf === 4 && [...b.castles.castlingRights].some((r: number) => r >> 3 === king >> 3 && r > king === file > 4);
  if (!home || !(toCome || Math.abs(kf - file) <= 1)) return undefined;
  return ((m.from >> 3) + file) % 2 ? "light" : "dark";
}

/** what a piece bears on from a square, in words: something it can win, or a square by the king */
function aims(p: any, s: number, whose: string): string | undefined {
  const it = p.board.get(s);
  if (!it) return;
  const foe = opposite(it.color);
  const t = turned(p, it.color);
  const hits = [...attacks(it, s, p.board.occupied).intersect(p.board[foe])]
    .filter((q) => p.board.get(q).role !== "king" && exchangeGain(t, { from: s, to: q }) >= 1)
    .sort((a, b) => V[p.board.get(b).role] - V[p.board.get(a).role]);
  if (hits.length) return `attacking ${whose} ${pieceOn(p.board.get(hits[0]).role, hits[0])}`;
  const k = p.board.kingOf(foe);
  if (it.role !== "king" && p.board.queen.nonEmpty() && [...attacks(it, s, p.board.occupied)].some((q) => Math.max(Math.abs((q & 7) - (k & 7)), Math.abs((q >> 3) - (k >> 3))) <= 1))
    return `close to ${whose} king`;
}
/** Stockfish's lines, by depth: ["cp" or "mate", the score for the side that moved, the moves with that move first]. */
export interface Lines {
  played: Record<string, [string, number, string]>;
  best: Record<string, [string, number, string]>;
  pass?: Record<string, [string, number, string]>; // had they been to move again instead
}
export interface Answer {
  what: string;
  how: string;
  say: string;
  kind: string;
  mech: string;
  mode: "allowed" | "unstopped" | "missed" | "small";
  trust: number;
  of: number;
  worth: number;
  steps: string[];
  show: "played" | "best"; // which move the sentence is about
  alts: any[];
  head: string;
  falls: string[]; // what the better line takes
  takes?: string; // ...with its first move
}
// what one move does, the way a teacher says it: takes, checks, attacks, opens a line, stops guarding
export function does(p: any, m: any, you: any, limit = 2) {
  const n = p.clone();
  n.play(m);
  const me = p.turn,
    foe = opposite(me),
    mine = me === you,
    their = mine ? "their" : "your",
    own = mine ? "your" : "their";
  const it = p.board.get(m.from)!;
  const hits: { s: number; by: number; role: string; open: boolean; g: number }[] = [];
  const now = danger(n, foe),
    was = danger(p, foe);
  for (const s of n.board[foe]) {
    const x = n.board.get(s)!;
    if (x.role === "king") continue;
    for (const f of n.kingAttackers(s, me, n.board.occupied)) {
      const a = n.board.get(f)!;
      if (f !== m.to && p.board.get(f) && attacks(a, f, p.board.occupied).has(s)) continue;
      // (it attacked it from where it stood, too)
      if (f === m.to && p.board.get(s)?.role === x.role && attacks(it, m.from, p.board.occupied).has(s)) continue;
      const g = now.get(s) ?? 0;
      if (g < 1 || (g <= (was.get(s) ?? 0) && f !== m.to)) continue;
      if (!hits.some((h) => h.s === s)) hits.push({ s, by: f, role: x.role, open: f !== m.to, g });
    }
  }
  hits.sort((a, b) => V[b.role as "pawn"] - V[a.role as "pawn"]);
  const big = hits.filter((h) => h.role !== "pawn");
  const use = (big.length ? big : hits).slice(0, limit);
  const t = p.board.get(m.to);
  const parts: string[] = [];
  if (n.isCheck()) parts.push("comes with check");
  const direct = use.filter((h) => !h.open),
    open = use.filter((h) => h.open);
  if (direct.length) parts.push(`attacks ${their} ${direct.map((h) => pieceOn(h.role, h.s)).join(" and ")}`);
  for (const h of open) parts.push(`opens ${own} ${n.board.get(h.by)!.role}'s line to ${their} ${pieceOn(h.role, h.s)}`);
  return {
    parts,
    hits: use,
    all: hits,
    check: n.isCheck(),
    took: t && t.color === foe ? t.role : undefined,
    role: it.role,
    first: parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts.at(-1) : parts[0],
  };
}
function method(b: Chess, L: Lines): Omit<Answer, "head" | "falls"> | undefined {
  const
    you = b.turn,
    them = opposite(you);
  const Ds = ["14", "16", "18", "20"];
  const deep = (o: any) => {
    const k = Object.keys(o)
      .map(Number)
      .sort((a, b) => a - b);
    const d = Ds.filter((x) => o[x]);
    const list = d.length ? d.map((x) => o[x]) : [o[k.at(-1)!]];
    while (list.length < 4) list.push(list.at(-1));
    return list;
  };
  const P = deep(L.played).map((x: any) => walk(b, x[2])),
    B = deep(L.best).map((x: any) => walk(b, x[2]));
  if (P.some((w) => w.moves.length < 1) || B.some((w) => w.moves.length < 1)) return;
  const sc = (x: any) => (x[0] === "mate" ? (x[1] > 0 ? 3000 - x[1] * 10 : -3000 - x[1] * 10) : x[1]);
  const sP = sc(deep(L.played).at(-1)),
    sB = sc(deep(L.best).at(-1));
  const cost = Math.min(900, Math.max(20, sB - sP));
  const played = P[0].moves[0],
    best = B[0].moves[0],
    after = P[0].at[1],
    good = B[0].at[1];
  const pr = P.map((w) => read(w, you)),
    br = B.map((w) => read(w, you));
  const mateP = deep(L.played).filter((x: any) => x[0] === "mate" && x[1] < 0).length,
    mateB = deep(L.best).filter((x: any) => x[0] === "mate" && x[1] > 0).length;
  const c: any[] = [];
  const add = (x: any) => c.push({ alts: [], ...x });
  const same = (ws: any[]) => {
    // the first replies that come up most
    const o = new Map<string, any>();
    for (const w of ws) {
      const m = w.moves[1];
      if (!m) continue;
      const k = m.from + "-" + m.to;
      o.set(k, { m, n: (o.get(k)?.n ?? 0) + 1 });
    }
    return [...o.values()].sort((a, b) => b.n - a.n)[0];
  };
  const reply = same(P);

  // the threat that keeps coming up in one future and not in the other
  const threat = (rs: any[], not: any[], side: string, w0: any[]) => {
    const o = new Map<string, any>();
    rs.forEach((f, i) => {
      const seen = new Set();
      for (const e of f.ev) {
        if (e.side !== side || e.ply > 7 || e.ply === 0) continue;
        const role = e.p.board.get(e.m.from).role;
        const k = role + e.m.to + (e.hit !== undefined ? e.n.board.get(e.hit).role : "k");
        if (seen.has(k)) continue;
        seen.add(k);
        const q = o.get(k) ?? { n: 0, e, w: w0[i], value: e.hit === undefined ? 2 : V[e.n.board.get(e.hit).role] };
        q.n++;
        q.e = e;
        q.w = w0[i];
        o.set(k, q);
      }
    });
    return [...o.entries()]
      .filter(
        ([k, q]) =>
          q.n >= 3 && not.filter((f) => f.ev.some((e: any) => e.side === side && e.p.board.get(e.m.from).role + e.m.to + (e.hit !== undefined ? e.n.board.get(e.hit).role : "k") === k)).length <= 1,
      )
      .map((x) => x[1])
      .sort((a, b) => b.value - a.value || a.e.ply - b.e.ply)[0];
  };
  const tellThreat = (q: any) => {
    const e = q.e;
    const own_ = e.side === "you";
    const t = e.hit === undefined ? undefined : pieceOn(e.n.board.get(e.hit).role, e.hit);
    return `${mv(e.p, e.m, you)} ${t ? `${e.chk ? "is check and " : ""}attacks ${own_ ? "their" : "your"} ${t}` : "is check"}`;
  };
  const theirThreat = threat(pr, br, "them", P);

  // 1. checkmate
  if (mateP >= 3) {
    const n = Math.abs(deep(L.played).at(-1)[1]);
    add({
      kind: "mate",
      mode: "allowed",
      what: "the game: it's checkmate",
      how: reply ? `${cap(mv(after, reply.m, you))} ${n === 1 ? "is checkmate" : "starts it"}` : "",
      worth: 3000,
      n: mateP,
      w: P[3],
      end: P[3].moves.length - 1,
      mech: "mate",
      say: reply ? `${cap(mv(after, reply.m, you))}${n === 1 ? " is checkmate" : `, and it's checkmate in ${n}`}.` : "",
    });
  }
  if (mateB >= 3 && deep(L.best).at(-1)[1] > 4 && !b.board.get(best.to)) {
  } else if (mateB >= 3 && !(deep(L.played).filter((x: any) => x[0] === "mate" && x[1] > 0).length >= 3)) {
    const n = deep(L.best).at(-1)[1];
    add({
      kind: "mateMissed",
      mode: "missed",
      what: "a checkmate",
      how: `${cap(mv(b, best, you, true))} ${n === 1 ? "was checkmate" : "starts it"}`,
      worth: n > 4 ? 150 : 2900,
      n: mateB,
      w: B[3],
      end: B[3].moves.length - 1,
      mech: "mate",
      say: n > 4 ? `${cap(mv(b, best, you, true))} wins by force.` : `You had checkmate${n === 1 ? "" : ` in ${n}`}, with ${mv(b, best, you, true)}.`,
    });
  }

  // 2. material: what falls in one future and not in the other
  const sp = P.map((w) => settle(w, you)),
    sb = B.map((w) => settle(w, you));
  const mp = med(sp.map((x) => x.net)),
    mb = med(sb.map((x) => x.net));
  const fall = (ws: any[], side: any) => {
    // what falls once equal trades are set aside, and which of it matters
    const seen: any[] = [];
    for (const w of ws) {
      const e = settle(w, side).ply;
      const lost: any[] = [],
        won: any[] = [];
      for (let i = 0; i < e; i++) {
        const m = w.moves[i],
          t = w.at[i].board.get(m.to),
          o = w.at[i].board.get(m.from);
        if (isCastling(w.at[i], m)) continue;
        const ep = o.role === "pawn" && (m.from & 7) !== (m.to & 7) && !t;
        if (!t && !ep) continue;
        const role = t?.role ?? "pawn";
        (o.color === side ? won : lost).push({ role, square: m.to, ply: i });
      }
      const n = lead(w.at[e], side) - lead(w.at[0], side);
      if (n > -1) {
        seen.push(undefined);
        continue;
      }
      const left = [...lost];
      for (const x of [...won].sort((a, b) => V[b.role] - V[a.role])) {
        const c = left
          .filter((y) => V[y.role] === V[x.role])
          .sort((a, b) => Math.abs(a.ply - x.ply) - (a.square === x.square ? 1 : 0) - (Math.abs(b.ply - x.ply) - (b.square === x.square ? 1 : 0)) || b.ply - a.ply)[0];
        if (c) {
          left.splice(left.indexOf(c), 1);
          x.used = true;
        }
      }
      const over = won.filter((x) => !x.used && V[x.role] >= 3).sort((a, b) => V[b.role] - V[a.role])[0];
      const big = left.filter((x) => V[x.role] <= -n + (over ? V[over.role] : 2) + 0.5).sort((a, b) => V[b.role] - V[a.role] || a.ply - b.ply)[0] ?? left[0];
      if (!big) {
        seen.push(undefined);
        continue;
      }
      const g: any = { role: big.role, square: big.square };
      if (big.role === "rook" && over && V[over.role] === 3) g.exchange = over.role;
      else if (big.role === "queen" && over) g.forWhat = over.role;
      else if (big.role === "pawn") {
        g.pawns = Math.round(-n);
      }
      seen.push({ w, key: big, g, n });
    }
    const by = new Map<string, any[]>();
    for (const s of seen)
      if (s) {
        const k = s.key.role;
        by.set(k, [...(by.get(k) ?? []), s]);
      }
    const top = [...by.values()].sort((a, b) => b.length - a.length || V[b[0].key.role] - V[a[0].key.role])[0];
    return top && { ...top.at(-1), count: top.length, any: seen.filter(Boolean).length };
  };
  const name = (g: any, key: any, whose: string) =>
    g.exchange
      ? `a rook for a ${g.exchange}`
      : g.forWhat
        ? `${whose} queen for a ${g.forWhat}`
        : g.pawns
          ? g.pawns === 1
            ? `${whose} ${sq(key.square)} pawn`
            : g.pawns === 2
              ? "2 pawns"
              : "several pawns"
          : key
            ? `${whose} ${key.role === "pawn" ? sq(key.square) + " pawn" : key.role}`
            : "material";
  if (
    mb - mp >= 1 &&
    count(
      P.map((_, i) => [sp[i].net]),
      ([n]) => n <= mb - 1,
    ) >= 3
  ) {
    if (mp <= -1) {
      const x = fall(P, you);
      if (x) {
        const w = x.w,
          k = x.key,
          i = k.ply,
          at = w.at[i],
          take = w.moves[i];
        const what = name(x.g, k, "your");
        let idea = ideaOf(
          w.at[1],
          w.moves
            .slice(1)
            .map((m: any) => sq(m.from) + sq(m.to))
            .join(" "),
          i - 1,
        ) as any;
        // was it lost already? (their threat, had you passed; and still there)
        const spot = k.square;
        const pass = L.pass && (Object.values(L.pass).at(-1) as any);
        const flip = b.isCheck() ? undefined : turned(b, them);
        const pw = pass && flip ? walk(flip, pass[2], 6) : undefined;
        const inPass = pw && pw.moves.slice(0, 5).some((m: any, j: number) => j % 2 === 0 && m.to === spot && pw.at[j].board.get(m.to)?.color === you && pw.at[j].board.get(m.to)?.role === k.role);
        const sameFirst = pw && reply && pw.moves[0] && pw.moves[0].to === reply.m.to && pw.moves[0].from === reply.m.from;
        const movedPiece = k.square === played.to && i === 1;
        const wasDanger = danger(b, you).has(spot);
        const already = !movedPiece && origin(w, spot, i) === spot && b.board.get(spot)?.role === k.role && (wasDanger || (inPass && sameFirst));
        const mover = b.board.get(played.from)!;
        const guarded =
          spot !== played.to &&
          !isCastling(b, played) &&
          attacks(mover, played.from, b.board.occupied).has(spot) &&
          !attacks(after.board.get(played.to) ?? mover, played.to, after.board.occupied).has(spot);
        const slider = at.board.get(take.from);
        const opened = i === 1 && slider && ["bishop", "rook", "queen"].includes(slider.role) && between(take.from, spot).has(played.from);
        const rf = reply && reply.n >= 3 && !movedPiece ? forkOf(after, reply.m) : undefined;
        const fk2 =
          rf && rf.hits.length + (rf.check ? 1 : 0) >= 2 && rf.hits.some((h: any) => h.square === spot)
            ? { kind: "fork", by: rf.piece, on: rf.to, hits: [...(rf.check ? ["king"] : []), ...rf.hits.map((h: any) => h.role)].slice(0, 2) }
            : undefined;
        const tookFirst = w.moves[1] && w.at[2]?.isCheck() && i >= 3;
        let how = "",
          mech = "",
          say = "";
        const P0 = pieceOn(k.role, spot),
          mm = mv(b, played, you, true);
        if (fk2) idea = fk2;
        if (movedPiece && !b.board.get(played.to)) {
          mech = "walked";
          how = `You put it on ${sq(spot)}, where it can be taken`;
          say = `Your ${k.role} can be taken on ${sq(spot)}.`;
        } else if (movedPiece) {
          mech = "badTake";
          how = `You took on ${sq(spot)}, and they take back`;
          say = `You took a ${b.board.get(played.to)!.role} on ${sq(spot)}, but it was guarded: you give up more than you win.`;
        } else if (guarded && !wasDanger && i <= 5 && !fk2) {
          mech = "guardLeft";
          how = `The guard left. Your ${mover.role} was guarding ${k.role === "pawn" ? "the " + P0 : "the " + P0}`;
          say = `Your ${mover.role} was guarding the ${P0}. When it leaves, you lose ${what === `your ${k.role}` || what === `your ${P0}` ? "it" : what}.`;
        } else if (opened && !already) {
          mech = "opened";
          how = `Your ${mover.role} moved off the line between their ${slider!.role} and your ${k.role}`;
          say = `Moving the ${mover.role} opens the line to your ${P0}, and you lose ${what === `your ${k.role}` || what === `your ${P0}` ? "it" : what}.`;
        } else if (idea?.kind === "fork") {
          mech = "fork";
          const o = [...new Set(idea.hits as string[])];
          const f = `their ${idea.by} on ${sq(idea.on)} attacks ${o.length === 1 ? `two ${o[0]}s` : `your ${o.join(" and ")}`} at once`;
          how = already ? `A fork that was already there: ${f}` : `A fork: ${f}`;
          say = already ? `Your move doesn't stop the fork on ${sq(idea.on)}: ${f}.` : `You allow a fork: ${f}.`;
        } else if (idea?.kind === "pin" || idea?.kind === "held") {
          mech = "pin";
          how = `Your ${k.role} is pinned, so it can't get away`;
          say = `Your ${k.role} is pinned, so you lose ${what === `your ${k.role}` || what === `your ${P0}` ? "it" : what}.`;
        } else if (idea?.kind === "skewer") {
          mech = "skewer";
          how = `A skewer: your ${idea.front} has to move, and the ${k.role} behind it falls`;
          say = `Their ${idea.by} hits your ${idea.front}. When it moves, the ${k.role} behind it falls.`;
        } else if (idea?.kind === "uncover" || idea?.kind === "check") {
          mech = "discovery";
          how = `A discovered attack`;
          say = `A piece of theirs moves away, and the one behind it wins ${what}.`;
        } else if (idea?.kind === "guard") {
          mech = "guardTaken";
          how = `They take the ${idea.guard} that was guarding it first`;
          say = `They take your ${idea.guard}, the guard, and then ${what} falls.`;
        } else if (idea?.kind === "trap") {
          mech = "trap";
          how = `It has nowhere safe to go`;
          say = `Your ${k.role} gets trapped: it's attacked and has nowhere safe to go.`;
        } else if (already) {
          mech = "left";
          how = `It was already under attack, and your move didn't save it`;
          say = `Your ${P0} was already under attack, and ${mm} didn't save it.`;
        } else if (tookFirst) {
          mech = "checkFirst";
          const cm = cap(mv(w.at[1], w.moves[1], you)).replace(/ to (?=[a-h][1-8]$)/, " goes to ");
          how = `${cm} is check, which gains the time to win it`;
          say = `${cm} with check. While you answer it, they get time to win ${what}.`;
        } else if (idea?.kind === "count") {
          mech = "count";
          how = `It's attacked more times than you guard it`;
          say = `They get more attackers on your ${P0} than you have guards, and you lose ${what === `your ${k.role}` || what === `your ${P0}` ? "it" : what}.`;
        } else if (i === 1) {
          mech = "loose";
          how = `They can simply take it`;
          say = `Their ${slider!.role} takes your ${P0}.`;
        } else {
          mech = "later";
          const hp = i - 2 >= 1 ? w.at[i - 1].board.get(w.moves[i - 2].to) : undefined;
          const h = hp && !w.at[i - 2].board.get(w.moves[i - 2].to) && attacks(hp, w.moves[i - 2].to, w.at[i - 1].board.occupied).has(spot) ? mv(w.at[i - 2], w.moves[i - 2], you) : undefined;
          how = h ? `${cap(h)} goes after it, and you can't hold it` : `It falls once the pieces come off`;
          say = h
            ? `${cap(h)} goes after your ${P0}, and you can't hold it.`
            : `${reply && reply.n >= 3 && i > 1 ? `It turns on ${mv(after, reply.m, you)}. ` : ""}A few moves later, you're ${what === `your ${k.role}` || k.role === "pawn" ? `missing your ${P0}` : `down ${what}`}.`;
        }
        if (mech === "later" && origin(w, spot, i) !== spot && k.role === "pawn") {
          const st = reply && reply.n >= 3 && i > 1 ? mv(after, reply.m, you) : undefined;
          how = st ? `It starts with ${st}` : `${cap(mv(w.at[i], take, you))}, and you don't get it back`;
          say = st ? `After ${st}, ${mv(w.at[i], take, you)} a few moves later, and you're a pawn down.` : `${cap(mv(w.at[i], take, you))}, and you're a pawn down.`;
          mech = "later";
        }
        add({
          kind: "material",
          mode: already ? "unstopped" : "allowed",
          what,
          how,
          say,
          mech,
          worth: (100 * Math.max(1, Math.min(-mp, mb - mp)) + (i <= 1 ? 60 : 0)) * (mech === "later" || i > 5 ? 0.6 : 1),
          n: Math.min(
            x.any,
            count(sp, (y) => y.net <= mb - 1),
          ),
          w,
          end: i,
        });
      }
    }
    if (mb >= 1) {
      const x = fall(B, them);
      if (x) {
        const w = x.w,
          k = x.key,
          i = k.ply,
          take = w.moves[i];
        const what = `the chance to win ${name(x.g, k, "their")}`;
        const win = what.replace("the chance to ", "");
        const idea: any = i === 0 ? undefined : ideaOf(w.at[0], w.moves.map((m: any) => sq(m.from) + sq(m.to)).join(" "), i);
        const P0 = pieceOn(k.role, k.square);
        const bm = mv(b, best, you, true);
        const fk = i > 0 ? forkOf(b, best) : undefined;
        let how = "",
          mech = "",
          say = "";
        if (i === 0) {
          mech = "free";
          how = `Their ${P0} could be taken`;
          say = `You could have ${good.kingAttackers(best.to, them, good.board.occupied).isEmpty() || exchangeGain(b, best) > 0 ? "won" : "taken"} ${win.replace(/^win /, "")}: ${bm}.`;
        } else if (idea?.kind === "fork") {
          mech = "fork";
          const o = [...new Set(idea.hits as string[])];
          how = `A fork: ${o.length === 1 ? `two ${o[0]}s` : `their ${o.join(" and ")}`} at once`;
          say = `${cap(bm)} ${i === 2 ? "is" : "leads to"} a fork${i === 2 ? ": it attacks" : " of"} ${o.length === 1 ? `two ${o[0]}s` : `their ${o.join(" and ")}`}${i === 2 ? " at once" : ""}.`;
        } else if (fk) {
          mech = "fork";
          const h = [...(fk.check ? ["king"] : []), ...fk.hits.map((h: any) => h.role)].slice(0, 2);
          how = h[0] === h[1] ? `It attacks two ${h[0]}s at once` : `It attacks their ${h.join(" and ")} at once`;
          say = `${cap(bm)} attacks ${h[0] === h[1] ? `two ${h[0]}s` : `their ${h.join(" and ")}`} at once, and wins ${win.replace(/^win /, "")}.`;
        } else {
          mech = idea?.kind ?? "later";
          const t: any = {
            pin: `Their ${k.role} is pinned, so it can't get away`,
            held: `Their ${k.role} is pinned, so it can't get away`,
            skewer: `Their ${idea?.front} has to move, and the ${k.role} behind it falls`,
            uncover: `A discovered attack on their ${k.role}`,
            check: `A discovered check wins time to take their ${k.role}`,
            guard: `You take the ${idea?.guard} that guards it first`,
            trap: `Their ${k.role} has nowhere safe to go`,
            count: `You get more attackers on it than they have guards`,
            ...(good.kingAttackers(k.square, them, good.board.occupied).isEmpty() ? { loose: `Nothing guards their ${P0}` } : {}),
          };
          how = t[mech] ?? `${cap(bm)} goes after it`;
          say = t[mech]
            ? `${cap(bm)} wins ${win.replace(/^win /, "")}. ${how}.`
            : x.g.exchange || x.g.forWhat
              ? `${cap(bm)} wins ${win.replace(/^win /, "")}.`
              : mech === "loose"
                ? `${cap(bm)} wins ${win.replace(/^win /, "")}.`
                : `${cap(bm)} goes after ${win.replace(/^win /, "")}, and they can't hold on to it.`;
        }
        if (i > 0 && origin(w, k.square, i) !== k.square && !idea && !fk) {
          mech = "later";
          const dg = [...danger(good, them)].find(([q]) => good.board.get(q)!.role === k.role);
          const taker = w.at[i].board.get(take.from)!;
          const pr_ = k.role === "pawn" ? "a pawn" : x.g.forWhat ? `it for a ${x.g.forWhat}` : `their ${k.role}`;
          if (dg && k.role !== "pawn") {
            how = `${cap(bm)} attacks it`;
            say = `${cap(bm)} attacks their ${pieceOn(k.role, dg[0])}, and you win ${x.g.forWhat ? pr_ : "it"}.`;
          } else if (taker.role === "king" && b.board.get(best.from)!.role === "king") {
            how = `Your king gets there in time`;
            say = `${cap(bm)} brings your king over in time to win ${pr_} on ${sq(k.square)}.`;
          } else {
            how = `Your ${taker.role} ends up taking on ${sq(k.square)}`;
            say = `After ${bm}, your ${taker.role} ends up winning ${pr_} on ${sq(k.square)}.`;
          }
        }
        add({
          kind: "missedMaterial",
          mode: "missed",
          what,
          how,
          say,
          mech: "miss-" + mech,
          worth:
            (100 * (mb - Math.max(0, mp)) + (i === 0 ? 80 : 0)) *
            ((mech === "later" || i > 4) && !(i === 2 && good.board.get(best.to) && attacks(good.board.get(best.to)!, best.to, good.board.occupied).has(k.square)) ? 0.6 : 1),
          n: Math.min(
            x.any,
            count(sb, (y) => y.net >= mp + 1),
          ),
          w,
          end: i,
          best: true,
        });
      }
    }
  }

  {
    const t = b.board.get(best.to);
    const g = t && t.color === them ? exchangeGain(b, best) : 0;
    if (t && g >= 1 && mb - Math.max(0, mp) >= 1 && !c.some((x) => x.kind === "missedMaterial" && x.end === 0))
      add({
        kind: "missedMaterial",
        mode: "missed",
        what: `the chance to win their ${t.role === "pawn" ? sq(best.to) + " pawn" : t.role}`,
        how: `Their ${pieceOn(t.role, best.to)} could be taken`,
        say: `You could have won their ${t.role === "pawn" ? sq(best.to) + " pawn" : t.role}: ${mv(b, best, you, true)}.`,
        mech: "miss-free",
        worth: 100 * Math.min(g, V[t.role]) + 60,
        n: count(sb, (y) => y.net >= 1),
        w: B[3],
        end: 0,
        best: true,
      });
  }
  const bare = (p: any) => p.board.occupied.diff(p.board.pawn).diff(p.board.king).isEmpty();
  if (!bare(b) && count(P, (w: any) => w.at.slice(1, 5).some(bare)) >= 3 && count(B, (w: any) => w.at.slice(1, 5).some(bare)) <= 1 && cost >= 100)
    add({
      kind: "pawnEnding",
      mode: "allowed",
      what: sP < -250 ? "the draw" : "the win",
      how: "You trade the last pieces, and the pawn ending is worse for you",
      say: `That trade leads to a pawn ending${sP < -250 ? " you can't hold" : " that isn't as good"}. Keep the ${b.board.get(best.from)!.role === "king" ? "pieces" : b.board.get(best.from)!.role} on.`,
      mech: "pawnEnding",
      worth: 400,
      n: 4,
      w: P[3],
      end: P[3].at.findIndex(bare) - 1,
    });
  // their first reply hits two things, or hits one through the king
  if (reply && reply.n >= 3) {
    const a2 = afterMove(after, reply.m),
      it = a2.board.get(reply.m.to)!;
    const inB = count(B, (w: any) => w.moves[1] && w.moves[1].from === reply.m.from && w.moves[1].to === reply.m.to);
    const rm = cap(mv(after, reply.m, you));
    if (inB <= 1 && it) {
      const fk = forkOf(after, reply.m);
      const k = a2.board.kingOf(you)!;
      const through =
        a2.isCheck() && ["bishop", "rook", "queen"].includes(it.role)
          ? [...attacks(it, reply.m.to, a2.board.occupied.without(k)).intersect(a2.board[you])].find((s) => between(reply.m.to, s).has(k) && V[a2.board.get(s)!.role] > V[it.role])
          : undefined;
      if (through !== undefined) {
        const r_ = a2.board.get(through)!.role;
        add({
          kind: "skewerKing",
          mode: "allowed",
          what: `your ${r_} for a ${it.role}`,
          how: `A skewer: ${mv(after, reply.m, you)} is check, and your ${r_} is behind the king`,
          say: `${rm} is check. When your king moves, the ${r_} behind it falls.`,
          mech: "skewer",
          worth: 100 * (V[r_] - V[it.role]) + 60,
          n: reply.n,
          w: P[3],
          end: 3,
        });
      } else if (fk && reply.m.to !== played.to) {
        const tk = after.board.get(reply.m.to)?.role;
        const h = [...(fk.check ? ["king"] : []), ...fk.hits.map((x: any) => x.role)].slice(0, 2);
        add({
          kind: "forkReply",
          mode: "allowed",
          what: "a double attack",
          how: `${rm} attacks ${h[0] === h[1] ? `two ${h[0]}s` : `your ${h.join(" and ")}`} at once`,
          say: tk
            ? `${rm.replace(/ takes on .*/, "")} takes your ${pieceOn(tk, reply.m.to)} and hits ${h[0] === h[1] ? `two ${h[0]}s` : `your ${h.join(" and ")}`} at once.`
            : `You allow a fork: ${mv(after, reply.m, you)} attacks ${h[0] === h[1] ? `two ${h[0]}s` : `your ${h.join(" and ")}`} at once.`,
          mech: "fork",
          worth: tk ? 160 : 115,
          n: reply.n,
          w: P[3],
          end: 1,
        });
      }
    }
  }

  // pawns that queen
  {
    const q = (ws: any[], side: any) =>
      ws
        .map((w: any) => {
          const j = w.moves.findIndex((m: any, j: number) => m.promotion && w.at[j].turn === side && j < 11);
          if (j < 0) return;
          const nx = w.moves[j + 1];
          if (nx && nx.to === w.moves[j].to) return;
          return { w, j };
        })
        .filter(Boolean) as any[];
    const a = q(P, them),
      z = q(B, them);
    if (a.length >= 3 && z.length <= 1) {
      const { w, j } = a.at(-1);
      add({
        kind: "queens",
        mode: "unstopped",
        what: "their pawn queens",
        how: `Nothing stops their pawn from reaching ${sq(w.moves[j].to)}`,
        say: `Your move doesn't stop their pawn. It queens on ${sq(w.moves[j].to)}.`,
        mech: "queens",
        worth: 800,
        n: a.length,
        w,
        end: j,
      });
    }
    const a2 = q(B, you),
      z2 = q(P, you);
    if (a2.length >= 3 && z2.length <= 1) {
      const { w, j } = a2.at(-1);
      add({
        kind: "queensMissed",
        mode: "missed",
        what: "a new queen",
        how: `After ${mv(b, best, you, true)}, your pawn gets to ${sq(w.moves[j].to)}`,
        say: `${cap(mv(b, best, you, true))} gets your pawn through to ${sq(w.moves[j].to)}.`,
        mech: "queens",
        worth: 700,
        n: a2.length,
        w,
        end: j,
        best: true,
      });
    }
    const t = b.board.get(best.to);
    const far = (s: number) => (them === "white" ? s >> 3 : 7 - (s >> 3));
    if (t?.role === "pawn" && t.color === them && far(best.to) >= 5 && cost >= 150 && best.to !== played.to)
      add({
        kind: "stopPawn",
        mode: "missed",
        what: "the chance to stop their pawn",
        how: `It's ${7 - far(best.to) === 1 ? "one step" : "two steps"} from queening`,
        say: `Take the ${sq(best.to)} pawn before it can queen: ${mv(b, best, you, true)}.`,
        mech: "stopPawn",
        worth: 420,
        n: 4,
        w: B[3],
        end: 0,
        best: true,
      });
  }
  // the better move stops them castling
  {
    const kh = (p: any) => [...p.castles.castlingRights].some((s: number) => s >> 3 === (them === "white" ? 0 : 7));
    if (good.isCheck() && kh(b) && b.board.queen.size() === 2) {
      const l = count(B, (w: any) => w.moves[1] && w.at[1].board.get(w.moves[1].from).role === "king");
      const ca = pr.filter((f) => f.castled.them).length;
      if (l >= 3)
        add({
          kind: "theirCastle",
          mode: "missed",
          what: "the chance to keep their king in the middle",
          how: `${cap(mv(b, best, you, true))} is check, and their king has to move`,
          say: `${cap(mv(b, best, you, true))} comes with check, and they can't castle any more.${ca >= 3 ? " After your move, they castle." : ""}`,
          mech: "theirCastle",
          worth: 110,
          n: l,
          w: B[3],
          end: 1,
          best: true,
        });
    }
  }

  {
    const pinOf = (p: any, m: any, side: any) => {
      const it = p.board.get(m.to);
      if (!it || !["bishop", "rook", "queen"].includes(it.role)) return;
      let best_: any;
      for (const s of attacks(it, m.to, p.board.occupied).intersect(p.board[side])) {
        const f = p.board.get(s);
        if (f.role === "king" || f.role === "pawn") continue;
        const back = [...attacks(it, m.to, p.board.occupied.without(s)).intersect(p.board[side])].find((q) => between(m.to, q).has(s));
        if (back === undefined) continue;
        const g = p.board.get(back);
        if (!(g.role === "king" || (V[g.role] > V[f.role] && V[g.role] > V[it.role]))) continue;
        const loses = V[f.role] > V[it.role] || exchangeGain(turned(p, opposite(side)), { from: m.to, to: s }) >= 1;
        const w = (g.role === "king" ? 70 : 55) + (loses ? 100 * Math.max(1, V[f.role] - V[it.role]) : 0);
        if (!best_ || w > best_.w) best_ = { s, back, f: f.role, g: g.role, w, it: it.role, loses };
      }
      return best_;
    };
    if (reply && reply.n >= 3 && !isCastling(after, reply.m)) {
      const a2 = afterMove(after, reply.m);
      const x = pinOf(a2, reply.m, you);
      const safe = !danger(a2, them).has(reply.m.to) || danger(a2, them).get(reply.m.to)! < 1;
      const inB = count(B, (w: any) => [1, 3].some((j) => w.moves[j] && w.moves[j].to === reply.m.to && w.moves[j].from === reply.m.from));
      if (x && safe && inB <= 1)
        add({
          kind: "pinned",
          mode: "allowed",
          what: x.loses ? `your ${x.f}` : "a free piece",
          how: `${cap(mv(after, reply.m, you))} pins it to your ${x.g}`,
          say: `${cap(mv(after, reply.m, you))} pins your ${pieceOn(x.f, x.s)} to your ${x.g}.${V[x.f] > V[x.it] ? ` You can't save the ${x.f}.` : ""}`,
          mech: "pin",
          worth: x.w,
          n: reply.n,
          w: P[3],
          end: x.loses ? 3 : 1,
        });
      if (inB <= 1 && !a2.isCheck())
        for (const s of a2.board[you]) {
          const r_ = a2.board.get(s)!.role;
          if (!["knight", "bishop", "rook", "queen"].includes(r_)) continue;
          const was = s === played.to ? undefined : turned(after, you);
          if (!stuck(a2, s) || (was && stuck(was, s)) || [...a2.dests(s)].length > 3) continue;
          if (s !== played.to && !danger(a2, you).has(s)) continue;
          add({
            kind: "shutIn",
            mode: "allowed",
            what: `your ${r_}'s way out`,
            how: `${cap(mv(after, reply.m, you))} shuts it in`,
            say: `Your ${r_} gets stuck on ${sq(s)}: after ${mv(after, reply.m, you)}, it has no safe way out.`,
            mech: "trap",
            worth: danger(a2, you).has(s) ? 100 * V[r_] - 100 : 130,
            n: reply.n,
            w: P[3],
            end: 1,
          });
          break;
        }
    }
    const y = isCastling(b, best) ? undefined : pinOf(good, best, them);
    const yy = isCastling(b, played) ? undefined : pinOf(after, played, them);
    if (y && !yy && !b.board.get(best.to) && !danger(good, you).has(best.to))
      add({
        kind: "pins",
        mode: "missed",
        what: y.loses ? `the chance to win their ${y.f}` : "a pin",
        how: `${cap(mv(b, best, you, true))} pins their ${y.f} to their ${y.g}`,
        say: `${cap(mv(b, best, you, true))} pins their ${pieceOn(y.f, y.s)} to their ${y.g}.`,
        mech: "pin",
        worth: y.w,
        n: 4,
        w: B[3],
        end: 0,
        best: true,
      });
  }

  // 3. the king: check after check, castling lost
  const ck = med(pr.map((f) => f.checks)),
    cb = med(br.map((f) => f.checks));
  const kingMoved = b.board.get(played.from)?.role === "king";
  if (ck >= 2 && ck - cb >= 2 && count(pr, (f) => f.checks >= 2) >= 3) {
    const opened =
      count(P, (w: any) => {
        const i = read(w, you).firstCheck;
        const m = w.moves[i];
        if (!m) return false;
        const k = w.at[i].board.kingOf(you);
        return between(m.to, k).has(played.from);
      }) >= 3;
    add({
      kind: "checks",
      mode: "allowed",
      what: sB >= 250 && sP < 120 ? "the win" : "a safe king",
      how: kingMoved ? `Your king steps onto a square where they can keep giving check` : opened ? `Your ${b.board.get(played.from)!.role} opened a line to your king` : `They get check after check`,
      say: kingMoved ? `Your king walks into check after check.${sB >= 250 && sP < 120 ? " That lets the win go." : ""}` : `They get check after check, and you're busy answering them.`,
      mech: "checks",
      worth: 55 * (ck - cb) + (kingMoved ? 120 : 0),
      n: count(pr, (f) => f.checks >= 2),
      w: P[3],
      end: Math.min(P[3].moves.length - 1, pr[3].firstCheck + 2),
    });
  }
  const lostCastle = (ws: any[], r: any[]) =>
    ws
      .map((w, i) => {
        if (r[i].castled.you) return;
        for (let j = 1; j < Math.min(w.moves.length, 7); j++)
          if (w.at[j].turn === you && w.at[j].board.get(w.moves[j].from).role === "king" && !isCastling(w.at[j], w.moves[j]) && r[i].canCastle) return { w, j };
      })
      .filter(Boolean) as any[];
  if (br[0].canCastle && !b.isCheck()) {
    const l = lostCastle(P, pr),
      l2 = lostCastle(B, br);
    const own = kingMoved && !isCastling(b, played);
    const queens = b.board.queen.size() === 2;
    if (queens && own && !(b.board.get(best.from)?.role === "king" && !isCastling(b, best)))
      add({
        kind: "castle",
        mode: "allowed",
        what: "the right to castle",
        how: "Your king moved",
        say: "Moving the king costs you the right to castle.",
        mech: "kingMoved",
        worth: 75,
        n: 4,
        w: P[3],
        end: 0,
      });
    else if (queens && l.length >= 3 && l2.length <= 1 && l.at(-1).w.at[Math.min(l.at(-1).w.moves.length, 8)].board.queen.size() > 0) {
      const { w, j } = l.at(-1);
      const chk = w.at[j].isCheck();
      const m = w.moves[j - 1];
      const op = chk && between(m.to, w.at[j].board.kingOf(you)).has(played.from);
      add({
        kind: "castle",
        mode: "allowed",
        what: "the right to castle",
        how: chk
          ? op
            ? `Your ${b.board.get(played.from)!.role} moved, and that opened the line to your king. ${cap(mv(w.at[j - 1], m, you))} is check`
            : `${cap(mv(w.at[j - 1], m, you))} is check, and your king has to deal with it`
          : "Your king ends up having to move",
        say: chk
          ? op
            ? `Moving the ${b.board.get(played.from)!.role} opens the line to your king. The check costs you the right to castle.`
            : `${cap(mv(w.at[j - 1], m, you))} comes with check, and that costs you the right to castle.`
          : "Your king ends up having to move, so you can't castle.",
        mech: op ? "lineOpened" : "check",
        worth: 110,
        n: l.length,
        w,
        end: j,
      });
    }
  }
  // castled onto an open file
  if (isCastling(b, played) && !isCastling(b, best)) {
    const k = after.board.kingOf(you)!;
    const f = k & 7;
    const openF = ![...after.board.pieces(you, "pawn")].some((s) => (s & 7) === f);
    const n = count(P, (w: any) => w.moves.slice(1, 8).some((m: any, j: number) => j % 2 === 0 && ["rook", "queen"].includes(w.at[j + 1].board.get(m.from).role) && (m.to & 7) === f));
    if (openF && n >= 3)
      add({
        kind: "kingFile",
        mode: "allowed",
        what: "a safe king",
        how: `You castled onto the ${"abcdefgh"[f]}-file, which has no pawn of yours on it, and they aim at it`,
        say: `You give up a safe king by castling onto an open file, where they come straight at you.`,
        mech: "openFile",
        worth: 120,
        n,
        w: P[3],
        end: P[3].moves.findIndex((m: any, j: number) => j % 2 === 1 && (m.to & 7) === f),
      });
  }
  // the bishop that guards your king's squares (on g2, behind the g3 pawn), swapped for a knight
  const wing = guardBishop(b, played);
  const keeps = (m: any) => B.every((w) => w.at[Math.min(3, w.at.length - 1)].board.pieces(you, "bishop").size() >= b.board.pieces(you, "bishop").size()) && b.board.get(m.from)?.role !== "king";
  if (wing !== undefined && P[0].moves[1]?.to === played.to && cost >= 40 && keeps(best))
    add({
      kind: "guardBishop",
      mode: "allowed",
      what: "the bishop by your king",
      how: "That bishop guards the squares around your king",
      say: `With your ${sq(played.from)} bishop gone, the ${wing} squares around your king are weak.`,
      mech: "guardBishop",
      worth: 85,
      n: 4,
      w: P[3],
      end: 1,
    });
  // castling later in the better line isn't the reason, however often it comes: what the better move does itself is
  if (count(br, (f) => f.castled.you) >= 3 && !count(pr, (f) => f.castled.you) && br[0].canCastle && !c.some((x) => x.kind === "castle")) {
    const plain = { mode: "missed", worth: 75, n: count(br, (f) => f.castled.you), w: B[3], end: br[3].castled.youAt ?? 0, best: true };
    const it = b.board.get(best.from)!;
    const next = count(B, (w: any) => w.moves[2] && isCastling(w.at[2], w.moves[2])) >= 3 ? ", and castling comes next" : "";
    const atHome = best.from >> 3 === (you === "white" ? 0 : 7);
    if (isCastling(b, best))
      add({ ...plain, kind: "castleSoon", what: "a safe king", how: "You could castle now, and after your move you don't get round to it", say: "Castle first. After your move, you don't get the time to.", mech: "castleSoon" });
    else if (!b.board.get(best.to) && it.role === "pawn" && [27, 28, 35, 36].includes(best.to))
      add({ ...plain, kind: "takeCentre", what: "the centre", how: "The centre was there to take", say: `${cap(mv(b, best, you, true))} takes space in the centre${next}.`, mech: "takeCentre" });
    else if (!b.board.get(best.to) && atHome && (it.role === "knight" || it.role === "bishop"))
      add({ ...plain, kind: "develop", what: "development", how: `Your ${it.role} was still at home`, say: `${cap(mv(b, best, you, true))} develops your ${it.role}${next}.`, mech: "develop" });
  }

  // 4. time: chased, or back where it came from; and what they did with it
  const spent = (w: any) => {
    // what their moves got them while you lost time
    const g: string[] = [];
    for (let j = 1; j < Math.min(w.moves.length, 8); j += 2) {
      const m = w.moves[j],
        p = w.at[j],
        it = p.board.get(m.from);
      if (isCastling(p, m)) g.push("castle");
      else if (it.role === "pawn" && [27, 28, 35, 36].includes(m.to)) g.push("centre");
      else if ((it.role === "knight" || it.role === "bishop") && m.from >> 3 === (them === "white" ? 0 : 7)) g.push("develop");
    }
    return [...new Set(g)];
  };
  const gotOnly = (k: string) => count(P, (w: any) => spent(w).includes(k)) >= 3 && count(B, (w: any) => spent(w).includes(k)) <= 2;
  const use = gotOnly("centre")
    ? "centre"
    : gotOnly("castle")
      ? "castle"
      : count(P, (w: any) => spent(w).includes("develop")) >= 3
        ? "develop"
        : count(P, (w: any) => spent(w).includes("centre")) >= 3
          ? "centre"
          : undefined;
  const useSay: any = { centre: "they take the centre in the meantime", castle: "they use the time to castle", develop: b.fullmoves <= 15 ? "they bring out their pieces in the meantime" : "that costs you time" };
  const useWhat: any = { centre: "the centre", castle: "time: they castle", develop: "a tempo" };
  const backs = pr.filter((f) => f.back?.own && f.back.ply <= 6),
    backB = br.filter((f) => f.back?.own && f.back.ply <= 6);
  const own = (f: any) => f.chased.find((x: any) => x.side === "you" && x.ply === 1 && x.from === (isCastling(b, played) ? -1 : played.to) && !x.took);
  const chasedOwn = pr.filter(own);
  if (backs.length >= 3 && backB.length <= 1) {
    const f = backs.at(-1)!;
    const ch = own(f) || f.chased.find((x: any) => x.side === "you" && x.to === f.back.square);
    const role = f.back.role;
    const w = P[pr.indexOf(f)];
    add({
      kind: "time",
      mode: "allowed",
      what: use ? useWhat[use] : "time",
      how: `Your ${role} ${ch ? "gets chased" : "goes"} back to ${sq(f.back.square)}, where it came from`,
      say: `Your ${role} ${ch ? "gets chased back" : "goes out and comes back"}${use ? `, and ${useSay[use]}` : ", so you've lost time"}.`,
      mech: ch ? "chasedBack" : "back",
      worth: 80,
      n: backs.length,
      w,
      end: f.back.ply,
    });
  } else if (chasedOwn.length >= 3 && b.board.get(played.from)?.role !== "pawn") {
    const f = chasedOwn.at(-1)!;
    const x = own(f);
    const w = P[pr.indexOf(f)];
    const with_ = x.develops ? `Their ${x.byRole} comes out and attacks it` : `Their ${x.byRole} attacks it`;
    add({
      kind: "time",
      mode: "allowed",
      what: x.develops ? "a tempo" : use ? useWhat[use] : "a tempo",
      how: `${with_}, and it has to move again`,
      say: x.develops
        ? `Your ${x.role} becomes a target: they develop with tempo, and it has to move again.`
        : `Your ${x.role} gets chased straight away${use ? `, and ${useSay[use]}` : ", which costs you a tempo"}.`,
      mech: x.develops ? "developTempo" : "chased",
      worth: x.develops ? 85 : 65,
      n: chasedOwn.length,
      w,
      end: 2,
    });
  }

  // one piece, two moves: it goes somewhere it can't stay
  if (!isCastling(b, played) && !["pawn", "king"].includes(b.board.get(played.from)!.role) && !c.some((x) => x.kind === "time")) {
    const again = (ws: any[], m0: any) =>
      ws
        .map((w: any) => {
          for (let j = 2; j < Math.min(w.moves.length, 7); j += 2)
            if (w.moves[j].from === m0.to && w.at[j].board.get(m0.to)?.color === you && !w.at[j].board.get(w.moves[j].to)?.role) return { w, j, to: w.moves[j].to };
        })
        .filter(Boolean) as any[];
    const a = again(P, played),
      a2 = isCastling(b, best) ? [] : again(B, best);
    const role = b.board.get(played.from)!.role;
    if (a.length >= 3 && a2.length <= 1 && count(P, (w: any) => w.at.length > 6) >= 3) {
      const t = a.at(-1);
      const direct = b.isLegal({ from: played.from, to: t.to });
      add({
        kind: "time",
        mode: "allowed",
        what: "a tempo",
        how: `Your ${role} can't stay on ${sq(played.to)}: it soon moves again, to ${sq(t.to)}`,
        say: direct
          ? `Your ${role} goes to ${sq(played.to)}, then has to move again to ${sq(t.to)}. It could have gone there in one move.`
          : `Your ${role} can't stay on ${sq(played.to)}. It has to move again, and that costs you a tempo.`,
        mech: "twice",
        worth: direct ? 75 : 62,
        n: a.length,
        w: t.w,
        end: t.j,
      });
    }
  }
  // their reply hits something else of yours, and it has to move: only after your move
  {
    const k = (f: any) => f.chased.find((x: any) => x.side === "you" && x.ply === 1 && x.from !== played.to && !x.took);
    const a = pr.filter(k),
      z = br.filter((f) => f.chased.some((x: any) => x.side === "you" && x.ply <= 3 && a.length && x.role === k(a[0]).role));
    if (a.length >= 3 && z.length <= 1) {
      const x = k(a.at(-1)!);
      const w = P[pr.indexOf(a.at(-1)!)];
      const m = mv(after, x.by, you);
      add({
        kind: "push",
        mode: "unstopped",
        what: x.develops ? "a tempo" : x.pawn && [27, 28, 35, 36].includes(x.by.to) ? "the centre" : "a tempo",
        how: `${cap(m)} chases your ${x.role}, and it has to move`,
        say: `Your move leaves them time for ${m.replace(/^their /, "")}, which chases your ${x.role}${x.develops ? " and brings out a piece" : x.pawn && [27, 28, 35, 36].includes(x.by.to) ? " and takes the centre" : ""}.`,
        mech: x.develops ? "developTempo" : "push",
        worth: x.pawn ? 88 : 78,
        n: a.length,
        w,
        end: 2,
      });
    }
  }
  // the better move is a pawn break: it takes on their pawns, and pawns come off
  {
    const it = b.board.get(best.from)!;
    if (it.role === "pawn" && !b.board.get(best.to) && (best.from & 7) === (best.to & 7)) {
      const hit = [...attacks(it, best.to, good.board.occupied)].filter((s) => good.board.get(s)?.color === them && good.board.get(s)?.role === "pawn");
      const off = count(B, (w: any) =>
        w.moves.slice(1, 7).some((m: any, j: number) => {
          const o = w.at[j + 1].board.get(m.from),
            t = w.at[j + 1].board.get(m.to);
          return o?.role === "pawn" && t?.role === "pawn" && (m.to === best.to || hit.includes(m.to));
        }),
      );
      if (hit.length && off >= 3)
        add({
          kind: "break",
          mode: "missed",
          what: [2, 3, 4, 5].includes(best.to & 7) ? "your share of the centre" : "a pawn break",
          how: `Pawn to ${sq(best.to)} is a pawn break: it hits their ${sq(hit[0])} pawn`,
          say: `Pawn to ${sq(best.to)} is the pawn break here: it challenges their ${sq(hit[0])} pawn${[2, 3, 4, 5].includes(best.to & 7) ? " and fights for the centre" : ""}.`,
          mech: "break",
          worth: 70,
          n: off,
          w: B[3],
          end: 1,
          best: true,
        });
    }
  }
  // the better move is the first step of a journey
  {
    const it = b.board.get(best.from)!;
    if (it.role !== "pawn" && it.role !== "king" && !isCastling(b, best)) {
      const goal = B.map((w: any) => {
        let s = best.to,
          n = 0,
          j0 = 0;
        for (let j = 2; j < Math.min(w.moves.length, 7); j += 2)
          if (w.moves[j].from === s && w.at[j].board.get(s)?.role === it.role && !w.at[j].board.get(w.moves[j].to)) {
            s = w.moves[j].to;
            n++;
            j0 = j;
          }
        return n ? { s, n, j0, w } : undefined;
      });
      const m = new Map<number, number>();
      for (const g of goal) if (g) m.set(g.s, (m.get(g.s) ?? 0) + 1);
      const top = [...m].sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] >= 3 && top[0] !== best.from && !b.isLegal({ from: best.from, to: top[0] })) {
        const g = goal.filter((g) => g?.s === top[0]).at(-1)!;
        const aim = aims(g.w.at[g.j0 + 1], top[0], "their");
        if (aim)
          add({
            kind: "journey",
            mode: "missed",
            what: `a better square for your ${it.role}`,
            how: `${cap(mv(b, best, you, true))} is the first step to ${sq(top[0])}`,
            say: `${cap(mv(b, best, you, true))} starts your ${it.role} on its way to ${sq(top[0])}, ${aim}.`,
            mech: "journey",
            worth: 58,
            n: top[1],
            w: g.w,
            end: g.j0,
            best: true,
          });
      }
    }
  }

  {
    const it = b.board.get(best.from)!;
    const rk = (q: number) => (you === "white" ? q >> 3 : 7 - (q >> 3));
    if (it.role === "rook" && rk(best.to) === 6 && rk(best.from) !== 6) {
      const two = [...good.board.pieces(you, "rook")].filter((q) => rk(q) === 6).length === 2;
      add({
        kind: "seventh",
        mode: "missed",
        what: two ? "two rooks on the seventh rank" : "a rook on the seventh rank",
        how: `${cap(mv(b, best, you, true))} puts ${two ? "both rooks" : "your rook"} there`,
        say: `${cap(mv(b, best, you, true))} puts ${two ? "both your rooks" : "your rook"} on the seventh rank, where ${two ? "they attack" : "it attacks"} their pawns from the side.`,
        mech: "seventh",
        worth: 60,
        n: 4,
        w: B[3],
        end: 0,
        best: true,
      });
    }
  }
  const runs = (s: number) => {
    const l = B.filter((w: any) => w.moves[1]);
    return l.filter((w: any) => w.moves[1].from === s).length >= 3 ? "it has to move" : "they have to answer";
  };
  {
    const n = danger(good, them),
      o = danger(b, them),
      q = danger(after, them);
    if (!good.isCheck() && !b.board.get(best.to) && !isCastling(b, best)) {
      const x = [...n].filter(([s, g]) => g > (o.get(s) ?? 0) + 0.5 && !q.has(s)).sort((a, b) => V[good.board.get(b[0])!.role] - V[good.board.get(a[0])!.role])[0];
      if (x) {
        const t = good.board.get(x[0])!.role,
          it = b.board.get(best.from)!;
        const dv = (it.role === "knight" || it.role === "bishop") && best.from >> 3 === (you === "white" ? 0 : 7);
        const ans = count(B, (w: any) => !!w.moves[1] && !danger(w.at[2], them).has(x[0]));
        const falls = count(B, (w: any) => w.moves.slice(2, 7).some((m: any, j: number) => j % 2 === 0 && m.to === x[0]));
        if (ans >= 3 || falls >= 3)
          add({
            kind: "hits",
            mode: "missed",
            what: falls >= 3 ? `the chance to go after the ${pieceOn(t, x[0])}` : "a tempo",
            how: `${cap(mv(b, best, you, true))} attacks their ${pieceOn(t, x[0])}, and they have to answer`,
            say: dv
              ? `${cap(mv(b, best, you, true))} develops with tempo: it attacks their ${pieceOn(t, x[0])}, and ${runs(x[0])}.`
              : falls >= 3 && ans < 3
                ? `${cap(mv(b, best, you, true))} goes after their ${pieceOn(t, x[0])}, and it falls.`
                : `${cap(mv(b, best, you, true))} attacks their ${pieceOn(t, x[0])}, and ${runs(x[0])}.${theirThreat ? ` After your move, ${tellThreat(theirThreat)}.` : ""}`,
            mech: "tempoMissed",
            worth: ({ queen: 95, rook: 84, bishop: 76, knight: 76, pawn: 66 } as any)[t] + (dv ? 12 : 0),
            n: Math.max(ans, falls),
            w: B[3],
            end: falls >= 3 ? 2 : 1,
            best: true,
          });
      }
    }
  }
  if (reply && reply.n >= 3 && !after.board.get(reply.m.to) && !isCastling(after, reply.m)) {
    const it = after.board.get(reply.m.from)!;
    const far = them === "white" ? reply.m.to >> 3 : 7 - (reply.m.to >> 3);
    const inB = count(B, (w: any) => [1, 3].some((j) => w.moves[j] && w.moves[j].to === reply.m.to && w.at[j].board.get(w.moves[j].from).role === it.role));
    const a2 = afterMove(after, reply.m);
    if (
      ["knight", "bishop", "queen", "rook"].includes(it.role) &&
      far >= 4 &&
      inB <= 1 &&
      !a2.isCheck() &&
      !danger(a2, them).has(reply.m.to) &&
      (aims(a2, reply.m.to, "your") ||
        ![...a2.board.pieces(you, "pawn")].some((q) => Math.abs((q & 7) - (reply.m.to & 7)) === 1 && (you === "white" ? q >> 3 < reply.m.to >> 3 : q >> 3 > reply.m.to >> 3)))
    )
      add({
        kind: "getsIn",
        mode: "unstopped",
        what: `the ${sq(reply.m.to)} square`,
        how: `Their ${it.role} gets in on ${sq(reply.m.to)}`,
        say: `Your move lets their ${it.role} into ${sq(reply.m.to)}, ${aims(a2, reply.m.to, "your") ?? "where no pawn of yours can chase it away"}.`,
        mech: "getsIn",
        worth: 60,
        n: reply.n,
        w: P[3],
        end: 1,
      });
  }

  // 5. the initiative: who makes the threats
  const th = (f: any) => f.threats.you - f.threats.them;
  const tp = med(pr.map(th)),
    tb = med(br.map(th));
  if (tb - tp >= 2 && count(pr, (f) => th(f) <= tb - 2) >= 3) {
    const bf = good.isCheck()
      ? undefined
      : (() => {
          const n = danger(good, them),
            o = danger(b, them);
          const x = [...n].find(([s, g]) => g > (o.get(s) ?? 0) + 0.5);
          return x && good.board.get(x[0]) ? pieceOn(good.board.get(x[0])!.role, x[0]) : undefined;
        })();
    const bm = mv(b, best, you, true);
    const perp = Math.abs(sB) <= 40 && sP < -120 && count(br, (f) => f.ev.filter((e: any) => e.side === "you" && e.chk).length >= 3) >= 3;
    if (perp)
      add({
        kind: "perpetual",
        mode: "missed",
        what: "the draw",
        how: `You could have kept giving check, starting with ${bm}`,
        say: `You could have held the game by giving check again and again, starting with ${bm}.`,
        mech: "perpetual",
        worth: 350,
        n: 4,
        w: B[3],
        end: Math.min(4, B[3].moves.length - 1),
        best: true,
      });
    else if (!bf && theirThreat) {
      const q = theirThreat;
      const second = q.e.ply > 2;
      add({
        kind: "initiative",
        mode: "allowed",
        what: "the initiative",
        how: cap(tellThreat(q)),
        say: `${second ? `You give them time: ${tellThreat(q)}` : cap(tellThreat(q))}, and you have to answer.`,
        mech: "threats",
        worth: 28 * (tb - tp) + 15,
        n: q.n,
        w: q.w,
        end: q.e.ply,
      });
    }
  }

  // 6. things on the board, there at the end of one future and not of the other
  const ends = (ws: any[]) => ws.map((w) => w.at[Math.min(w.moves.length, Math.max(1, settle(w, you).ply))]);
  const eP = ends(P),
    eB = ends(B);
  const W: any = { ...WORTH, passed: 45, seventh: 40 };
  const label: any = {
    seventh: ["your rook on the seventh rank", "a rook on the seventh rank"],
    bishopPair: ["the bishop pair", "the bishop pair"],
    openFile: ["the open file", "an open file"],
    outpost: ["an outpost", "an outpost"],
    passed: ["your passed pawn", "a passed pawn"],
    isolated: ["healthy pawns", "an isolated pawn"],
    doubled: ["healthy pawns", "doubled pawns"],
    backward: ["healthy pawns", "a backward pawn"],
    centre: ["the centre", "the centre"],
    atHome: ["your development", "development"],
    minorRoom: ["an active piece", "active pieces"],
    rookRoom: ["active rooks", "active rooks"],
    kingActive: ["an active king", "an active king"],
    kingFile: ["your king's cover", "cover"],
    farPassed: ["your far-advanced pawn", "a pawn close to queening"],
    castled: ["a safe king", "a safe king"],
  };
  for (const t of Object.keys(label))
    for (const side of [you, them]) {
      if (t === "castled" && side === them) continue;
      const v = (ps: any[]) =>
        ps.map((p) =>
          items(p, side)
            .filter((x: any) => x.term === t)
            .reduce((s: number, x: any) => s + x.size, 0),
        );
      const x = v(eP),
        y = v(eB);
      const sgn = (side === you ? 1 : -1) * W[t];
      const d = y.reduce((a, v, i) => a + (v - x[i]) * sgn, 0) / 4;
      const n = count(
        x.map((v, i) => [v, y[i]]),
        ([p, q]) => (q - p) * sgn > 0,
      );
      if (d < 18 || n < 3) continue;
      const good_ = W[t] > 0;
      const mineLoss = side === you;
      const last = eP.at(-1),
        lb = eB.at(-1);
      const sqs = (p: any) =>
        items(p, side)
          .filter((x: any) => x.term === t && x.square !== undefined)
          .map((x: any) => x.square);
      const only = (p: any, o: any) => {
        const q = sqs(o);
        return sqs(p).find((s: number) => !q.includes(s));
      };
      const spotP = only(last, lb),
        spotB = only(lb, last);
      let what = "",
        how = "",
        say = "";
      const bm = mv(b, best, you, true);
      if (t === "bishopPair") {
        const j = (w: any, side: any) => w.moves.findIndex((m: any, i: number) => i < 9 && w.at[i].board.get(m.to)?.role === "bishop" && w.at[i].board.get(m.to)?.color === side);
        if (mineLoss) {
          const w = P[3],
            i = j(w, you);
          if (i < 0) continue;
          const a = w.at[i].board.get(w.moves[i].from).role;
          what = "the bishop pair";
          how = `${cap(mv(w.at[i], w.moves[i], you))}, and one of your bishops is gone`;
          const gave = i > 0 && w.moves[i - 1].to === w.moves[i].to && w.at[i - 1].board.get(w.moves[i - 1].from).role === "bishop";
          say = gave
            ? `You give up a bishop on ${sq(w.moves[i].to)}, and with it the pair. Two bishops work well together, so it's worth keeping both.`
            : `Their ${a} takes your bishop on ${sq(w.moves[i].to)}, so you lose the bishop pair.`;
          c.push({ kind: "thing:" + t, mode: "allowed", what, how, say, mech: t, worth: Math.min(d, 140), n, w, end: i, alts: [] });
          continue;
        } else {
          const w = B[3],
            i = j(w, them);
          if (i < 0 || w.at[i].turn !== you) continue;
          const a = w.at[i].board.get(w.moves[i].from).role;
          what = "the chance to break up their two bishops";
          how = `Your ${a} could have taken the one on ${sq(w.moves[i].to)}`;
          say = `After ${bm}, your ${a} takes their bishop on ${sq(w.moves[i].to)}. Your move lets them keep both bishops.`;
          c.push({ kind: "thing:" + t, mode: "missed", what, how, say, mech: t, worth: Math.min(d, 140), n, w, end: i, best: true, alts: [] });
          continue;
        }
      }
      if (t === "minorRoom" || t === "rookRoom") continue;
      if (mineLoss && good_) {
        what = label[t][0];
        how = `${cap(bm)} gets you ${spotB !== undefined ? `${label[t][1]} on ${sq(spotB)}` : label[t][1]}. Your move doesn't`;
        say = `${cap(bm)} gets you ${label[t][1]}${spotB !== undefined && t !== "castled" ? ` on ${sq(spotB)}` : ""}. Your move gives that up.`;
        if (t === "minorRoom" || t === "rookRoom") {
          how = `Your pieces find better squares after ${bm}`;
          say = `Your pieces find better squares after ${bm}.`;
        }
        if (t === "kingActive") {
          how = `Your king gets closer to the centre after ${bm}`;
          say = `${cap(bm)} keeps your king active. In an endgame, that counts.`;
        }
      } else if (mineLoss) {
        what = label[t][0];
        how = spotP !== undefined ? `You're left with ${label[t][1]} on ${sq(spotP)}` : `You're left with ${label[t][1]}`;
        say =
          t === "atHome"
            ? `You fall behind in development: ${spotP !== undefined ? `your ${last.board.get(spotP)?.role} on ${sq(spotP)} is still at home` : "your pieces are still at home"}.`
            : `You end up with ${label[t][1]}${spotP !== undefined ? ` on ${sq(spotP)}` : ""}.`;
        // (only a pawn opens a file itself)
        if (t === "kingFile" && b.board.get(best.from)?.role !== "pawn" && b.board.get(best.to)?.role !== "pawn") continue;
        if (t === "kingFile") {
          how = "Your king loses its pawn cover";
          say = "Your king is left with an open file next to it.";
        }
      } else if (good_) {
        what = t === "passed" || t === "farPassed" ? "a passed pawn" : label[t][1];
        how = `They get ${label[t][1]}${spotP !== undefined ? ` on ${sq(spotP)}` : ""}`;
        say = `You let them get ${label[t][1]}${spotP !== undefined ? ` on ${sq(spotP)}` : ""}.`;
        if (t === "minorRoom" || t === "rookRoom") {
          how = "Their pieces find better squares";
          say = "You let their pieces find better squares.";
        }
        if (t === "kingActive") {
          how = "Their king gets active";
          say = "You let their king come to the centre.";
        }
      } else {
        what = `the chance to leave them with ${label[t][1]}`;
        how = `${cap(bm)} does that`;
        say = t === "atHome" ? `You give them time to finish developing.` : `${cap(bm)} leaves them with ${label[t][1]}${spotB !== undefined ? ` on ${sq(spotB)}` : ""}.`;
        if (t === "atHome") {
          what = "your lead in development";
          how = "They get their pieces out";
        }
        // (only a pawn opens a file itself)
        if (t === "kingFile" && b.board.get(best.from)?.role !== "pawn" && b.board.get(best.to)?.role !== "pawn") continue;
        if (t === "kingFile") {
          what = "the chance to open up their king";
          say = `${cap(bm)} opens a file next to their king.`;
        }
      }
      if (!mineLoss && good_ && spotP !== undefined && b.board.get(spotP)?.color === them && b.board.get(spotP)?.role === last.board.get(spotP)?.role) continue;
      const soft = ["minorRoom", "rookRoom"].includes(t);
      add({
        kind: "thing:" + t,
        mode: good_ === mineLoss && mineLoss ? "missed" : "allowed",
        what,
        how,
        say,
        mech: t,
        worth: Math.min(d, soft ? 40 : 140) * (soft ? 0.6 : 1),
        n,
        w: mineLoss === good_ ? B[3] : P[3],
        end: 4,
        best: mineLoss === good_,
      });
    }

  {
    const bad = (p: any) =>
      items(p, you)
        .filter((x: any) => ["isolated", "doubled", "kingFile"].includes(x.term))
        .reduce((s: number, x: any) => s + (x.term === "kingFile" ? 29 : x.term === "doubled" ? 20 : 17) * x.size, 0);
    const x = eP.map(bad),
      y = eB.map(bad);
    const d = x.reduce((a, v, i) => a + v - y[i], 0) / 4;
    const n = count(
      x.map((v, i) => v - y[i]),
      (v) => v >= 30,
    );
    const w = P[3];
    const j = w.moves.findIndex(
      (m: any, i: number) => i < 8 && w.at[i].turn === you && w.at[i].board.get(m.from).role === "pawn" && (m.from & 7) !== (m.to & 7) && i > 0 && w.moves[i - 1].to === m.to,
    );
    if (d >= 40 && n >= 3 && j > 0) {
      const k = w.at[j].board.kingOf(you)!;
      const nearK = Math.abs((w.moves[j].from & 7) - (k & 7)) <= 2;
      add({
        kind: "broken",
        mode: "allowed",
        what: nearK ? "the pawns in front of your king" : "healthy pawns",
        how: `${cap(mv(w.at[j], w.moves[j], you))}, and that breaks them up`,
        say: `You take back with a pawn on ${sq(w.moves[j].to)}, and that breaks up ${nearK ? "the pawns in front of your king" : "your pawns"}.`,
        mech: "broken",
        worth: Math.min(d + 15, 110),
        n,
        w,
        end: j,
      });
    }
  }
  // ---- 7. the choice: what a coach asks when two moves are put side by side ----
  const wc = (cp: number) => 100 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp))));
  const last2 = (o: any) =>
    deep(o)
      .slice(-2)
      .map((x: any) => sc(x));
  const lp = last2(L.played),
    lb2 = last2(L.best);
  const level = lp.every((v, i) => wc(lb2[i]) - wc(v) < 2.5);
  const castP = isCastling(b, played),
    castB = isCastling(b, best);
  const pi = b.board.get(played.from)!,
    bi = b.board.get(best.from)!;
  const BM = mv(b, best, you, true);
  const cp_ = !castP && b.board.get(played.to)?.color === them ? b.board.get(played.to)!.role : undefined,
    cb_ = !castB && b.board.get(best.to)?.color === them ? b.board.get(best.to)!.role : undefined;
  const fl = (s: number) => "abcdefgh"[s & 7];
  const who = (it: any, from: number) => (it.role === "pawn" ? `${fl(from)}-pawn` : it.role);
  const it_ = (r: string) => (r === "queen" ? "her" : "it");
  const dN = danger(good, them),
    dO = danger(b, them),
    dP = danger(after, them);
  const dangerOf = (p: any) => danger(p, you);
  const strong = (m: Map<number, number>, o: Map<number, number>) => [...m].filter(([s, g]) => g >= 1 && g > (o.get(s) ?? 0) + 0.5).map(([s]) => s);
  const R = reply && reply.n >= 3 && !isCastling(after, reply.m) ? reply.m : undefined;
  const rs = R ? mv(after, R, you) : "";
  const ra = R ? afterMove(after, R) : undefined;
  const top0 = () => c.filter((x) => x.n >= 3).sort((a, b) => b.worth - a.worth)[0];
  const sliders = ["bishop", "rook", "queen"];
  const drop = (f: (x: any) => boolean) => {
    for (let i = c.length - 1; i >= 0; i--) if (f(c[i])) c.splice(i, 1);
  };
  // things on the board that only look like a reason
  drop((x) => x.kind === "thing:castled" && !castB && !castP && pi.role !== "king");
  drop((x) => x.kind === "thing:passed" && bi.role !== "pawn" && pi.role !== "pawn" && !cb_);
  c.forEach((x) => {
    if (
      x.kind === "thing:passed" &&
      !x.w.moves.slice(0, 3).some((m: any, i: number) => x.w.at[i].board.get(m.to)?.role === "pawn") &&
      !(x.best && bi.role === "pawn" && (best.from & 7) === (best.to & 7) && /^/.test("") && good.board.get(best.to) && !attackedByPawns(good, best.to))
    )
      x.worth *= 0.3;
  });
  function attackedByPawns(p: any, s: number) {
    return [...p.board.pieces(them, "pawn")].some((q) => Math.abs((q & 7) - (s & 7)) <= 1 && (you === "white" ? q >> 3 > s >> 3 : q >> 3 < s >> 3));
  }

  // a. both moves take the same thing: it can't be what was missed. Why this one takes better
  if (cp_ && cb_ && played.to === best.to && played.from !== best.from) {
    drop((x) => x.kind === "missedMaterial" && x.end === 0);
    const t = pieceOn(cp_ === "pawn" ? "pawn" : cp_, best.to);
    const w1 = who(pi, played.from),
      w2 = who(bi, best.from);
    let why = "",
      end = 0,
      showBest = true;
    const f = R ? forkOf(after, R) : undefined;
    const extra = strong(dN, dP).filter((s) => s !== best.to)[0];
    const mid = (s: number) => Math.abs((s & 7) - 3.5);
    const blockd = R && after.board.get(R.from)?.role === "pawn" && R.to === played.from;
    const chased = R && ra && danger(ra, you).has(played.to) && !danger(after, you).has(played.to) && V[pi.role] > V[bi.role];
    if (blockd) {
      const hits = f ? [...(f.check ? ["king"] : []), ...f.hits.map((h: any) => h.role)].slice(0, 2) : [];
      why = `Your ${w1} was blocking theirs. Once it takes, ${rs}${hits.length > 1 ? ` forks your ${hits.join(" and ")}` : " comes"}.`;
      showBest = false;
      end = 1;
    } else if (chased) {
      why = `On ${sq(played.to)} your ${pi.role} gets chased: ${rs} attacks ${it_(pi.role)}.`;
      showBest = false;
      end = 1;
    } else if (extra !== undefined && attacks(good.board.get(best.to)!, best.to, good.board.occupied).has(extra)) why = `It attacks their ${pieceOn(good.board.get(extra)!.role, extra)} too.`;
    else if (top0() && ["guardLeft", "opened"].includes(top0().mech)) {
      why = top0().say;
      showBest = false;
      end = top0().end;
    } else if (pi.role === "pawn" && bi.role === "pawn" && mid(best.from) > mid(best.to) && mid(played.from) < mid(played.to))
      why = "Take towards the centre, and your pawns stay together in the middle.";
    else if (
      pi.role === "pawn" &&
      bi.role !== "pawn" &&
      (() => {
        const bad = (p: any) => items(p, you).filter((x: any) => ["isolated", "doubled", "kingFile"].includes(x.term)).length;
        return bad(after) > bad(good);
      })()
    )
      why = "Taking with the pawn breaks up your pawns.";
    else if (bi.role === "pawn" && pi.role !== "pawn" && mid(best.from) > mid(best.to)) why = "It brings a pawn towards the centre, and your piece stays free.";
    if (why)
      add({
        kind: "sameTake",
        mode: showBest ? "missed" : "allowed",
        what: `the better way to take the ${t}`,
        how: why,
        say: `Take with your ${w2}, not your ${w1}. ${why}`,
        mech: "sameTake",
        worth: Math.max(200, (top0()?.worth ?? 0) + 20),
        n: 4,
        w: showBest ? B[3] : P[3],
        end,
        best: showBest,
      });
  }

  // b. their pawn was in their own piece's way, and you took it
  if (cp_ === "pawn" && !(cb_ && best.to === played.to) && !c.some((x) => x.kind === "material" && x.n >= 3 && x.end <= 5 && x.mech !== "later")) {
    const l = P.map((w: any) => {
      for (let j = 1; j < Math.min(w.moves.length, 6); j += 2)
        if (w.moves[j].to === played.to) {
          const o = w.at[j].board.get(w.moves[j].from);
          return o?.role === "knight" || o?.role === "bishop" ? { w, j, r: o.role } : undefined;
        }
    }).filter(Boolean) as any[];
    if (l.length >= 3) {
      const x = l.at(-1);
      const q = x.w.at[Math.min(x.w.at.length - 1, x.j + 1)];
      const chase = [...q.board.pieces(you, "pawn")].some((z: number) => Math.abs((z & 7) - (played.to & 7)) === 1 && (you === "white" ? z >> 3 < played.to >> 3 : z >> 3 > played.to >> 3));
      if (!chase)
        add({
          kind: "unblock",
          mode: "allowed",
          what: `the ${sq(played.to)} square`,
          how: `Their own pawn was standing on ${sq(played.to)}. Once it's gone, their ${x.r} gets there`,
          say: `Their pawn on ${sq(played.to)} was in their own ${x.r}'s way. You took it, and now the ${x.r} gets the square, where no pawn of yours can chase it.`,
          mech: "unblock",
          worth: 130,
          n: l.length,
          w: x.w,
          end: x.j,
        });
    }
  }

  // c. the piece you moved was shielding something, or standing in front of their pawn
  if (R && !castP && ra && !(played.to === best.to && cp_)) {
    const at_ = ra.board.get(R.to)!;
    const hit = sliders.includes(at_.role) ? strong(danger(ra, you), danger(after, you)).find((s) => s !== R.to && s !== played.to && between(R.to, s).has(played.from) && V[ra.board.get(s)!.role] >= 3) : undefined;
    const inB = count(B, (w: any) => w.moves[1] && w.moves[1].from === R.from && w.moves[1].to === R.to);
    if (hit !== undefined && inB <= 1) {
      const r_ = ra.board.get(hit)!.role;
      add({
        kind: "shield",
        mode: "allowed",
        what: `the shield in front of your ${r_}`,
        how: `Your ${who(pi, played.from)} stood between them`,
        say: `Your ${who(pi, played.from)} was shielding your ${r_}. When it moves, ${rs} attacks ${it_(r_)}.`,
        mech: "shield",
        worth: Math.max(140, (top0()?.kind === "material" || top0()?.kind === "push" || /^thing/.test(top0()?.kind ?? "") ? top0().worth : 0) + 10),
        n: reply.n,
        w: P[3],
        end: 1,
      });
    } else if (R.to === played.from && after.board.get(R.from)?.role === "pawn" && forkOf(after, R) && forkOf(after, R)!.hits.length >= 2)
      c.forEach((x) => {
        if (x.mech === "fork" && x.mode !== "missed")
          x.say = `Your ${who(pi, played.from)} was blocking their pawn. Now ${rs} forks ${
            "your " +
            forkOf(after, R)!
              .hits.map((h: any) => h.role)
              .slice(0, 2)
              .join(" and ")
          }.`;
      });
  }

  // d. both moves attack the same piece: what the better one has on top
  {
    const both = [...dN.keys()]
      .filter((s) => dP.has(s) && !((dO.get(s) ?? 0) >= dN.get(s)!) && V[good.board.get(s)!.role] >= 3)
      .sort((a, b) => V[good.board.get(b)!.role] - V[good.board.get(a)!.role])[0];
    if (both !== undefined && !castP && !castB) {
      const r_ = good.board.get(both)!.role;
      const more =
        strong(dN, dP).filter((s) => s !== both)[0] ??
        [...attacks(bi, best.to, good.board.occupied).intersect(good.board[them])].find(
          (s) => s !== both && V[good.board.get(s)!.role] >= 3 && V[bi.role] <= V[good.board.get(s)!.role] && !attacks(pi, played.to, after.board.occupied).has(s) && bi.role !== "king",
        );
      const sk = c.find((x) => x.kind === "missedMaterial" && x.mech === "miss-skewer");
      const goes = R && R.from === both && ra ? forkOf(after, R) : undefined;
      const left = c.find((x) => x.kind === "material" && ["opened", "guardLeft"].includes(x.mech));
      const A = `Both moves attack their ${r_}.`;
      if (left) left.say += ` Attack the ${r_} with ${bi.role === "pawn" ? `your ${who(bi, best.from)}` : `your ${bi.role}`} instead.`;
      else if (goes && goes.hits.length + (goes.check ? 1 : 0) >= 1) {
        const h = [...(goes.check ? ["king"] : []), ...goes.hits.map((h: any) => h.role)].slice(0, 2);
        add({
          kind: "chaseTo",
          mode: "allowed",
          what: "a tempo",
          how: `You chase their ${r_} to a better square`,
          say: `You chase their ${r_} to a better square: on ${sq(R!.to)} ${r_ === "queen" ? "she" : "it"} attacks ${h[0] === h[1] ? `two ${h[0]}s` : `your ${h.join(" and ")}`}.`,
          mech: "chaseTo",
          worth: (top0()?.worth ?? 60) + 15,
          n: reply!.n,
          w: P[3],
          end: 1,
        });
      } else if (sk) {
        sk.say = `${A} ${cap(BM)} has something behind ${it_(r_)}: when ${r_ === "queen" ? "she" : "it"} moves, you win their ${/win their (\w+)/.exec(sk.say)?.[1] ?? sk.say.match(/wins their (\w+)/)?.[1] ?? "rook"}.`;
      } else if (more !== undefined && attacks(good.board.get(best.to)!, best.to, good.board.occupied).has(more) && !c.some((x) => x.kind === "missedMaterial" && x.worth > 200))
        add({
          kind: "alsoHits",
          mode: "missed",
          what: "a double attack",
          how: `${cap(BM)} attacks a second piece`,
          say: `${A} ${cap(BM)} attacks their ${pieceOn(good.board.get(more)!.role, more)} too.`,
          mech: "alsoHits",
          worth: Math.max(95, Math.min(cost, 160)),
          n: 4,
          w: B[3],
          end: 0,
          best: true,
        });
    }
  }

  // f. a check that doesn't lead anywhere
  if (after.isCheck() && !good.isCheck() && !cp_ && !level) {
    const tk = R && R.to === played.to;
    const rk =
      bi.role === "rook" && !castB
        ? [...good.board.pieces(you, "rook")].find((s) => s !== best.to && ((s & 7) === (best.to & 7) || s >> 3 === best.to >> 3) && !between(s, best.to).intersects(good.board.occupied))
        : undefined;
    const seven = [...b.board.pieces(them, "pawn")].find((s) => (them === "white" ? s >> 3 : 7 - (s >> 3)) === 6);
    const prom = seven === undefined ? undefined : them === "white" ? seven + 8 : seven - 8;
    const stops = prom !== undefined && attacks(good.board.get(best.to) ?? bi, best.to, good.board.occupied).has(prom);
    const hit = strong(dN, dO)[0];
    const then_ = stops
      ? `${cap(BM)} stops their pawn first.`
      : rk !== undefined && hit === undefined
        ? `Double your rooks first.`
        : (bi.role === "queen" || bi.role === "rook") && !cb_
          ? `Bring your ${bi.role} in first${hit !== undefined ? `, attacking their ${pieceOn(good.board.get(hit)!.role, hit)}` : ""}.`
          : hit !== undefined
            ? `${cap(BM)} attacks their ${pieceOn(good.board.get(hit)!.role, hit)} first.`
            : "";
    const t0 = top0();
    if (then_ && !(t0 && (t0.kind === "mate" || (t0.kind === "mateMissed" && t0.worth >= 300) || (!tk && t0.mode === "allowed" && t0.worth >= 150)))) {
      const s_ = tk ? `The check is too early: they can just take your ${pi.role}. ${then_}` : `The check doesn't lead anywhere. ${then_}`;
      add({
        kind: "earlyCheck",
        mode: tk ? "allowed" : "missed",
        what: tk ? `your ${pi.role}` : "a tempo",
        how: "You gave check before the attack was ready",
        say: s_,
        mech: "earlyCheck",
        worth: Math.max(110, (t0?.worth ?? 0) + 15),
        n: 4,
        w: tk ? P[3] : B[3],
        end: tk ? 1 : 0,
        best: !tk,
      });
    }
  }

  // g. you let go of a pin, or stayed in one
  {
    const pp = c.find((x) => x.kind === "missedMaterial" && x.mech === "miss-pin" && x.n >= 3);
    if (pp && sliders.includes(pi.role) && !castP) {
      const k = b.board.kingOf(them)!;
      const held = [...b.board[them]].find(
        (s) => between(played.from, k).has(s) && [...between(played.from, k).intersect(b.board.occupied)].length === 1 && attacks(pi, played.from, b.board.occupied).has(s),
      );
      if (held !== undefined && !between(played.to, k).has(held) && after.board.get(held))
        pp.say = `Your ${pi.role} was pinning their ${pieceOn(b.board.get(held)!.role, held)}, and you let it go. ${cap(BM)} attacks it again, and it can't move.`;
    }
    const k = b.board.kingOf(you)!;
    if (bi.role === "king" && !castB && pi.role !== "king" && !b.isCheck()) {
      const s = [...b.board[you]].find((s) => {
        const r = b.board.get(s)!.role;
        if (V[r] < 3) return false;
        return [...b.board[them]].some((q) => {
          const o = b.board.get(q)!;
          return sliders.includes(o.role) && attacks(o, q, b.board.occupied).has(s) && between(q, k).has(s) && attacks(o, q, b.board.occupied.without(s)).has(k);
        });
      });
      if (s !== undefined) {
        const r = b.board.get(s)!.role;
        add({
          kind: "stayPinned",
          mode: "unstopped",
          what: `your ${r}`,
          how: `Your ${r} is pinned to your king`,
          say: `Your ${pieceOn(r, s)} is pinned to your king. Step out of the pin first, with ${BM}.`,
          mech: "pin",
          worth: Math.max(120, (top0()?.worth ?? 0) < 250 ? (top0()?.worth ?? 0) + 20 : 0),
          n: 4,
          w: P[3],
          end: Math.min(1, P[3].moves.length - 1),
        });
      }
    }
  }

  // h. a king with two jobs: out of check, and next to the piece it guards
  if (pi.role === "king" && bi.role === "king" && !castP && !castB && R) {
    const near = (a: number, z: number) => Math.max(Math.abs((a & 7) - (z & 7)), Math.abs((a >> 3) - (z >> 3))) === 1;
    const s = R.to;
    const t = b.board.get(s);
    if (t && t.color === you && t.role !== "king" && near(best.to, s) && !near(played.to, s)) {
      const pawnBack = count(P, (w: any) => w.moves[2] && w.moves[2].to === s && w.at[2].board.get(w.moves[2].from)?.role === "pawn") >= 3;
      const chk = b.isCheck();
      add({
        kind: "kingGuard",
        mode: "allowed",
        what: pawnBack ? "healthy pawns" : `your ${t.role}`,
        how: `Your king left the ${pieceOn(t.role, s)}`,
        say: `${chk ? `Your king had two jobs: get out of check and guard the ${pieceOn(t.role, s)}.` : `Your king was needed next to the ${pieceOn(t.role, s)}.`} ${cap(BM)} does ${chk ? "both" : "that"}${pawnBack ? ", and your pawns stay together" : ""}.`,
        mech: "kingGuard",
        worth: Math.max(110, (top0()?.worth ?? 0) + 15),
        n: reply!.n,
        w: P[3],
        end: pawnBack ? 2 : 1,
      });
    }
  }

  // i. your own piece was in the way: moving it opens a line for the piece behind
  if (!castB && bi.role !== "king") {
    for (const s of b.board[you]) {
      const o = b.board.get(s)!;
      if (!sliders.includes(o.role) || s === best.from) continue;
      const old = attacks(o, s, b.board.occupied);
      if (!old.has(best.from)) continue;
      const now = attacks(o, s, good.board.occupied).diff(old);
      const h = [...now.intersect(good.board[them])][0];
      if (h === undefined || (between(s, h).has(played.from) && attacks(o, s, after.board.occupied).has(h))) continue;
      const r = good.board.get(h)!.role;
      const file = (s & 7) === (h & 7) ? `the ${fl(s)}-file` : s >> 3 === h >> 3 ? "the rank" : "the diagonal";
      const kLeaves =
        good.isCheck() &&
        count(B, (w: any) => {
          const m = w.moves[1];
          return (
            m &&
            w.at[1].board.get(m.from)?.role === "king" &&
            attacks({ role: "king", color: them } as any, m.from, w.at[1].board.occupied).has(h) &&
            !attacks({ role: "king", color: them } as any, m.to, w.at[2].board.occupied).has(h)
          );
        }) >= 3;
      const also =
        strong(dN, dP).filter((q) => q !== h)[0] ??
        [...attacks(good.board.get(best.to)!, best.to, good.board.occupied).intersect(good.board[them])].find((q) => q !== h && V[good.board.get(q)!.role] > V[bi.role]);
      const tempo = good.isCheck() || also !== undefined || (r === "queen" && V[o.role] < 9);
      const onQueen = r === "queen" && V[o.role] < 9;
      const used = onQueen || kLeaves || count(B, (w: any) => w.moves.slice(2, 9).some((m: any, j: number) => j % 2 === 0 && m.to === h)) >= 3;
      if (!tempo || r === "king" || !used) continue;
      const biggest = V[r] >= 5;
      add({
        kind: "openLine",
        mode: "missed",
        what: "an open line for your " + o.role,
        how: `Your ${bi.role} was in front of it`,
        say: `Your ${bi.role} is blocking your own ${o.role}. ${cap(BM)}${good.isCheck() ? " comes with check and" : ""} opens ${file} to their ${pieceOn(r, h)}${kLeaves ? ", and their king has to leave it" : r === "queen" && also !== undefined ? `, and attacks their ${pieceOn(good.board.get(also)!.role, also)} too` : ""}.`,
        mech: "openLine",
        worth: Math.max(biggest ? 130 : 100, (top0()?.worth ?? 0) < 130 ? (top0()?.worth ?? 0) + 12 : 0),
        n: 4,
        w: B[3],
        end: good.isCheck() ? 1 : 0,
        best: true,
      });
      break;
    }
  }

  // j. lined up with their queen, one of your own pieces in between
  if (!castB && ["rook", "bishop"].includes(bi.role) && !cb_) {
    const q = [...good.board.pieces(them, "queen")][0];
    if (q !== undefined) {
      const line = between(best.to, q);
      const mid = [...line.intersect(good.board.occupied)];
      if (
        mid.length === 1 &&
        good.board.get(mid[0])!.color === you &&
        attacks(bi, best.to, good.board.occupied.without(mid[0])).has(q) &&
        good.board.get(mid[0])!.role !== "pawn" &&
        !(pi === bi && between(played.to, q).has(mid[0]))
      )
        add({
          kind: "lineUp",
          mode: "missed",
          what: "a hidden attack on their queen",
          how: `Your ${bi.role} lines up with her`,
          say: `${cap(BM)} lines up with their queen. When your ${good.board.get(mid[0])!.role} moves, she's attacked.`,
          mech: "lineUp",
          worth: Math.max(100, (top0()?.worth ?? 0) < 160 ? (top0()?.worth ?? 0) + 15 : 0),
          n: 4,
          w: B[3],
          end: 0,
          best: true,
        });
    }
  }

  // k. the opening: pieces before the queen, off the edge, and the queens stay on when you're ahead in development
  {
    const back = (s: number, side: any) => s >> 3 === (side === "white" ? 0 : 7);
    const home = (p: any, side: any) => [...p.board[side]].filter((s: number) => ["knight", "bishop"].includes(p.board.get(s).role) && back(s, side)).length;
    const out = (p: any, side: any) => [...p.board[side]].filter((s: number) => ["knight", "bishop"].includes(p.board.get(s).role) && !back(s, side)).length;
    const early = home(b, you) >= 2 || (home(b, you) >= 1 && home(b, them) >= 2);
    const dev = !castB && ["knight", "bishop"].includes(bi.role) && back(best.from, you) && !cb_;
    const real = top0();
    const soft = !real || real.worth < 70 || /^thing|initiative|journey/.test(real.kind);
    const off = (ws: any[]) => count(ws, (w: any) => w.at.slice(1, 5).some((p: any) => p.board.queen.size() === 0)) >= 3;
    if (early && pi.role === "queen" && b.board.queen.size() === 2 && off(P) && !off(B) && !cp_ && out(b, you) - out(b, them) >= 1)
      add({
        kind: "keepQueens",
        mode: "allowed",
        what: "your lead in development",
        how: "The queens come off, and your lead matters less",
        say: `You're ahead in development, so keep the queens on.${dev ? ` Bring out your ${bi.role}.` : ""}`,
        mech: "keepQueens",
        worth: 120,
        n: 4,
        w: P[3],
        end: 2,
      });
    else if (early && dev && soft && pi.role === "queen" && !cp_) {
      const blk = [...after.board.pieces(you, "bishop")].find((s) => back(s, you) && Math.abs((s & 7) - (played.to & 7)) === 1 && Math.abs((s >> 3) - (played.to >> 3)) === 1);
      const h = strong(dN, dP)[0];
      add({
        kind: "queenEarly",
        mode: "allowed",
        what: "a developing move",
        how: "The queen came out before the pieces",
        say: `Bring out your ${bi.role} before your queen.${blk !== undefined ? ` On ${sq(played.to)} she blocks your own bishop.` : h !== undefined ? ` It attacks their ${pieceOn(good.board.get(h)!.role, h)}.` : " She doesn't do much there yet."}`,
        mech: "queenEarly",
        worth: 100,
        n: 4,
        w: P[3],
        end: 0,
      });
    }
    if (
      pi.role === "knight" &&
      [0, 7].includes(played.to & 7) &&
      count(P.slice(-2), (w: any) => w.moves[1]?.to === played.to && w.moves[2]?.to === played.to && w.at[2].board.get(w.moves[2].from)?.role === "pawn") >= 2 &&
      !cp_
    )
      add({
        kind: "edgeKnight",
        mode: "allowed",
        what: "healthy pawns",
        how: "They take the knight, and you take back with a pawn",
        say: `Your knight can be taken on ${sq(played.to)}, and taking back breaks up your pawns.${dev ? ` Bring ${bi.role === "knight" && best.from !== played.from ? "the other knight" : "it"} to ${sq(best.to)} instead.` : ""}`,
        mech: "edgeKnight",
        worth: 115,
        n: 4,
        w: P[3],
        end: 2,
      });
  }

  // the square you took was meant for another of your pieces
  if (!castP && !cp_ && pi.role !== "pawn" && pi.role !== "king" && !(best.to === played.to)) {
    const l = B.map((w: any) => {
      for (let j = 0; j < Math.min(w.moves.length, 5); j += 2)
        if (w.moves[j].to === played.to && !isCastling(w.at[j], w.moves[j])) {
          const r = w.at[j].board.get(w.moves[j].from)?.role;
          return r && r !== pi.role && r !== "pawn" && r !== "king" ? { w, j, r } : undefined;
        }
    }).filter(Boolean) as any[];
    const t0 = top0();
    if (l.length >= 3 && (!t0 || t0.worth <= 90)) {
      const x = l.at(-1);
      add({
        kind: "rightPiece",
        mode: "missed",
        what: `the ${sq(played.to)} square for your ${x.r}`,
        how: "You put the wrong piece there",
        say: `Leave ${sq(played.to)} for your ${x.r}, and put your ${pi.role} ${bi === pi ? `on ${sq(best.to)}` : "somewhere else"}.`,
        mech: "rightPiece",
        worth: Math.max(95, (t0?.worth ?? 0) + 8),
        n: l.length,
        w: x.w,
        end: x.j,
        best: true,
      });
    }
  }

  // ---- 8. more of what a coach looks for ----
  const caps = (ws: any[], s: number, by: any, from: number, to: number) =>
    count(ws, (w: any) =>
      w.moves.slice(from, to + 1).some((m: any, j: number) => {
        const k = j + from;
        return m.to === s && w.at[k].turn === by && w.at[k].board.get(s)?.color === opposite(by) && !w.moves.slice(0, k).some((q: any) => q.to === s);
      }),
    );
  const yours = (s: number) => `your ${pieceOn(b.board.get(s)!.role, s)}`,
    theirs = (s: number) => `their ${pieceOn(b.board.get(s)!.role, s)}`;
  // it was free, whatever comes later
  if (cb_ && !(cp_ && played.to === best.to) && !c.some((x) => x.kind === "missedMaterial" && x.end === 0)) {
    const g = exchangeGain(b, best);
    if (g >= 1 && caps(P, best.to, you, 2, 4) <= 1) {
      const bare = !b.kingAttackers(best.to, them, b.board.occupied).nonEmpty();
      const risky =
        [1, 3].some((j) => count(B, (w: any) => w.moves[j] && w.at[j].board.get(w.moves[j].to)?.color === you && V[w.at[j].board.get(w.moves[j].to).role] > V[cb_] + 1) >= 3) &&
        count(B, (w: any) => w.at.length > 5 && lead(w.at[5], you) - lead(b, you) < 1) >= 3;
      if (!risky)
        add({
          kind: "missedMaterial",
          mode: "missed",
          what: `the chance to win ${theirs(best.to)}`,
          how: "It could be taken",
          say: bare ? `Nothing was guarding ${theirs(best.to)}. You could just take it.` : `You could have won ${theirs(best.to)}: ${BM}.`,
          mech: "miss-free",
          worth: 100 * g + 50,
          n: 4,
          w: B[3],
          end: 0,
          best: true,
        });
    }
  }
  // already hanging, and the better move looks after it
  {
    const l = [...dangerOf(b)]
      .filter(([s, g]) => g >= 1 && s !== played.from && !danger(good, you).has(s) && danger(after, you).has(s) && good.board.get(s))
      .filter(([s]) => caps(P, s, them, 1, 3) >= 3 && caps(B, s, them, 1, 5) <= 1)
      .sort((a, b) => b[1] - a[1])[0];
    if (l && !c.some((x) => x.kind === "material" && x.mech === "left"))
      add({
        kind: "material",
        mode: "unstopped",
        what: yours(l[0]),
        how: "It was already under attack",
        say: `${cap(yours(l[0]))} was already under attack. Look after it first.`,
        mech: "left",
        worth: 100 * l[1],
        n: 4,
        w: P[3],
        end: P[3].moves.findIndex((m: any) => m.to === l[0]),
      });
    else if (best.from !== played.from) {
      const v = [...dangerOf(b)].find(([s, g]) => g >= 2 && s === best.from && caps(P, s, them, 1, 3) >= 3);
      if (v && !c.some((x) => x.kind === "material" && ["left", "fork"].includes(x.mech)))
        add({
          kind: "material",
          mode: "unstopped",
          what: yours(v[0]),
          how: "It was already under attack",
          say: `${cap(yours(v[0]))} was already under attack. Move it first.`,
          mech: "left",
          worth: 100 * v[1],
          n: 4,
          w: P[3],
          end: P[3].moves.findIndex((m: any) => m.to === v[0]),
        });
    }
  }
  // the guard left, and what it guarded goes
  if (!castP && !c.some((x) => x.kind === "material" && x.end <= 3)) {
    const o = [...attacks(pi, played.from, b.board.occupied).intersect(b.board[you])]
      .filter(
        (s) =>
          b.board.get(s)!.role !== "king" &&
          !attacks(after.board.get(played.to)!, played.to, after.board.occupied).has(s) &&
          !danger(b, you).has(s) &&
          danger(after, you).has(s) &&
          caps(P, s, them, 1, 3) >= 3 &&
          caps(B, s, them, 1, 5) <= 1,
      )
      .sort((x, y) => V[b.board.get(y)!.role] - V[b.board.get(x)!.role])[0];
    if (o !== undefined)
      add({
        kind: "material",
        mode: "allowed",
        what: yours(o),
        how: `Your ${pi.role} was guarding it`,
        say: `Your ${pi.role} was guarding ${yours(o)}. When it leaves, they take it.`,
        mech: "guardLeft",
        worth: 100 * V[b.board.get(o)!.role] + 20,
        n: 4,
        w: P[3],
        end: P[3].moves.findIndex((m: any) => m.to === o),
      });
  }
  // hit something with tempo, then take something else
  if (!castB) {
    const h = good.isCheck() ? "k" : strong(dN, dP)[0];
    const l = B.map((w: any) => {
      const m = w.moves[2];
      if (!m || isCastling(w.at[2], m)) return;
      const t = w.at[2].board.get(m.to);
      return t?.color === them && w.moves[1].to !== m.to && m.to !== h && exchangeGain(w.at[2], m) >= 1 ? { s: m.to, w } : undefined;
    }).filter(Boolean) as any[];
    const s = l[0]?.s;
    if (h !== undefined && l.length >= 3 && l.every((x) => x.s === s) && caps(P, s, you, 2, 2) <= 1 && b.board.get(s) && !forkOf(b, best)?.hits.some((q: any) => q.square === s)) {
      const m = l.at(-1).w.moves[2],
        tk = l.at(-1).w.at[2].board.get(m.from).role;
      add({
        kind: "tempoWin",
        mode: "missed",
        what: `the chance to win ${theirs(s)}`,
        how: `${cap(BM)} wins the time for it`,
        say: `${cap(BM)} ${h === "k" ? "is check" : `attacks ${theirs(h as number)}`}. While they deal with it, your ${tk} takes ${theirs(s)}.`,
        mech: "tempoWin",
        worth: 100 * exchangeGain(l.at(-1).w.at[2], m) + 45,
        n: l.length,
        w: l.at(-1).w,
        end: 2,
        best: true,
      });
    }
  }
  // one move, two targets
  {
    const x = c.find((x) => x.kind === "hits" && x.best !== false);
    if (x && !castB && !good.isCheck()) {
      const t = [...attacks(bi, best.to, good.board.occupied).intersect(good.board[them])]
        .filter((s) => V[good.board.get(s)!.role] >= 3 && (V[good.board.get(s)!.role] >= V[bi.role] || dN.has(s)))
        .sort((p, q) => V[good.board.get(q)!.role] - V[good.board.get(p)!.role]);
      if (t.length >= 2 && bi.role !== "king") {
        x.say = `${cap(BM)} attacks ${theirs(t[0])} and ${theirs(t[1])} at once.`;
        x.worth += 25;
      }
    }
  }
  // it threatens a fork
  if (!good.isCheck() && !castB && !cb_) {
    const forks = (p: any) => {
      const q = turned(p, you);
      const o = new Map<string, any>();
      if (!q) return o;
      for (const s of p.board[you]) {
        const it = p.board.get(s);
        if (it.role !== "pawn" && it.role !== "knight") continue;
        for (const to of q.dests(s)) {
          const m = { from: s, to };
          if (it.role === "pawn" && (to >> 3 === 0 || to >> 3 === 7)) continue;
          const z = afterMove(q, m as any);
          const hs = [...attacks(it, to, z.board.occupied).intersect(z.board[them])].map((h) => ({ role: z.board.get(h)!.role, square: h })).filter((h) => h.role !== "king" && V[h.role] > V[it.role]);
          const f = { check: z.isCheck(), hits: hs };
          const held = z.kingAttackers(to, you, z.board.occupied).nonEmpty(),
            hit = [...z.kingAttackers(to, them, z.board.occupied)];
          if (hs.length + (f.check ? 1 : 0) >= 2 && (!hit.length || (held && hit.every((h) => V[z.board.get(h)!.role] > V[it.role])))) o.set(it.role + to, { m, f, it });
        }
      }
      return o;
    };
    const n = forks(good),
      o = forks(b);
    const x = [...n].find(([k]) => !o.has(k) && n.get(k).m.from === best.to);
    if (x) {
      const f = x[1].f;
      const h = [...(f.check ? ["king"] : []), ...f.hits.map((q: any) => q.role)].slice(0, 2);
      add({
        kind: "threatFork",
        mode: "missed",
        what: "a threat",
        how: `${cap(BM)} threatens a fork`,
        say: `${cap(BM)} threatens ${x[1].it.role} to ${sq(x[1].m.to)}, a fork of ${h[0] === h[1] ? `two ${h[0]}s` : `their ${h.join(" and ")}`}.`,
        mech: "threatFork",
        worth: Math.max(110, Math.min(cost, 170)),
        n: 4,
        w: B[3],
        end: 0,
        best: true,
      });
    }
  }
  // their reply lines up with your queen or king, one of their own pieces in between
  if (R && ra) {
    const it = ra.board.get(R.to)!;
    if (sliders.includes(it.role))
      for (const s of ra.board[you]) {
        const r_ = ra.board.get(s)!.role;
        if (!(r_ === "queen" || (r_ === "rook" && it.role !== "queen"))) continue;
        const mid = [...between(R.to, s).intersect(ra.board.occupied)];
        if (mid.length !== 1 || ra.board.get(mid[0])!.color !== them || ra.board.get(mid[0])!.role === "pawn" || !attacks(it, R.to, ra.board.occupied.without(mid[0])).has(s)) continue;
        if (attacks(after.board.get(R.from)!, R.from, after.board.occupied.without(mid[0])).has(s) && between(R.from, s).has(mid[0])) continue;
        const falls = c.find((x) => x.kind === "material" && new RegExp(r_).test(x.say));
        if (!falls && count(P, (w: any) => w.moves.slice(3, 8).some((m: any, j: number) => j % 2 === 0 && m.to === s)) < 3) continue;
        const m_ = ra.board.get(mid[0])!.role;
        add({
          kind: "replyLine",
          mode: "allowed",
          what: `your ${r_}`,
          how: "A discovered attack",
          say: `${cap(rs)} lines up with your ${r_}. When their ${m_} moves, ${r_ === "queen" ? "she" : "it"}'s attacked: a discovered attack.`,
          mech: "replyLine",
          worth: Math.max(130, (falls?.worth ?? 0) + 20),
          n: reply!.n,
          w: P[3],
          end: 1,
        });
        break;
      }
  }
  // nothing guards it, they take it, and it hits the piece behind too
  if (R && ra && after.board.get(R.to)) {
    const x = c.find((x) => x.kind === "material" && x.mech === "trap");
    if (x && R.to !== played.to) {
      const r_ = /Your (\w+) gets trapped/.exec(x.say)?.[1];
      const h = [...danger(ra, you).keys()].find((s) => ra.board.get(s)!.role === r_);
      if (h !== undefined) x.say = `${cap(rs)} and attacks your ${r_} on ${sq(h)}, which has nowhere to go.`;
    }
  }
  // the open file, and who gets it first
  if (bi.role === "rook" && !castB) {
    const f = best.to & 7;
    const open = ![...b.board.pawn].some((s) => (s & 7) === f);
    if (open && (best.from & 7) !== f) {
      const get = count(P, (w: any) => w.moves.slice(1, 8).some((m: any, j: number) => j % 2 === 0 && (m.to & 7) === f && ["rook", "queen"].includes(w.at[j + 1].board.get(m.from)?.role)));
      add({
        kind: "fileFirst",
        mode: "missed",
        what: `the open ${"abcdefgh"[f]}-file`,
        how: "Rooks belong on open files",
        say: `The ${"abcdefgh"[f]}-file is open. Put your rook there${get >= 3 ? " before they do" : ""}.`,
        mech: "fileFirst",
        worth: get >= 3 ? 85 : 65,
        n: 4,
        w: B[3],
        end: 0,
        best: true,
      });
    }
  }
  // you take, they take back, and their rook gets a file
  if (cp_ && pi.role === "pawn" && !castP && R && ra && R.to === played.to && after.board.get(R.from)?.role === "pawn") {
    const f = R.from & 7;
    const rook = [...ra.board.pieces(them, "rook")].find((s) => (s & 7) === f);
    const clear = ![...ra.board.pieces(them, "pawn")].some((s) => (s & 7) === f);
    if (rook !== undefined && clear)
      add({
        kind: "opensFile",
        mode: "allowed",
        what: "an open file for their rook",
        how: "They take back with the pawn in front of it",
        say: `When they take back, the ${"abcdefgh"[f]}-file opens for their rook. Leave the pawns where they are.`,
        mech: "opensFile",
        worth: 95,
        n: reply!.n,
        w: P[3],
        end: 1,
      });
  }
  // a strong piece of theirs, and the move that challenges it
  if (!castB && !cb_) {
    for (const s of b.board[them]) {
      const it = b.board.get(s)!;
      const far = them === "white" ? s >> 3 : 7 - (s >> 3);
      if (!["knight", "bishop"].includes(it.role) || far < 3) continue;
      if (attacks(bi, best.from, b.board.occupied).has(s) || !attacks(good.board.get(best.to)!, best.to, good.board.occupied).has(s)) continue;
      if (caps(B, s, you, 2, 6) >= 2 && caps(P, s, you, 2, 6) <= 1)
        add({
          kind: "challenge",
          mode: "missed",
          what: `the chance to trade off ${theirs(s)}`,
          how: `${cap(BM)} challenges it`,
          say: `${cap(theirs(s))} is their best piece. ${cap(BM)} challenges it.`,
          mech: "challenge",
          worth: 80,
          n: 4,
          w: B[3],
          end: 0,
          best: true,
        });
    }
  }
  // your pawn on your knight's square
  if (pi.role === "pawn" && !cp_) {
    const r1 = you === "white" ? 0 : 56,
      r3 = you === "white" ? 16 : 40;
    const k = played.to === r3 + 5 ? r1 + 6 : played.to === r3 + 2 ? r1 + 1 : -1;
    if (k >= 0 && b.board.get(k)?.role === "knight" && b.board.get(k)?.color === you)
      add({
        kind: "knightSquare",
        mode: "allowed",
        what: "your knight's best square",
        how: "Your pawn is on it",
        say: `Your pawn takes ${sq(played.to)}, the best square for your knight.${["knight", "bishop"].includes(bi.role) ? ` Bring out your ${bi.role} instead.` : ""}`,
        mech: "knightSquare",
        worth: 82,
        n: 4,
        w: P[3],
        end: 0,
      });
  }
  // behind, and you offer a trade
  if (lead(b, you) <= -2 && !cp_ && R && !castP) {
    const ex = count(
      P,
      (w: any) =>
        w.moves[1] &&
        w.moves[2] &&
        w.moves[1].to === w.moves[2].to &&
        V[w.at[1].board.get(w.moves[1].to)?.role] >= 3 &&
        V[w.at[1].board.get(w.moves[1].to)?.role] === V[w.at[1].board.get(w.moves[1].from)?.role],
    );
    const exB = count(B, (w: any) => w.moves[1] && w.moves[2] && w.moves[1].to === w.moves[2].to);
    if (ex >= 3 && exB <= 1)
      add({
        kind: "tradeBehind",
        mode: "allowed",
        what: "your chances",
        how: "You're behind, and you trade pieces",
        say: `You're behind, so keep the pieces on. Your move lets them trade.`,
        mech: "tradeBehind",
        worth: 88,
        n: 4,
        w: P[3],
        end: 2,
      });
  }

  // a check or a hit first, then a fork
  if (!castB) {
    const h = good.isCheck() ? "k" : strong(dN, dP)[0];
    const l = B.map((w: any) => {
      const m = w.moves[2];
      if (!m || isCastling(w.at[2], m)) return;
      const f0 = forkOf(w.at[2], m);
      const f = f0 && { ...f0, hits: f0.hits.filter((q: any) => V[q.role] >= 3) };
      return f && f.hits.length + (f.check ? 1 : 0) >= 2 ? { k: m.from + "-" + m.to, w, f, m } : undefined;
    }).filter(Boolean) as any[];
    if (h !== undefined && l.length >= 3 && l.every((x) => x.k === l[0].k) && !forkOf(b, l[0].m)) {
      const x = l.at(-1);
      const n = [...(x.f.check ? ["king"] : []), ...x.f.hits.map((q: any) => q.role)].slice(0, 2);
      add({
        kind: "tempoFork",
        mode: "missed",
        what: "a fork",
        how: `${cap(BM)} comes first`,
        say: `${cap(BM)} ${h === "k" ? "is check" : `attacks ${theirs(h as number)}`} first. Then ${mv(x.w.at[2], x.m, you, true)} is a fork: ${n[0] === n[1] ? `two ${n[0]}s` : n.join(" and ")}.`,
        mech: "tempoFork",
        worth: Math.max(180, Math.min(cost, 320)),
        n: l.length,
        w: x.w,
        end: 2,
        best: true,
      });
    } else if (good.isCheck() && l.length >= 3 && l.every((x) => x.k === l[0].k)) {
      const x = l.at(-1);
      const n = [...(x.f.check ? ["king"] : []), ...x.f.hits.map((q: any) => q.role)].slice(0, 2);
      add({
        kind: "tempoFork",
        mode: "missed",
        what: "a fork",
        how: `${cap(BM)} comes first`,
        say: `${cap(BM)} is check. Next comes ${mv(x.w.at[2], x.m, you, true)}, a fork: ${n[0] === n[1] ? `two ${n[0]}s` : n.join(" and ")}.`,
        mech: "tempoFork",
        worth: Math.max(180, Math.min(cost, 320)),
        n: l.length,
        w: x.w,
        end: 2,
        best: true,
      });
    }
  }
  // their reply goes after a piece that can't move: something bigger is behind it
  if (R && ra) {
    for (const s of ra.board[you]) {
      const x = ra.board.get(s)!;
      if (V[x.role] < 3 || x.role === "queen" || !ra.kingAttackers(s, them, ra.board.occupied).has(R.to) || V[ra.board.get(R.to)!.role] >= V[x.role]) continue;
      let behind: any;
      for (const q of ra.board[them]) {
        const o = ra.board.get(q)!;
        if (q === R.to || !sliders.includes(o.role) || !attacks(o, q, ra.board.occupied).has(s)) continue;
        const z = [...attacks(o, q, ra.board.occupied.without(s)).intersect(ra.board[you])].find(
          (z) => between(q, z).has(s) && (ra.board.get(z)!.role === "king" || (V[ra.board.get(z)!.role] > V[o.role] && V[ra.board.get(z)!.role] > V[x.role])),
        );
        if (z !== undefined) behind = ra.board.get(z)!.role;
      }
      if (!behind) continue;
      if (count(B, (w: any) => w.moves[1]?.from === R.from && w.moves[1]?.to === R.to) >= 2) continue;
      add({
        kind: "hitsPin",
        mode: "allowed",
        what: `your ${x.role}`,
        how: `It's pinned to your ${behind}`,
        say: `${cap(rs)} attacks your ${x.role} on ${sq(s)}. It can't move: your ${behind} is behind it.`,
        mech: "hitsPin",
        worth: Math.max(150, Math.min(cost, 300)),
        n: reply!.n,
        w: P[3],
        end: 1,
      });
      break;
    }
  }
  // push the passed pawn
  if (bi.role === "pawn" && !cb_ && !castB) {
    const f = best.from & 7,
      up = (s: number) => (you === "white" ? s >> 3 : 7 - (s >> 3));
    const free = ![...b.board.pieces(them, "pawn")].some((s) => Math.abs((s & 7) - f) <= 1 && up(s) > up(best.from));
    if (free && up(best.to) >= 4 && b.board.occupied.size() <= 20)
      add({
        kind: "pushPassed",
        mode: "missed",
        what: "your passed pawn's run",
        how: "No pawn can stop it",
        say: `Your ${"abcdefgh"[f]}-pawn has a clear run. Push it: ${BM}.`,
        mech: "pushPassed",
        worth: 92,
        n: 4,
        w: B[3],
        end: 0,
        best: true,
      });
  }
  // castle
  if (castB && !castP && b.board.queen.nonEmpty() && !c.some((x) => x.n >= 3 && x.kind === "castleSoon"))
    add({
      kind: "castleNow",
      mode: "missed",
      what: "a safe king",
      how: "You could castle now",
      say: "It's time to castle: your king gets safe and your rook comes out.",
      mech: "castleSoon",
      worth: Math.max(62, 0.3 * Math.min(cost, 250)),
      n: 4,
      w: B[3],
      end: 0,
      best: true,
    });

  // ---- 9. three tests ----
  // true on the board: every candidate above is read off it. What made the difference: not if it happens after the better move too
  for (const x of c) {
    if (x.kind === "level") continue;
    const end = x.end ?? 0;
    if (x.kind === "material" && x.mech !== "left") {
      const m = x.w.moves[end];
      if (m && x.w.at[end].turn === them && x.w.at[end].board.get(m.to)) {
        const s0 = origin(x.w, m.to, end);
        if (
          b.board.get(s0)?.color === you &&
          count(B, (w: any) =>
            w.moves
              .slice(0, 9)
              .some(
                (q: any, j: number) =>
                  w.at[j].turn === them && w.at[j].board.get(q.to)?.color === you && origin(w, q.to, j) === s0 && !w.moves.slice(0, j).some((z: any) => z.from === undefined),
              ),
          ) >= 3 &&
          mb - mp < 1.5
        ) {
          x.worth *= 0.3;
          x.failed = "same";
        }
      }
    }
    if (x.kind === "missedMaterial" && end > 0) {
      const m = x.w.moves[end];
      if (m && x.w.at[end].turn === you && caps(P, m.to, you, 0, 8) >= 3 && mb - mp < 1.5) {
        x.worth *= 0.3;
        x.failed = "same";
      }
    }
    // small things said only when they're the size of the drop, and happen soon
    if (x.kind === "thing:kingActive" && bi.role === "king" && x.best) x.worth = Math.max(x.worth, Math.min(75, 0.4 * cost));
    if (x.kind.startsWith("thing:")) {
      if (x.kind === "thing:bishopPair" && (x.mode === "missed" || x.end > 2)) {
        x.worth = 0;
        x.failed = "filler";
      }
      if (["thing:backward", "thing:openFile", "thing:kingFile", "thing:isolated", "thing:doubled"].includes(x.kind) && x.worth < 0.5 * cost) {
        x.worth = 0;
        x.failed = "filler";
      } else if (!(x.kind === "thing:kingActive" && bi.role === "king") && x.worth < 0.35 * Math.min(cost, 300)) {
        x.worth = 0;
        x.failed = "filler";
      }
    }
    if (["broken", "getsIn", "push"].includes(x.kind) && x.worth < 0.3 * Math.min(cost, 300)) {
      x.worth = 0;
      x.failed = "filler";
    }
    // could you have seen it: what comes soon goes first
    if (x.kind !== "mate" && end > 5) x.worth *= 0.7;
  }
  {
    const m = c.find((x) => x.kind === "mate");
    if (m && Math.abs(deep(L.played).at(-1)[1]) > 3) {
      const x = c.filter((x) => x !== m && x.n >= 3 && ["material", "missedMaterial"].includes(x.kind) && (x.end ?? 9) <= 1 && x.worth >= 250).sort((p, q) => q.worth - p.worth)[0];
      if (x) m.worth = x.worth - 5;
    }
  }
  for (let i = c.length - 1; i >= 0; i--) if (c[i].worth <= 0) c.splice(i, 1);

  // l. words that say more
  for (const x of c) {
    if (x.kind === "material" && x.mech === "walked" && pi.role === "pawn") x.say = `Nothing is guarding ${sq(played.to)}, so your pawn just falls.`;
    if (
      (x.kind === "material" &&
        x.mech === "skewer" &&
        !castB &&
        R &&
        b.board.kingOf(you) !== undefined &&
        between(R.from, b.board.kingOf(you)!)
          .union(between(R.to, b.board.kingOf(you)!))
          .has(best.to)) ||
      (x.kind === "material" && x.mech === "skewer" && R && between(R.from, R.to).has(best.to))
    )
      x.say += ` ${cap(BM)} shuts that line first.`;
    if (x.kind === "material" && x.mech === "left" && x.end === 1) {
      const s = P[3].moves[1]?.to;
      if (s !== undefined) {
        const n1 = [...b.kingAttackers(s, them, b.board.occupied)].length,
          g1 = [...b.kingAttackers(s, you, b.board.occupied)].length;
        const r = b.board.get(s)?.role;
        if (r)
          x.say =
            g1 === 0
              ? `Your ${pieceOn(r, s)} was already under attack, with nothing guarding it. Look after it first.`
              : n1 > g1
                ? `Your ${pieceOn(r, s)} was attacked ${n1 === 2 ? "twice" : `${n1} times`} and guarded ${g1 === 1 ? "once" : `${g1} times`}. Look after it first.`
                : x.say;
      }
    }
    if (x.kind === "mate" && cp_ && R && R.to === played.to && /is checkmate/.test(x.say)) x.say = `That ${cp_} was guarded. ${x.say}`;
    if (x.kind === "missedMaterial" && x.end === 0 && bi.role === "bishop" && Math.abs((best.from & 7) - (best.to & 7)) >= 4) x.say = `Look right along your bishop's diagonal. ${x.say}`;
    if (x.kind === "missedMaterial" && x.end === 0 && cb_ === "pawn" && !b.kingAttackers(best.to, them, b.board.occupied).nonEmpty())
      x.say = `Nothing was guarding their ${sq(best.to)} pawn. You could just take it.`;
    if (x.kind === "thing:kingActive" && bi.role === "king") x.say = `In the endgame, bring your king to the middle: ${BM}.`;
  }
  // n. start from the very next move and say what it does, not from the end of the line
  const lossOf = (x: any) => String(x.what).replace(/^win /, "");
  for (const x of c) {
    if (x.failed) continue;
    if (x.kind === "material" && x.mech === "later" && (x.end ?? 0) > 1 && reply && reply.n >= 2 && !isCastling(after, reply.m)) {
      const d = does(after, reply.m, you);
      if (!d.parts.length && !d.took) continue;
      const m = x.w.moves[x.end],
        fell = m ? origin(x.w, m.to, x.end) : -1;
      const hitIt = d.hits.some((h: any) => h.s === fell || h.s === m?.to);
      const lead_ = `${cap(mv(after, reply.m, you))}`;
      const w0 = lossOf(x);
      if (d.hits.length >= 2) x.say = `${lead_} ${d.first}. You can't save both.`;
      else if (d.parts.length && hitIt) x.say = `${lead_} ${d.first}, and you can't hold it.`;
      else if (d.parts.length)
        x.say = `${lead_} ${d.first}. ${d.check || d.hits.length ? "While you deal with that, " : ""}you lose ${/^your|^a |^an |^the /.test(w0) ? w0 : `your ${w0}`}.`.replace(/\. you/, ". You");
      else continue;
      x.mech = "next";
    }
    if (x.kind === "missedMaterial" && x.mech === "miss-later" && !castB) {
      const d = does(b, best, you);
      if (!d.parts.length && !d.took) continue;
      const lead_ = cap(BM);
      if (d.took && d.took !== "pawn" && V[d.took] >= V[bi.role] - 0.5 && d.hits.length)
        x.say = `${lead_.replace(/ takes on .*/, "")} takes their ${pieceOn(d.took, best.to)}${d.parts.length > 1 ? ", " : " and "}${d.first}.`;
      else if (d.took && d.took !== "pawn" && V[d.took] >= 2.5 && !danger(good, you).has(best.to)) x.say = `Their ${pieceOn(d.took, best.to)} was there to take: ${BM}.`;
      else if (d.hits.length >= 2) x.say = `${lead_} ${d.first}. They can't save both.`;
      else if (d.hits.length) x.say = `${lead_} ${d.first}, and they can't get out of it without losing something.`;
      else continue;
      x.mech = "miss-next";
    }
    // a fork is only the reason when what it wins is one of the pieces it hits
    if (x.kind === "missedMaterial" && x.mech === "miss-fork" && /king and pawn/.test(x.say)) {
      const w = String(x.say).match(/wins their (knight|bishop|rook|queen)/);
      if (w) x.say = `${cap(BM)} is check, and it wins their ${w[1]}.`;
    }
  }
  // m. nothing went wrong
  if (level)
    return {
      what: "nothing",
      how: "The two moves are worth the same",
      say: "Both moves are fine here. There's nothing to fix.",
      kind: "level",
      mech: "level",
      mode: "small",
      trust: 4,
      of: 4,
      worth: 0,
      steps: [],
      show: "played",
      alts: c.map((x) => [x.kind, x.n, Math.round(x.worth), x.say]),
    };
  // a small thing isn't the reason for a big drop
  const enough = 0.25 * Math.min(cost, 240);
  for (const x of c) if (x.n === 3) x.worth *= 0.88;
  const ok = c.filter((x) => x.n >= 3 && !(x.kind.startsWith("thing:") && x.worth < enough)).sort((a, b) => b.worth - a.worth);
  const top = ok[0];
  const steps = (w: any, end: number) => w.moves.slice(0, Math.min(w.moves.length, end + 1)).map((m: any, i: number) => mv(w.at[i], m, you) + (w.at[i + 1].isCheck() ? ", check" : ""));
  const next = !top && cost >= 9999 ? c.filter((x) => x.n >= 3).sort((a, b) => b.worth - a.worth)[0] : undefined;
  if (!top && next) ok.push(next);
  const top_ = top ?? next;
  if (!top_)
    return {
      what: "very little",
      how: "Nothing you can point at comes up every time",
      say:
        cost < 80
          ? `${cap(mv(b, best, you, true))} is a little better, but there isn't one clear reason. Your move is playable.`
          : `${cap(mv(b, best, you, true))} is better, but I can't point to one clear reason.`,
      kind: "none",
      mech: "none",
      mode: "small",
      trust: 0,
      of: 4,
      worth: 0,
      steps: [],
      show: "best",
      alts: c.map((x) => [x.kind, x.n, Math.round(x.worth), x.say]),
    };
  if (
    top_.end >= 6 &&
    !/next$/.test(top_.mech) &&
    ["material", "missedMaterial"].includes(top_.kind) &&
    !["fork", "miss-fork", "miss-pin", "pin", "skewer", "miss-skewer"].includes(top_.mech) &&
    !/few moves later/.test(top_.say)
  )
    top_.say += " It comes a few moves later, so it was hard to see.";
  return {
    what: top_.what,
    how: top_.how,
    say: top_.say,
    kind: top_.kind,
    mech: top_.mech,
    mode: top_.mode,
    trust: top_.n,
    of: 4,
    worth: top_.worth,
    steps: steps(top_.w, top_.end),
    show: top_.best ? "best" : "played",
    alts: ok.slice(1, 6).map((x) => [x.kind, x.n, Math.round(x.worth), x.say]),
  };
}

// ===== the headline, and three checks: the real loss, a line opened, what if they take it =====
const art = (r: string) => `a ${r}`;
const cen = (s: number) => [27, 28, 35, 36].includes(s);
const plain = (w: string) =>
  w
    .replace(/^the chance to /, "")
    .replace(/^win /, "")
    .replace(/^(your|their) ([a-h][1-8]) pawn$/, "a pawn")
    .replace(/^(your|their) (knight|bishop|rook|pawn|queen)( on [a-h]\d)?$/, (_: any, __: any, r: string) => (r === "queen" ? "QUEEN" : art(r)))
    .replace(/^(your|their) queen for /, "QUEEN for ");
const loses = (w: string) => `You lose ${plain(w).replace("QUEEN", "your queen")}`,
  wins = (w: string) => `win ${plain(w).replace("QUEEN", "their queen")}`;
const MISS = "You missed a chance to ";
export function explain(b: Chess, playedU: string, bestU: string, L: Lines): Answer | undefined {
  const a: any = method(b, L);
  if (!a) return a;
  const you = b.turn,
    them = opposite(you);
  const best = norm(b, bestU),
    played = norm(b, playedU);
  const bi = b.board.get(best.from)!,
    pi = b.board.get(played.from)!;
  const Ds = ["14", "16", "18", "20"];
  const Lb = Ds.map((d) => L.best[d])
      .filter(Boolean)
      .map((x: any) => walk(b, x[2])),
    Lp = Ds.map((d) => L.played[d])
      .filter(Boolean)
      .map((x: any) => walk(b, x[2]));
  const BM = mv(b, best, you, true);
  const castB = isCastling(b, best);
  // 1. the real loss: a guarded pawn only falls because something bigger is attacked too
  if (a.kind === "material" && /pawn/.test(a.what) && ["next", "later", "checkFirst"].includes(a.mech)) {
    let hit: any,
      n = 0;
    for (const w of Lp) {
      let f: any;
      for (let j = 1; j < Math.min(w.moves.length, 8) && !f; j += 2) {
        const d = does(w.at[j], w.moves[j], you);
        for (const h of d.hits) {
          if (V[h.role as "pawn"] < 3 || h.role === "queen") continue;
          for (let k = j + 2; k < Math.min(w.moves.length, j + 8); k += 2) {
            const m = w.moves[k];
            if (m.to === h.s && w.at[k].board.get(m.to)?.color === you && w.at[k].board.get(m.to)?.role === h.role && !w.moves.slice(j, k).some((z: any) => z.from === h.s || z.to === h.s)) {
              f = { h, j, w, by: w.moves[j], p: w.at[j] };
              break;
            }
          }
          if (f) break;
        }
      }
      if (f) {
        n++;
        hit = f;
      }
    }
    if (n >= Math.min(3, Lp.length) && hit) {
      const first = does(hit.w.at[1], hit.w.moves[1], you);
      const at = pieceOn(hit.h.role, hit.h.s);
      const r1 = hit.w.at[1].board.get(hit.w.moves[1].from)?.role;
      a.head = hit.j > 1 ? `You've allowed the opponent to ${r1 === "knight" || r1 === "bishop" ? "develop" : "attack"} with tempo` : `You've allowed an attack on your ${hit.h.role}`;
      a.what = `your ${at}`;
      a.mech = "realLoss";
      a.say =
        hit.j > 1
          ? `${cap(mv(hit.w.at[1], hit.w.moves[1], you))} ${first.first ?? "comes first"}. Then ${mv(hit.p, hit.by, you)} attacks your ${at}.`
          : `${cap(mv(hit.p, hit.by, you))} attacks your ${at}, and you can't look after everything.`;
    }
  }
  // 2. a move that opens a line attacks with two pieces
  const dB = castB ? undefined : does(b, best, you);
  if (dB && a.show === "best" && ["hits", "initiative", "time", "none"].includes(a.kind) && dB.hits.length >= 2 && dB.hits.some((h) => V[h.role as "pawn"] >= 3 && h.open)) {
    a.say = `${cap(BM)} ${dB.first}.`;
    a.head = MISS + "attack two pieces at once";
    a.mech = "twoAtOnce";
    a.kind = "hits";
  }
  // 3. what if they take it
  if (!castB && !b.board.get(best.to) && ["hits", "none", "initiative", "push", "break"].includes(a.kind)) {
    const g = b.clone();
    g.play(best);
    const mineLost = V[bi.role];
    const before = danger(b, them);
    const caps_ = [...g.board[them]].filter((f) => g.dests(f).has(best.to));
    let bad: any,
      ok = 0;
    for (const f of caps_) {
      const g2 = g.clone();
      const taker = g.board.get(f)!.role;
      g2.play({ from: f, to: best.to });
      const d = [...danger(g2, them)].filter(([q, v]) => q !== best.to && v - mineLost >= 2 && (before.get(q) ?? 0) < v && V[g2.board.get(q)!.role] >= 3).sort((x, y) => y[1] - x[1])[0];
      if (d && !bad) bad = { taker, q: d[0], p: g2 };
      else if (!d) ok++;
    }
    if (bad && !ok && bi.role === "pawn") {
      const by = [...bad.p.kingAttackers(bad.q, you, bad.p.board.occupied)]
        .filter((f: number) => bad.p.dests(f).has(bad.q))
        .sort((x: number, y: number) => V[bad.p.board.get(x).role as "pawn"] - V[bad.p.board.get(y).role as "pawn"])[0];
      if (by !== undefined) {
        const r = bad.p.board.get(bad.q)!.role;
        if (a.kind === "none") a.say = `${cap(BM)} offers a pawn they can't take.`;
        a.say =
          a.say.replace(/, and (it|they) ha(s|ve) to (move|answer)\..*$/, ".") +
          ` If their ${bad.taker} takes the pawn, your ${bad.p.board.get(by).role} takes the ${bad.q === best.to ? bad.taker : pieceOn(r, bad.q)}.`;
        a.head = MISS + "play a poisoned pawn";
        a.kind = "hits";
        a.mech = "poison";
        a.show = "best";
      }
    }
  }
  // a pawn that hits two pieces is a fork, whether or not they can take it
  if (dB && bi.role === "pawn" && a.kind === "hits" && dB.hits.filter((h: any) => V[h.role as "pawn"] >= 3 && !h.open).length >= 2) {
    a.head = MISS + "play a fork";
    a.say = `${cap(BM)} is a fork: it ${dB.first}.`;
    a.mech = "pawnFork";
  }
  // a chase is for something: what the time is used for
  if (a.kind === "hits" && a.mech === "tempoMissed" && bi.role === "pawn") {
    const o = new Map<string, any>();
    for (const w of Lb) {
      const m = w.moves[2];
      if (!m) continue;
      const k = m.from + "-" + m.to;
      o.set(k, { m, w, n: (o.get(k)?.n ?? 0) + 1 });
    }
    const t = [...o.values()].sort((x, y) => y.n - x.n)[0];
    if (t && t.n >= 3 && t.w.at[2].board.get(t.m.from)?.role === "pawn" && cen(t.m.to) && !t.w.at[2].board.get(t.m.to)) {
      a.say = a.say.replace(/, and it has to move\./, `. That buys time for ${mv(t.w.at[2], t.m, you, true)}.`);
      a.space = true;
    }
  }
  if (a.mech === "castleSoon") {
    a.head = MISS + "castle";
    if (pi.role === "king") a.say = "Castle instead: your king gets safe and your rook comes out. Once the king has moved, you can't castle any more.";
  }
  if (best.promotion && a.kind !== "mateMissed" && a.kind !== "mate") {
    a.head = MISS + "make a new queen";
    a.say = `${cap(BM)}, and your pawn becomes a queen.`;
    a.kind = "queensMissed";
    a.mech = "queens";
    a.show = "best";
  }
  // ---- the headline ----
  if (!a.head) {
    const up = (s: number) => (you === "white" ? s >> 3 : 7 - (s >> 3));
    const home = (bi.role === "knight" || bi.role === "bishop") && up(best.from) === 0;
    const k = a.kind,
      m = a.mech;
    const T: Record<string, string> = {
      mate: "You've allowed checkmate",
      mateMissed: MISS + "force checkmate",
      forkReply: "You've allowed a fork",
      replyLine: "You've allowed a discovered attack",
      hitsPin: "Your pinned piece comes under attack",
      stayPinned: "Your piece stays pinned",
      pinned: "You walk into a pin",
      skewerKing: "You've allowed a skewer",
      tempoFork: MISS + "play a fork, with tempo",
      threatFork: MISS + "threaten a fork",
      pins: MISS + "pin a piece",
      lineUp: MISS + "set up a discovered attack",
      openLine: MISS + `open a line for your ${/own (\w+)/.exec(a.say)?.[1] ?? "pieces"}`,
      alsoHits: MISS + "attack two pieces at once",
      theirCastle: MISS + "stop them castling",
      castle: "You lose the right to castle",
      castleNow: MISS + "castle",
      takeCentre: MISS + "take space in the centre",
      develop: MISS + `develop your ${bi.role}`,
      guardBishop: "You gave up the bishop guarding your king",
      perpetual: MISS + "save the game with a draw",
      stopPawn: MISS + "stop their passed pawn",
      queens: "You've allowed their pawn to queen",
      queensMissed: MISS + "make a new queen",
      pushPassed: MISS + "push your passed pawn",
      break: MISS + "break in the centre",
      challenge: MISS + "trade off their best piece",
      journey: MISS + `improve your ${bi.role}`,
      rightPiece: MISS + "put the right piece on that square",
      fileFirst: MISS + "take the open file",
      seventh: MISS + "reach the seventh rank",
      tradeBehind: "You let them trade when you're behind",
      keepQueens: "You trade queens too soon",
      queenEarly: "Your queen comes out too early",
      sameTake: "You take back with the wrong piece",
      unblock: "You open the way for their piece",
      shield: "You move the piece that was shielding",
      earlyCheck: a.mode === "allowed" ? "The check comes too early" : "The check leads nowhere",
      checks: "Your king isn't safe",
      kingGuard: "Your king had two jobs",
      knightSquare: "You take your knight's best square",
      opensFile: "You open a file for their rook",
      initiative: "You've allowed the opponent to take the initiative",
      getsIn: "You've allowed their piece into a strong square",
      shutIn: "Your piece gets stuck",
      chaseTo: "You help their queen to a better square",
      push: "You've allowed the opponent to gain a tempo",
      time: "You lose a tempo",
      pawnEnding: "The pawn ending is the wrong one",
      level: "Both moves are fine",
      none: "A little more accurate",
      broken: "Your pawns get weak",
      kingFile: "You open a line to your king",
      edgeKnight: "Your knight goes to the edge",
      order: "Right idea, wrong order",
    };
    if (k === "missedMaterial") a.head = MISS + (m === "miss-fork" ? "play a fork" : m === "miss-uncover" ? "play a discovered attack" : m === "miss-skewer" ? "play a skewer" : wins(a.what));
    else if (k === "tempoWin") a.head = MISS + "gain a tempo and " + wins(a.what);
    else if (k === "hits")
      a.head =
        MISS +
        (/falls\.$/.test(a.say)
          ? "go after a weak piece"
          : home
            ? "develop with tempo"
            : bi.role === "pawn" && up(best.to) >= 3 && (best.to & 7) >= 2 && (best.to & 7) <= 5
              ? "gain space with tempo"
              : "gain a tempo");
    else if (k === "material")
      a.head =
        m === "fork"
          ? "You've allowed a fork"
          : m === "pin"
            ? "Your piece is pinned"
            : m === "skewer"
              ? "You've allowed a skewer"
              : m === "discovery"
                ? "You've allowed a discovered attack"
                : loses(a.what);
    else if (k.startsWith("thing:"))
      a.head =
        (
          {
            farPassed: a.mode === "missed" ? MISS + "run with your passed pawn" : "You let their pawn get close to queening",
            outpost: MISS + "take an outpost",
            centre: MISS + "take the centre",
            kingActive: MISS + "bring your king into the game",
            bishopPair: "You give up the bishop pair",
            atHome: "You fall behind in development",
            backward: "Your pawns get weak",
          } as any
        )[m] ?? "Your position gets weaker";
    else a.head = T[k] ?? "A better move was there";
  }
  if (
    a.head === "You've allowed a fork" &&
    /pawn/.test(a.say) &&
    !/king and (knight|bishop|rook|queen)|(queen|rook|knight|bishop) and (knight|bishop|rook|queen)/.test(a.say.replace(/takes your [^.]*? and hits/, "hits"))
  )
    a.head = "You've allowed the opponent to attack two things at once";
  // what the better line really takes (in at least three of the four looks), so a headline never promises more
  {
    const n: Record<string, number> = {};
    for (const w of Lb) {
      const got = new Set<string>();
      for (let j = 0; j < Math.min(7, w.moves.length); j += 2) {
        const t = w.at[j].board.get(w.moves[j].to);
        if (t && t.color === them) got.add(t.role);
      }
      for (const r of got) n[r] = (n[r] ?? 0) + 1;
    }
    a.falls = Object.keys(n).filter((r) => n[r] >= Math.min(3, Lb.length));
  }
  if (!castB) {
    const t = b.board.get(best.to);
    if (t && t.color === them) a.takes = t.role;
  }
  return a;
}
