import { t } from "../i18n";
import { CodeIcon, ListIcon, LogIcon, TableIcon } from "./icons";

// The panes a phone's workbench shows one at a time.
export type PhonePane = "list" | "editor" | "result" | "console";

const PANES: { id: PhonePane; label: string; Icon: typeof ListIcon }[] = [
  { id: "list", label: "목록", Icon: ListIcon },
  { id: "editor", label: "에디터", Icon: CodeIcon },
  { id: "result", label: "결과", Icon: TableIcon },
  { id: "console", label: "콘솔", Icon: LogIcon },
];

// On a window too narrow for the panes side by side (a phone; dock.ts,
// useNarrowWindow) the workbench shows one of them, picked here at the
// bottom where a thumb reaches (App, data-phone-pane). Only a query tab has
// an editor.
export function PhoneTabs({
  pane,
  editor,
  onPane,
}: {
  pane: PhonePane;
  editor: boolean;
  onPane(pane: PhonePane): void;
}) {
  return (
    <nav className="phone-tabs" aria-label={t("화면 칸")}>
      {PANES.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          className={pane === id ? "active" : undefined}
          aria-pressed={pane === id}
          disabled={id === "editor" && !editor}
          onClick={() => onPane(id)}
        >
          <Icon size={18} />
          <span>{t(label)}</span>
        </button>
      ))}
    </nav>
  );
}
