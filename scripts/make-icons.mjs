// Draws the app's logo (the queen from the background art, in the buttons' teal,
// on the violet theme's own violet) and saves the sizes an installed app needs
// into public/icons/:
//   icon.svg, icon-192.png, icon-512.png   rounded corners (tabs, desktops)
//   maskable-512.png                       Android: the phone cuts its own shape
//   apple-touch-icon.png (180)             iPhone and iPad: iOS rounds the corners
// The violet must stay the same as background_color in public/manifest.webmanifest:
// Android shows the logo on that colour while the app starts, so only the queen shows.
// Needs Playwright (for its browser):  node scripts/make-icons.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = new URL("..", import.meta.url);
const TEAL = "#5ee0e6";
const VIOLET = JSON.parse(readFileSync(new URL("public/manifest.webmanifest", root), "utf8")).background_color;

const art = readFileSync(new URL("src/art/wQ.svg", root), "utf8");
const queen = art.slice(art.indexOf(">") + 1, art.lastIndexOf("</svg>"))
  .replace(/<linearGradient.*?<\/linearGradient>/gs, "")
  .replace(/fill="[^"]*"/g, `fill="${TEAL}"`).replace(/stroke="[^"]*"/g, `stroke="${TEAL}"`);

/** The logo: the queen (drawn on a 50 x 50 grid) in the middle, taking `share` of it. */
function logo(share, corner) {
  const edge = (512 * (1 - share)) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${corner}" fill="${VIOLET}"/>` +
    `<g fill-rule="evenodd" clip-rule="evenodd" transform="translate(${edge.toFixed(2)} ${edge.toFixed(2)}) scale(${((512 * share) / 50).toFixed(4)})">${queen}</g></svg>`;
}

const icons = new URL("public/icons/", root);
writeFileSync(new URL("icon.svg", icons), logo(0.76, 104));
const browser = await chromium.launch();
for (const [name, size, svg] of [
  ["icon-192.png", 192, logo(0.76, 104)],
  ["icon-512.png", 512, logo(0.76, 104)],
  ["maskable-512.png", 512, logo(0.64, 0)],
  ["apple-touch-icon.png", 180, logo(0.7, 0)],
]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  writeFileSync(new URL(name, icons), await page.screenshot({ omitBackground: true }));
  await page.close();
}
await browser.close();
