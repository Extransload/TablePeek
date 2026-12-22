// The settings sheet docked at the window's right edge (SettingsSheet), and
// the app area left of it. The app gives up the sheet's width (styles.css,
// html.settings-docked, --settings-dock); overlays the page places itself
// keep to the area they open in, so one opened over the app never covers the
// sheet, and follow as the sheet is resized.

import { useSyncExternalStore } from "react";
import { animate, DURATION, EASE } from "./motion";

// Narrower than the sheet's least width beside the app's least room
// (SettingsSheet), or a phone on its side, matching styles.css's phone
// breakpoint: no room to dock. A phone is told by its screen's height, not the
// window's, which a tablet's keyboard shortens as much.
const NARROW_QUERY = "(max-width: 640px), (pointer: coarse) and (max-device-height: 500px)";
// Of those, the ones on their side (styles.css, "A phone on its side").
const SIDEWAYS_QUERY = "(pointer: coarse) and (max-device-height: 500px) and (min-width: 641px)";
let narrowList: MediaQueryList | null = null;
let sidewaysList: MediaQueryList | null = null;

// For what is drawn rather than rendered (the canvas grid).
export function isNarrowWindow(): boolean {
  return typeof window !== "undefined" && narrowWindow().matches;
}

function narrowWindow(): MediaQueryList {
  narrowList ??= window.matchMedia(NARROW_QUERY);
  return narrowList;
}

function subscribeNarrow(listener: () => void): () => void {
  const list = narrowWindow();
  list.addEventListener("change", listener);
  return () => list.removeEventListener("change", listener);
}

// Whether the window is too narrow to dock the settings sheet beside the
// app, following it as the window (or a phone's rotation) changes.
export function useNarrowWindow(): boolean {
  return useSyncExternalStore(subscribeNarrow, () => narrowWindow().matches);
}

function sidewaysWindow(): MediaQueryList {
  sidewaysList ??= window.matchMedia(SIDEWAYS_QUERY);
  return sidewaysList;
}

export function isSidewaysPhone(): boolean {
  return sidewaysWindow().matches;
}

function subscribeSideways(listener: () => void): () => void {
  const list = sidewaysWindow();
  list.addEventListener("change", listener);
  return () => list.removeEventListener("change", listener);
}

// Whether the page is on a phone held sideways, following its rotation.
export function useSidewaysPhone(): boolean {
  return useSyncExternalStore(subscribeSideways, isSidewaysPhone);
}

let dock = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

// The sheet's width while it is docked, null once it closes. As it comes in
// or goes, the app gives up the room or takes it back on the sheet's own
// timing (styles.css, tablepeek-sheet-in; overlayMotion.ts, its exit), so
// the app moves with it; a resize just follows the edge.
export function setSettingsDock(width: number | null): void {
  const root = document.documentElement;
  const was = dock;
  root.classList.toggle("settings-docked", width !== null);
  if (width === null) {
    root.style.removeProperty("--settings-dock");
  } else {
    root.style.setProperty("--settings-dock", `${width}px`);
  }
  const app = document.querySelector(".app");
  if (app !== null && was === 0 && width !== null) {
    animate(app, [{ paddingRight: "0px" }, { paddingRight: `${width}px` }], {
      duration: DURATION.spring,
      easing: EASE.spring,
    });
  } else if (app !== null && was !== 0 && width === null) {
    animate(app, [{ paddingRight: `${was}px` }, { paddingRight: "0px" }], { duration: DURATION.slow, easing: EASE.in });
  }
  const next = width ?? 0;
  if (next !== dock) {
    dock = next;
    notify();
  }
}

// The width of the app area: the window's, less the docked sheet's.
export function appAreaWidth(): number {
  return Math.max(0, window.innerWidth - dock);
}

// The right edge an overlay opened at `x` stays left of: the app area's for
// one opened over the app, the window's for one opened on the sheet itself.
export function overlayRight(x: number): number {
  const app = appAreaWidth();
  return x < app ? app : window.innerWidth;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("resize", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("resize", listener);
  };
}

// The app area's width, rendering again as the window or the sheet resizes.
export function useAppAreaWidth(): number {
  return useSyncExternalStore(subscribe, appAreaWidth);
}
