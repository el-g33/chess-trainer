// Settings › Gameplay › Game reviews: the opt-in download of full-strength
// Stockfish (about 100 MB) for deep reviews, its progress, and removing it.

import {
  allowMobileData, connectionKind, fullState, mobileDataAllowed, onFullChange, pauseDownload, removeFull, retryFull,
  setupFullEngine, startDownload, waitForWifi, whenFullFails,
} from "../fullEngine";
import { element } from "./coach";
import { $ } from "./dom";
import { message } from "./popups";

const mb = (bytes: number) => Math.round(bytes / 1_000_000);
const ABOUT = "about 100 MB";

/** The question before downloading on mobile data (or when the phone can't
 *  say which it's on). Resolves true to download now. */
function ask(mobile: boolean): Promise<boolean> {
  const box = $<HTMLDialogElement>("sf-ask");
  $("sf-ask-title").textContent = mobile ? "You're on mobile data" : "Download full strength?";
  $("sf-ask-text").textContent = mobile
    ? "Full-strength Stockfish is about 100 MB. Download it now on mobile data, or wait until you're on Wi-Fi?"
    : "Full-strength Stockfish is about 100 MB, kept on this device. If you're on mobile data, it uses about 100 MB of it.";
  $("sf-ask-always-row").hidden = !mobile;
  $<HTMLInputElement>("sf-ask-always").checked = false;
  $("sf-ask-yes").textContent = "Download now";
  $("sf-ask-no").textContent = mobile ? "Wait for Wi-Fi" : "Not now";
  return new Promise((resolve) => {
    const done = (yes: boolean) => {
      $("sf-ask-yes").onclick = $("sf-ask-no").onclick = null;
      box.onclose = null;
      if (box.open) box.close();
      if (yes && mobile && $<HTMLInputElement>("sf-ask-always").checked) allowMobileData(true);
      resolve(yes);
    };
    $("sf-ask-yes").onclick = (event) => (event.preventDefault(), done(true));
    $("sf-ask-no").onclick = (event) => (event.preventDefault(), done(false));
    box.onclose = () => done(false);
    box.showModal();
  });
}

/** Download (or carry on), asking first on mobile data unless it's allowed. */
async function download() {
  const kind = connectionKind();
  if (kind === "mobile" && !mobileDataAllowed()) {
    if (!(await ask(true))) {
      waitForWifi(); // kept as paused: it starts by itself on Wi-Fi
      return;
    }
  } else if (kind === "unknown" && fullState().kind === "none") {
    if (!(await ask(false))) return;
  }
  void startDownload();
}

function checkbox(text: string, on: boolean, change: (on: boolean) => void, note?: string): HTMLElement {
  const wrap = element("div", "sf-check");
  const label = element("label", "check");
  const input = element("input");
  input.type = "checkbox";
  input.checked = on;
  input.addEventListener("change", () => change(input.checked));
  label.append(input, ` ${text}`);
  wrap.append(label);
  if (note) wrap.append(element("p", "sf-note", note));
  return wrap;
}

function button(text: string, act: () => void, accent = false): HTMLButtonElement {
  const b = element("button", accent ? "accent" : "", text);
  b.type = "button";
  b.addEventListener("click", act);
  return b;
}

function link(text: string, act: () => void): HTMLButtonElement {
  const made = button(text, act);
  made.className = "link-button";
  return made;
}

/** Remove full strength, once you've said so: getting it back is another download. */
async function remove(size: number) {
  if (await message("Remove full strength?",
    `This frees ${mb(size)} MB. Deep reviews will use the built-in Stockfish. To get it back, you'd download it again.`, true)) void removeFull();
}

function mobileBox(): HTMLElement {
  return checkbox("Allow download on mobile data", mobileDataAllowed(), (on) => {
    allowMobileData(on);
    draw();
  }, mobileDataAllowed() ? "On: it downloads on mobile data without asking." : "Off: if you're on mobile data, I'll ask first.");
}

function timeLeft(left: number, perSecond?: number): string {
  if (!perSecond) return "";
  const seconds = left / perSecond;
  if (seconds < 50) return "less than a minute left";
  const minutes = Math.round(seconds / 60);
  return minutes <= 1 ? "about a minute left" : `about ${minutes} minutes left`;
}

function progress(done: number, size: number): HTMLElement {
  const bar = element("div", "sf-bar");
  const fill = element("div", "sf-fill");
  fill.style.width = `${size ? Math.round((100 * done) / size) : 0}%`;
  bar.append(fill);
  return bar;
}

const PAUSED: Record<string, string> = {
  you: "Paused. Carry on whenever you like.",
  mobile: "Paused: you're on mobile data. It carries on when you're back on Wi-Fi, or allow mobile data below.",
  offline: "Paused: you're offline. It carries on when you're back online.",
  error: "The download stopped. Try again in a moment.",
};

export function draw() {
  const host = document.getElementById("sf-full");
  if (!host) return;
  const state = fullState();
  const parts: HTMLElement[] = [];
  if (state.kind === "none") {
    const note = element("p", "sf-note", "Deep reviews can use full-strength Stockfish, which sees further. ");
    note.append(link(`Download it (${ABOUT})`, () => void download()));
    parts.push(note);
  } else if (state.kind === "downloading" || state.kind === "paused") {
    const head = element("div", "sf-row");
    head.append(
      element("span", "sf-label", state.kind === "downloading" ? "Downloading full strength" : "Full strength: paused"),
      element("strong", "", `${mb(state.done)} of ${mb(state.size) || 99} MB`),
    );
    parts.push(head, progress(state.done, state.size));
    if (state.kind === "downloading") {
      const on = connectionKind() === "wifi" ? "On Wi-Fi" : connectionKind() === "mobile" ? "On mobile data" : "";
      const left = timeLeft(state.size - state.done, state.perSecond);
      if (on || left) parts.push(element("p", "sf-note", [on, left].filter(Boolean).join(" · ")));
      parts.push(element("p", "sf-note",
        "Carry on using the app: everything uses Lite until this is done. If you close the app, it picks up where it left off next time."));
    } else {
      parts.push(element("p", "sf-note", PAUSED[state.why]));
    }
    if (state.kind === "paused" && state.why === "mobile") parts.push(mobileBox());
    const buttons = element("div", "sf-buttons");
    buttons.append(
      state.kind === "downloading" ? button("Pause", () => pauseDownload()) : button("Carry on", () => void download(), true),
      button("Cancel", () => void removeFull()),
    );
    parts.push(buttons);
  } else if (state.kind === "ready") {
    const note = element("p", "sf-note", `Deep reviews use full-strength Stockfish (${mb(state.size)} MB on this device). `);
    note.append(link("Remove it", () => void remove(state.size)));
    parts.push(note);
  } else {
    parts.push(element("p", "sf-note",
      "This phone ran short of memory with full-strength Stockfish, so I'm using the built-in one for now."));
    const buttons = element("div", "sf-buttons");
    buttons.append(button("Try again", retryFull, true), button(`Remove (frees ${mb(state.size)} MB)`, () => void removeFull()));
    parts.push(buttons);
  }
  host.replaceChildren(...parts);
}

export function setupEngineSettings() {
  onFullChange(draw);
  whenFullFails(() => void message("Stockfish",
    "This phone ran short of memory with full-strength Stockfish, so I'm using the built-in one for now. You can try again in Settings."));
  setupFullEngine();
  draw();
}
