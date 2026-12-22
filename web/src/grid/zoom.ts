// How large a phone draws its tables, over the Data Table size in Settings:
// two fingers on the rows change it (CanvasGrid), or the ⋯ menu.

import { useSyncExternalStore } from "react";
import * as uiState from "../persist";

const STORAGE_KEY = "tablepeek.phone-grid-zoom";
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
// Let go this close to the usual size, it is the usual size.
const SNAP = 0.04;

export const ZOOM_STEPS = [0.6, 0.8, 1, 1.25, 1.5, 2];

function within(value: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
}

function load(): number {
  const stored = Number(uiState.getItem(STORAGE_KEY));
  return Number.isFinite(stored) && stored > 0 ? within(stored) : 1;
}

let zoom = load();
const listeners = new Set<() => void>();

export function gridZoom(): number {
  return zoom;
}

// While two fingers move: only the grid under them follows.
export function dragGridZoom(value: number): void {
  const next = within(value);
  zoom = Math.abs(next - 1) < SNAP ? 1 : Math.round(next * 100) / 100;
}

// Keeps the size reached; every other table takes it too.
export function keepGridZoom(): void {
  uiState.setItem(STORAGE_KEY, String(zoom));
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useGridZoom(): number {
  return useSyncExternalStore(subscribe, gridZoom);
}
