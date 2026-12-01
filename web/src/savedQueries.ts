import { saveBlobAs } from "./components/SaveLocation";
import * as uiState from "./persist";
import type { Favorite } from "./store";

// The Queries tab's own settings, kept under its "+" menu.
export type QuerySort = "name" | "created" | "modified";

const SORT_KEY = "tablepeek.queries-sort";
const AUTOSAVE_KEY = "tablepeek.queries-autosave";

export function loadQuerySort(): QuerySort {
  const value = uiState.getItem(SORT_KEY);
  return value === "created" || value === "modified" ? value : "name";
}

export function saveQuerySort(sort: QuerySort): void {
  uiState.setItem(SORT_KEY, sort);
}

// Edits made in a saved query's own tab are written back to it.
export function loadAutoSave(): boolean {
  return uiState.getItem(AUTOSAVE_KEY) !== "0";
}

export function saveAutoSave(on: boolean): void {
  uiState.setItem(AUTOSAVE_KEY, on ? "1" : "0");
}

export function sortQueries(queries: Favorite[], sort: QuerySort): Favorite[] {
  const byName = (a: Favorite, b: Favorite): number =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  return queries.slice().sort((a, b) => {
    if (sort === "created" && a.created_at !== b.created_at) {
      return b.created_at - a.created_at;
    }
    if (sort === "modified" && a.updated_at !== b.updated_at) {
      return b.updated_at - a.updated_at;
    }
    return byName(a, b);
  });
}

// Saves `sql` as a .sql file where the user picks.
export async function saveSqlFile(name: string, sql: string): Promise<void> {
  const safe = name.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "query";
  const file = safe.toLowerCase().endsWith(".sql") ? safe : `${safe}.sql`;
  await saveBlobAs(file, new Blob([sql.endsWith("\n") ? sql : `${sql}\n`], { type: "application/sql" }));
}
