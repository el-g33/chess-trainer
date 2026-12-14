// Copies the browser build of Stockfish (lite, single-threaded: ~1.8 MB,
// needs no special server headers) from node_modules into public/stockfish,
// so it is served as plain files beside the app. Runs after `npm install`.
// Also the full-strength build (single-threaded, ~99 MB), which the app only
// downloads when someone asks for it in Settings, with full.json: its size and
// a checksum of each part, so a download in parts can be checked as it goes.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules", "stockfish");
const target = join(root, "public", "stockfish");

const files = [
  // The .js finds its .wasm by its own file name, so both keep their names.
  ["bin/stockfish-19-lite-single.js", "stockfish-19-lite-single.js"],
  ["bin/stockfish-19-lite-single.wasm", "stockfish-19-lite-single.wasm"],
  ["bin/stockfish-19-single.js", "stockfish-19-single.js"],
  ["bin/stockfish-19-single.wasm", "stockfish-19-single.wasm"],
  ["Copying.txt", "Copying.txt"],
];
// The download's part size (the app keeps each part as it arrives)
const PART = 8 * 1024 * 1024;

if (!existsSync(source)) {
  const full = readFileSync(join(target, "stockfish-19-single.wasm"));
const parts = [];
for (let at = 0; at < full.length; at += PART) {
  parts.push(createHash("sha256").update(full.subarray(at, at + PART)).digest("hex"));
}
writeFileSync(join(target, "full.json"), JSON.stringify({ size: full.length, part: PART, parts }));
console.log("copy-engine: stockfish package not installed yet, skipping");
  process.exit(0);
}
mkdirSync(target, { recursive: true });
for (const [from, to] of files) {
  copyFileSync(join(source, from), join(target, to));
}
const full = readFileSync(join(target, "stockfish-19-single.wasm"));
const parts = [];
for (let at = 0; at < full.length; at += PART) {
  parts.push(createHash("sha256").update(full.subarray(at, at + PART)).digest("hex"));
}
writeFileSync(join(target, "full.json"), JSON.stringify({ size: full.length, part: PART, parts }));
console.log("copy-engine: Stockfish copied to public/stockfish");
