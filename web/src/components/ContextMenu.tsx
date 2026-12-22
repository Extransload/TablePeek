import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { overlayRight, useNarrowWindow } from "../dock";
import { CheckIcon } from "./icons";
import { PhoneMenu } from "./PhoneSheet";

export interface ContextMenuItem {
  label: string;
  // Omitted for an item that only opens its submenu.
  onSelect?(): void;
  submenu?: ContextMenuItem[];
  // Shown with a check mark when true; any item setting it gives the whole
  // panel a check column.
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  // A colour shown as a dot before the label (a table colour, say).
  swatch?: string;
  // On a phone's sheet only: an icon before the label, and what the entry is
  // set to now after it.
  icon?: ReactNode;
  value?: string;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  // Heads the sheet a phone shows the menu in.
  title?: string;
  // The button that opened the menu: pressing it again is left to its own
  // click handler, so it closes the menu instead of reopening it.
  anchor?: Element | null;
  onClose(): void;
}

const EDGE = 4;

// The next enabled item after `from`, wrapping around; -1 when none is enabled.
function nextEnabled(items: ContextMenuItem[], from: number, step: 1 | -1): number {
  for (let offset = 1; offset <= items.length; offset += 1) {
    const index = (from + step * offset + items.length * offset) % items.length;
    if (!items[index].disabled) {
      return index;
    }
  }
  return -1;
}

// A menu at the pointer or under its button; on a phone, a sheet.
export function ContextMenu(props: ContextMenuProps) {
  return useNarrowWindow() ? (
    <PhoneMenu title={props.title} items={props.items} onClose={props.onClose} />
  ) : (
    <FloatingMenu {...props} />
  );
}

function FloatingMenu({ x, y, items, anchor, onClose }: ContextMenuProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  // Open submenus: the item index chosen at each level above the deepest.
  const [path, setPath] = useState<number[]>([]);
  // Highlighted item, moved by the mouse or the arrow keys.
  const [active, setActive] = useState<{ level: number; index: number } | null>(null);
  const [usingKeys, setUsingKeys] = useState(false);

  const levels: ContextMenuItem[][] = [items];
  for (const index of path) {
    const submenu = levels[levels.length - 1][index]?.submenu;
    if (submenu === undefined) {
      break;
    }
    levels.push(submenu);
  }

  function panel(level: number): HTMLElement | null {
    return layerRef.current?.querySelector<HTMLElement>(`[data-level="${level}"]`) ?? null;
  }

  // Root at the pointer; each submenu beside its parent item, flipped to the
  // other side or pulled up when it would leave the window (or, opened over
  // the app, the app area left of a docked settings sheet). Once a level has
  // flipped left, deeper levels keep going left so they don't cover the root.
  useLayoutEffect(() => {
    let towardLeft = false;
    levels.forEach((_, level) => {
      const element = panel(level);
      if (element === null) {
        return;
      }
      // Its laid-out size: a panel still growing in (overlayMotion.ts) measures small.
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      let left = x;
      let top = y;
      if (level > 0) {
        const parentPanel = panel(level - 1);
        const parentItem = parentPanel?.querySelector<HTMLElement>(`[data-index="${path[level - 1]}"]`);
        if (parentPanel && parentItem) {
          const item = parentItem.getBoundingClientRect();
          const onLeft = parentPanel.getBoundingClientRect().left - size.width - 2;
          const onRight = item.right + 2;
          const fitsLeft = onLeft >= EDGE;
          const fitsRight = onRight + size.width <= overlayRight(x) - EDGE;
          towardLeft = towardLeft ? fitsLeft || !fitsRight : !fitsRight && fitsLeft;
          left = towardLeft ? onLeft : onRight;
          top = item.top - 5;
        }
      }
      element.style.left = `${Math.max(EDGE, Math.min(left, overlayRight(x) - size.width - EDGE))}px`;
      element.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - size.height - EDGE))}px`;
    });
  }, [x, y, path.join(",")]);

  useEffect(() => {
    if (!usingKeys || active === null) {
      return;
    }
    panel(active.level)?.querySelector<HTMLElement>(`[data-index="${active.index}"]`)?.focus();
  }, [usingKeys, active?.level, active?.index]);

  function openSubmenu(level: number, index: number): void {
    setPath([...path.slice(0, level), index]);
  }

  function choose(item: ContextMenuItem, level: number, index: number): void {
    if (item.disabled) {
      return;
    }
    if (item.submenu !== undefined) {
      openSubmenu(level, index);
      // A submenu with nothing to pick keeps the highlight on its parent.
      const first = nextEnabled(item.submenu, -1, 1);
      setActive(first >= 0 ? { level: level + 1, index: first } : { level, index });
      return;
    }
    onClose();
    item.onSelect?.();
  }

  function onPointerDown(event: PointerEvent): void {
    const layer = layerRef.current;
    const target = event.target as Node;
    if (layer && !layer.contains(target) && !anchor?.contains(target)) {
      onClose();
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    const level = active?.level ?? levels.length - 1;
    const list = levels[level] ?? [];
    switch (event.key) {
      case "Escape":
        // One level at a time, then the whole menu.
        if (path.length > 0) {
          setActive({ level: path.length - 1, index: path[path.length - 1] });
          setPath(path.slice(0, -1));
        } else {
          onClose();
        }
        break;
      case "ArrowDown":
      case "ArrowUp": {
        const from = active?.level === level ? active.index : event.key === "ArrowDown" ? -1 : list.length;
        const next = nextEnabled(list, from, event.key === "ArrowDown" ? 1 : -1);
        if (next >= 0) {
          setActive({ level, index: next });
          setPath(path.slice(0, level));
        }
        break;
      }
      case "ArrowRight":
        if (active !== null && list[active.index]?.submenu !== undefined && !list[active.index].disabled) {
          choose(list[active.index], level, active.index);
        }
        break;
      case "ArrowLeft":
        if (level > 0) {
          setActive({ level: level - 1, index: path[level - 1] });
          setPath(path.slice(0, level - 1));
        }
        break;
      case "Enter":
        if (active !== null && list[active.index] !== undefined) {
          choose(list[active.index], level, active.index);
        }
        break;
      default:
        return;
    }
    // The menu owns these keys while it is open: the focused row or field behind it must not act on them too.
    event.preventDefault();
    event.stopPropagation();
    setUsingKeys(true);
  }

  // Bound once; the handlers read the latest state through this ref.
  const handlersRef = useRef({ onPointerDown, onKeyDown, onClose });
  handlersRef.current = { onPointerDown, onKeyDown, onClose };

  useEffect(() => {
    const pointerDown = (event: PointerEvent) => handlersRef.current.onPointerDown(event);
    const keyDown = (event: KeyboardEvent) => handlersRef.current.onKeyDown(event);
    const close = () => handlersRef.current.onClose();
    document.addEventListener("pointerdown", pointerDown, true);
    // Capture phase, so the menu sees its keys before anything under it.
    window.addEventListener("keydown", keyDown, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", pointerDown, true);
      window.removeEventListener("keydown", keyDown, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, []);

  return (
    <div ref={layerRef} className="context-layer" onContextMenu={(event) => event.preventDefault()}>
      {levels.map((list, level) => {
        const hasChecks = list.some((item) => item.checked !== undefined);
        return (
          <div
            key={level}
            className="context-menu"
            role="menu"
            data-level={level}
            style={level === 0 ? { left: x, top: y } : undefined}
          >
            {list.map((item, index) => {
              const open = path[level] === index && level < levels.length - 1;
              const highlighted = active?.level === level && active.index === index;
              return (
                <div className="context-entry" key={`${index}-${item.label}`}>
                  {item.separatorBefore ? <div className="context-sep" /> : null}
                  <button
                    type="button"
                    role="menuitem"
                    data-index={index}
                    className={`context-item${item.danger ? " danger" : ""}${highlighted ? " active" : ""}${open ? " open" : ""}`}
                    disabled={item.disabled}
                    aria-haspopup={item.submenu !== undefined ? "menu" : undefined}
                    aria-expanded={item.submenu !== undefined ? open : undefined}
                    onMouseEnter={() => {
                      setUsingKeys(false);
                      setActive({ level, index });
                      if (item.submenu !== undefined && !item.disabled) {
                        openSubmenu(level, index);
                      } else {
                        setPath(path.slice(0, level));
                      }
                    }}
                    onClick={() => choose(item, level, index)}
                  >
                    {hasChecks ? (
                      <span className="context-check" aria-hidden="true">
                        {item.checked ? <CheckIcon size={9} /> : null}
                      </span>
                    ) : null}
                    {item.swatch !== undefined ? (
                      <span
                        className={item.swatch === "transparent" ? "context-swatch empty" : "context-swatch"}
                        style={{ background: item.swatch }}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="context-label">{item.label}</span>
                    {item.submenu !== undefined ? (
                      <span className="context-arrow" aria-hidden="true">
                        ›
                      </span>
                    ) : null}
                  </button>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
