import { t } from "../i18n";
import { CodeIcon, ListIcon, TableIcon } from "./icons";

// The panes a phone's workbench shows one at a time.
export type PhonePane = "list" | "editor" | "result";

const PANES: { id: PhonePane; label: string; Icon: typeof ListIcon }[] = [
  { id: "list", label: "목록", Icon: ListIcon },
  { id: "editor", label: "쿼리", Icon: CodeIcon },
  { id: "result", label: "결과", Icon: TableIcon },
];

// On a window too narrow for the panes side by side (a phone; dock.ts,
// useNarrowWindow) the workbench shows one of them, picked here at the
// bottom where a thumb reaches (App, data-phone-pane).
export function PhoneTabs({ pane, onPane }: { pane: PhonePane; onPane(pane: PhonePane): void }) {
  return (
    <nav className="phone-tabs" aria-label={t("화면 칸")}>
      {PANES.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          className={pane === id ? "active" : undefined}
          aria-pressed={pane === id}
          onClick={() => onPane(id)}
        >
          <Icon size={15} />
          <span>{t(label)}</span>
        </button>
      ))}
    </nav>
  );
}
