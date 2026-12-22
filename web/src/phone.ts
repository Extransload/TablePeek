// What a phone adds to the page: its on-screen keyboard, its back button, and
// bars that fold away while a long list is read. The layout itself follows the
// window's width (dock.ts, useNarrowWindow).

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { isSidewaysPhone } from "./dock";
import { gridZoom } from "./grid/zoom";
import { reducedMotion } from "./motion";

declare global {
  interface Window {
    // The Android app's back button (MainActivity.kt): true when the page
    // closed something and the app should stay as it is.
    tablepeekBack?: () => boolean;
    // What the Android app offers the page (MainActivity.kt).
    TablePeekAndroid?: {
      share(path: string): boolean;
      // Turns the page sideways or upright, rotation locked or not.
      rotate(sideways: boolean): void;
    };
  }
}

// Shorter than the tallest seen at this width by at least this much: the
// keyboard is up (the browser's own bars coming and going take less).
const KEYBOARD_MIN = 120;

let seenWidth = 0;
let tallest = 0;
let keyboardOpen = false;
const keyboardListeners = new Set<() => void>();

function measureKeyboard(): void {
  const viewport = window.visualViewport;
  // Pinch zoom shrinks the visual viewport too; its scale undoes that.
  const height = viewport === null ? window.innerHeight : viewport.height * viewport.scale;
  if (window.innerWidth !== seenWidth) {
    seenWidth = window.innerWidth;
    tallest = 0;
  }
  // Turned on its side, a phone may tell its new width before its new height.
  tallest = Math.min(Math.max(tallest, height), window.screen.height);
  const open = tallest - height > KEYBOARD_MIN;
  if (open !== keyboardOpen) {
    keyboardOpen = open;
    for (const listener of keyboardListeners) {
      listener();
    }
  }
}

function subscribeKeyboard(listener: () => void): () => void {
  if (keyboardListeners.size === 0) {
    measureKeyboard();
    window.addEventListener("resize", measureKeyboard);
    window.visualViewport?.addEventListener("resize", measureKeyboard);
  }
  keyboardListeners.add(listener);
  return () => {
    keyboardListeners.delete(listener);
    if (keyboardListeners.size === 0) {
      window.removeEventListener("resize", measureKeyboard);
      window.visualViewport?.removeEventListener("resize", measureKeyboard);
    }
  };
}

// Whether the on-screen keyboard is up, told by the page losing height to it.
export function useKeyboardOpen(): boolean {
  return useSyncExternalStore(subscribeKeyboard, () => keyboardOpen);
}

const backs: { current: () => void }[] = [];

// While `active`, the back button calls `onBack`; the last one in goes first.
export function useBack(active: boolean, onBack: () => void): void {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!active) {
      return;
    }
    backs.push(ref);
    return () => {
      backs.splice(backs.indexOf(ref), 1);
    };
  }, [active]);
}

window.tablepeekBack = () => {
  const top = backs[backs.length - 1];
  if (top !== undefined) {
    top.current();
    return true;
  }
  // The dialogs all close on Escape.
  if (document.querySelector(".modal-backdrop, .palette-backdrop, .settings-sheet") !== null) {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    return true;
  }
  return false;
};

// The bars' heights (styles.css, "Phone layout"): those above the rows, upright
// and sideways, and the strip that brings them back once put away by hand.
const ABOVE = 104;
const ABOVE_SIDEWAYS = 48;
const EXIT = 28;
const FOLD_MS = 160;
// Scrolled this far one way, the bars fold; this far back, they return.
const FOLD_AFTER = 24;
const FOLD_FROM = 120;
const FOLD_ROOM = 180;

// How the bars are put away: not, by scrolling down, or by the button.
export type Folded = false | "scroll" | "pinned";

interface PhoneFold {
  folded: Folded;
  // The button: puts the bars away until it, or the strip in their place, is
  // pressed again.
  toggle(): void;
}

// Folds the bars around the result away as its rows scroll down, and brings
// them back on a little scroll up. The rows stay where they are on screen: the
// grid's scroll takes up what the bars give. `view` names what is in front;
// bars scrolled away come back when it changes.
export function usePhoneFold(appRef: RefObject<HTMLElement | null>, on: boolean, view: string): PhoneFold {
  const [folded, setFolded] = useState<Folded>(false);
  const foldedRef = useRef<Folded>(false);
  const movingRef = useRef(0);
  // The rows' scroll as last seen, and how far it has gone one way since.
  const trackRef = useRef<{ target: Element | null; top: number; run: number }>({ target: null, top: 0, run: 0 });
  const zoomRef = useRef(gridZoom());

  const set = useCallback(
    (next: Folded, scroller: Element | null) => {
      const was = foldedRef.current;
      if (was === next) {
        return;
      }
      foldedRef.current = next;
      setFolded(next);
      const app = appRef.current;
      const from = was === false ? 0 : 1;
      const to = next === false ? 0 : 1;
      if (app === null || from === to) {
        return;
      }
      cancelAnimationFrame(movingRef.current);
      const bars = isSidewaysPhone() ? ABOVE_SIDEWAYS : ABOVE;
      const above = was === "pinned" || next === "pinned" ? bars - EXIT : bars;
      const hold = scroller !== null && (to === 1 || scroller.scrollTop > 4);
      const start = performance.now();
      const length = reducedMotion() ? 0 : FOLD_MS;
      let done = from;
      const step = (now: number): void => {
        const part = length === 0 ? 1 : Math.max(0, Math.min(1, (now - start) / length));
        const at = from + (to - from) * part * (2 - part);
        app.style.setProperty("--fold", String(at));
        if (hold) {
          scroller.scrollTop -= above * (at - done);
          // Moved to hold the rows still, not by the reader: a large screen
          // folds in a few long steps, which would count as scrolling back.
          trackRef.current = { target: scroller, top: scroller.scrollTop, run: 0 };
        }
        done = at;
        movingRef.current = part < 1 ? requestAnimationFrame(step) : 0;
      };
      step(start);
    },
    [appRef],
  );

  useEffect(() => {
    if (!on) {
      set(false, null);
    } else if (foldedRef.current === "scroll") {
      set(false, null);
    }
  }, [on, view, set]);

  useEffect(() => {
    if (!on) {
      return;
    }
    const onScroll = (event: Event): void => {
      const scroller = event.target;
      if (!(scroller instanceof Element) || !scroller.matches(".grid-layer .grid-scroller")) {
        return;
      }
      const track = trackRef.current;
      const top = scroller.scrollTop;
      const moved = scroller === track.target ? top - track.top : 0;
      track.target = scroller;
      track.top = top;
      if (moved === 0) {
        return;
      }
      // A table sized up or down scrolls to keep its place.
      const zoomed = zoomRef.current !== gridZoom();
      zoomRef.current = gridZoom();
      if (zoomed || movingRef.current !== 0 || foldedRef.current === "pinned") {
        track.run = 0;
        return;
      }
      track.run = Math.sign(moved) === Math.sign(track.run) ? track.run + moved : moved;
      const { run } = track;
      const below = scroller.scrollHeight - scroller.clientHeight - top;
      if (foldedRef.current === false && run > FOLD_AFTER && top > FOLD_FROM && below > FOLD_ROOM) {
        set("scroll", scroller);
      } else if (foldedRef.current === "scroll" && (run < -FOLD_AFTER || top <= 4)) {
        set(false, scroller);
      }
    };
    document.addEventListener("scroll", onScroll, true);
    return () => document.removeEventListener("scroll", onScroll, true);
  }, [on, set]);

  const toggle = useCallback(() => {
    const scroller = document.querySelector(".grid-layer:not(.hidden) .grid-scroller");
    set(foldedRef.current === false ? "pinned" : false, scroller);
  }, [set]);

  useBack(on && folded === "pinned", toggle);
  return { folded, toggle };
}
