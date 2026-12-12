// Settings > Repertoire: the openings you play, as White and as Black against
// each first move, and the month you took each one up.

import { avatarSvg } from "../avatar";
import { currentName } from "../openings";
import { type Slot, SLOTS, loadRepertoire, openingsForSlot, saveRepertoire } from "../repertoire";

const NOT_SET = "";

export function setupRepertoireSettings() {
  const face = document.getElementById("rep-face");
  if (face) face.innerHTML = avatarSvg("talk", 52);
  const saved = loadRepertoire();
  for (const slot of SLOTS) {
    const box = document.querySelector<HTMLSelectElement>(`[data-rep-slot="${slot}"]`);
    const since = document.querySelector<HTMLInputElement>(`[data-rep-since="${slot}"]`);
    if (!box || !since) continue;
    box.replaceChildren(new Option("Not set", NOT_SET), ...openingsForSlot(slot).map((o) => new Option(o.name, o.name)));
    const choice = saved[slot];
    box.value = choice ? currentName(choice.opening) : NOT_SET;
    if (box.selectedIndex < 0) box.value = NOT_SET;
    since.value = choice?.since ?? "";
    // "Playing it since" only once an opening is chosen
    const showSince = () => {
      since.hidden = !box.value;
      const label = since.closest(".settings-grid")?.querySelector<HTMLElement>(`label[for="${since.id}"]`);
      if (label) label.hidden = !box.value;
    };
    showSince();
    box.addEventListener("change", () => {
      showSince();
      save(slot, box, since);
    });
    since.addEventListener("change", () => save(slot, box, since));
  }
}

function save(slot: Slot, box: HTMLSelectElement, since: HTMLInputElement) {
  const repertoire = loadRepertoire();
  if (!box.value) delete repertoire[slot];
  else repertoire[slot] = { opening: box.value, ...(since.value ? { since: since.value } : {}) };
  saveRepertoire(repertoire);
}
