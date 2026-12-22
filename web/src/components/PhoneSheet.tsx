import { useEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { useBack } from "../phone";
import type { ContextMenuItem } from "./ContextMenu";
import { CheckIcon, ChevronIcon } from "./icons";

interface PhoneSheetProps {
  title: string;
  // Beside the title: a row card's arrows, say.
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
  onClose(): void;
}

// Dragged down this far, letting go closes the sheet.
const CLOSE_PULL = 70;

// Up from the bottom edge, where a thumb reaches: what a phone shows in place
// of menus, popovers and side panels. Its handle drags it away; so do a press
// outside, Escape and the back button.
export function PhoneSheet({ title, actions, className, children, onClose }: PhoneSheetProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  // A press outside closes only when it began there: the finger that opened
  // the sheet by holding still comes up over it.
  const outsideRef = useRef(false);
  const dragRef = useRef<{ id: number; y: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useBack(true, onClose);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      // Of sheets over one another, the top one.
      const layers = document.querySelectorAll(".phone-sheet-layer");
      if (event.key === "Escape" && layers[layers.length - 1] === layerRef.current) {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  function drag(event: ReactPointerEvent<HTMLDivElement>): void {
    const from = dragRef.current;
    if (from !== null && from.id === event.pointerId && sheetRef.current !== null) {
      sheetRef.current.style.transform = `translateY(${Math.max(0, event.clientY - from.y)}px)`;
    }
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    const from = dragRef.current;
    if (from === null || from.id !== event.pointerId) {
      return;
    }
    dragRef.current = null;
    if (event.type === "pointerup" && event.clientY - from.y > CLOSE_PULL) {
      onClose();
    } else if (sheetRef.current !== null) {
      sheetRef.current.style.transform = "";
    }
  }

  // On the page itself: a bar it is opened from may be glass, which would
  // hold a fixed layer inside its own box.
  return createPortal(
    <div
      ref={layerRef}
      className="phone-sheet-layer"
      onPointerDown={(event) => {
        outsideRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (outsideRef.current && event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={sheetRef}
        className={`phone-sheet${className === undefined ? "" : ` ${className}`}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div
          className="phone-sheet-grab"
          onPointerDown={(event) => {
            dragRef.current = { id: event.pointerId, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={drag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
        <div className="phone-sheet-head">
          <span className="phone-sheet-title">{title}</span>
          {actions}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

interface PhoneMenuProps {
  // Absent: the menu says nothing over its entries.
  title?: string;
  // Shown over the entries: a held cell's value, say.
  lead?: ReactNode;
  items: ContextMenuItem[];
  onClose(): void;
}

// A menu as a sheet; an entry with entries of its own opens them in place,
// and back goes up one level.
export function PhoneMenu({ title, lead, items, onClose }: PhoneMenuProps) {
  const [path, setPath] = useState<number[]>([]);
  let list = items;
  let heading = title ?? t("메뉴");
  for (const index of path) {
    const parent = list[index];
    if (parent?.submenu === undefined) {
      break;
    }
    heading = parent.label;
    list = parent.submenu;
  }
  const deep = path.length > 0;
  const hasChecks = list.some((item) => item.checked !== undefined);
  return (
    <PhoneSheet title={heading} onClose={() => (deep ? setPath(path.slice(0, -1)) : onClose())}>
      {deep ? null : lead}
      <div className="phone-menu" role="menu">
        {list.map((item, index) => (
          <button
            key={`${path.join(".")}:${index}:${item.label}`}
            type="button"
            role="menuitem"
            className={`phone-menu-item${item.danger ? " danger" : ""}${item.separatorBefore && index > 0 ? " parted" : ""}`}
            disabled={item.disabled}
            onClick={() => {
              if (item.submenu !== undefined) {
                setPath([...path, index]);
                return;
              }
              onClose();
              item.onSelect?.();
            }}
          >
            {item.icon !== undefined ? <span className="phone-menu-icon">{item.icon}</span> : null}
            {item.swatch !== undefined ? (
              <span
                className={item.swatch === "transparent" ? "context-swatch empty" : "context-swatch"}
                style={{ background: item.swatch }}
                aria-hidden="true"
              />
            ) : null}
            <span className="phone-menu-label">{item.label}</span>
            {item.value !== undefined ? <span className="phone-menu-value">{item.value}</span> : null}
            {hasChecks && item.checked ? <CheckIcon size={12} className="phone-menu-check" /> : null}
            {item.submenu !== undefined ? <ChevronIcon size={10} className="phone-menu-more" /> : null}
          </button>
        ))}
      </div>
    </PhoneSheet>
  );
}
