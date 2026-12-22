import { useState, type ReactNode } from "react";
import { useSidewaysPhone } from "../dock";
import { t } from "../i18n";
import type { ConnSummary } from "../store";
import { connLabel, type LinkMark } from "./ConnSwitcher";
import { DriverIcon } from "./DriverIcon";
import { ChevronDownIcon, ExpandIcon, MoreIcon, PlugIcon, PlusIcon, RotateIcon } from "./icons";
import { PhoneMenu } from "./PhoneSheet";

interface PhoneBarProps {
  conns: ConnSummary[];
  activeId: string | null;
  // What the server last said about each connection (ConnSwitcher).
  links: Record<string, LinkMark>;
  onSwitch(id: string): void;
  onClose(id: string): void;
  onNew(): void;
  onHome(): void;
  // Absent where there is nothing to give the room to.
  onExpand?(): void;
  // Absent for a workbench that keeps its own menu.
  onMore?(): void;
  children?: ReactNode;
}

// A phone's top bar: the connection in front, whose sheet switches, closes
// and opens connections, then what acts on the whole view.
export function PhoneBar({
  conns,
  activeId,
  links,
  onSwitch,
  onClose,
  onNew,
  onHome,
  onExpand,
  onMore,
  children,
}: PhoneBarProps) {
  const [open, setOpen] = useState(false);
  const sideways = useSidewaysPhone();
  const active = conns.find((conn) => conn.id === activeId);
  const lost = active !== undefined && links[active.id]?.lost === true;
  return (
    <header className="phone-bar surface-top">
      <button
        type="button"
        className={`phone-conn${lost ? " lost" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {active !== undefined ? <DriverIcon kind={active.kind} size={22} /> : null}
        <span className="phone-conn-name">{active !== undefined ? connLabel(active) : t("연결")}</span>
        <ChevronDownIcon size={10} />
      </button>
      <span className="spacer" />
      {window.TablePeekAndroid !== undefined ? (
        <button
          type="button"
          className="phone-icon"
          aria-label={sideways ? t("세로로 보기") : t("가로로 보기")}
          onClick={() => window.TablePeekAndroid?.rotate(!sideways)}
        >
          <RotateIcon size={15} />
        </button>
      ) : null}
      {onExpand !== undefined ? (
        <button type="button" className="phone-icon" aria-label={t("넓게 보기")} onClick={onExpand}>
          <ExpandIcon size={13} />
        </button>
      ) : null}
      {children}
      {onMore !== undefined ? (
        <button type="button" className="phone-icon" aria-label={t("더 보기")} onClick={onMore}>
          <MoreIcon size={14} />
        </button>
      ) : null}
      {open ? (
        <PhoneMenu
          title={t("연결")}
          items={[
            ...conns.map((conn) => ({
              label: connLabel(conn),
              icon: <DriverIcon kind={conn.kind} size={28} />,
              checked: conn.id === activeId,
              onSelect: () => onSwitch(conn.id),
            })),
            { label: t("새 연결"), icon: <PlusIcon size={13} />, separatorBefore: true, onSelect: onNew },
            { label: t("모든 연결 보기"), icon: <PlugIcon size={13} />, onSelect: onHome },
            ...(active !== undefined && !active.is_default
              ? [{ label: t("이 연결 끊기"), danger: true, separatorBefore: true, onSelect: () => onClose(active.id) }]
              : []),
          ]}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </header>
  );
}
