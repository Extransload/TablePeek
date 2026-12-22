// Fingers on the grid (a phone): a tap opens, a held press asks for a menu,
// pulling down at the top reads the rows again, and two fingers size the
// table. Scrolling stays the browser's own.

export interface TouchHandlers {
  tap(x: number, y: number): void;
  // True when it picks something up: the finger moves that from then on.
  hold(x: number, y: number, pointerId: number): boolean;
  // Whether the rows can be pulled down to read them again.
  canPull(): boolean;
  // How far they are pulled, and once let go whether far enough.
  pull(distance: number): void;
  pullEnd(refresh: boolean): void;
  // Two fingers down, about this point.
  pinchStart(x: number, y: number): void;
  // How many times as far apart they are now, and the point between them.
  pinch(ratio: number, x: number, y: number): void;
  pinchEnd(): void;
}

function between(touches: TouchList): { x: number; y: number; apart: number } {
  const [a, b] = [touches[0], touches[1]];
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    apart: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
  };
}

const HOLD_MS = 450;
const SLOP = 8;
// Pulled past this, letting go reads the rows again.
export const PULL_ENOUGH = 48;
const PULL_MAX = 90;
// The rows follow the finger at less than its pace.
const PULL_PACE = 0.6;

export function watchTouch(target: HTMLElement, scroller: HTMLElement, handlers: TouchHandlers): () => void {
  let press: { x: number; y: number; moved: boolean; held: boolean; carrying: boolean } | null = null;
  let timer = 0;
  let pulled: number | null = null;
  // How far apart two fingers came down.
  let pinched: number | null = null;

  const settle = (): void => window.clearTimeout(timer);

  const endPull = (refresh: boolean): void => {
    if (pulled !== null) {
      const enough = pulled >= PULL_ENOUGH;
      pulled = null;
      handlers.pullEnd(refresh && enough);
    }
  };

  const onDown = (event: PointerEvent): void => {
    settle();
    if (!event.isPrimary || event.button !== 0) {
      press = null;
      return;
    }
    const at = { x: event.clientX, y: event.clientY, moved: false, held: false, carrying: false };
    press = at;
    if (event.pointerType !== "mouse") {
      timer = window.setTimeout(() => {
        at.held = true;
        navigator.vibrate?.(15);
        at.carrying = handlers.hold(at.x, at.y, event.pointerId);
      }, HOLD_MS);
    }
  };
  const onMove = (event: PointerEvent): void => {
    if (press !== null && !press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLOP) {
      press.moved = true;
      settle();
    }
  };
  // The browser took the finger to scroll with.
  const onCancel = (): void => {
    settle();
    press = null;
  };
  // The click a tap ends in, not the finger coming up: a click still on its
  // way would land on whatever the tap opened.
  const onClick = (event: MouseEvent): void => {
    const at = press;
    press = null;
    if (at !== null && !at.moved && !at.held) {
      handlers.tap(event.clientX, event.clientY);
    }
  };
  const onMenu = (event: Event): void => {
    if (press !== null) {
      event.preventDefault();
    }
  };
  const onTouchStart = (event: TouchEvent): void => {
    if (event.touches.length !== 2) {
      return;
    }
    if (event.cancelable) {
      event.preventDefault();
    }
    press = null;
    settle();
    endPull(false);
    const { x, y, apart } = between(event.touches);
    pinched = apart;
    handlers.pinchStart(x, y);
  };
  const endPinch = (): void => {
    if (pinched !== null) {
      pinched = null;
      handlers.pinchEnd();
    }
  };
  const onTouchMove = (event: TouchEvent): void => {
    if (pinched !== null && event.touches.length >= 2) {
      if (event.cancelable) {
        event.preventDefault();
      }
      const { x, y, apart } = between(event.touches);
      handlers.pinch(apart / pinched, x, y);
      return;
    }
    const at = press;
    if (at !== null && at.carrying) {
      // Kept from the browser, which would scroll with it.
      if (event.cancelable) {
        event.preventDefault();
      }
      return;
    }
    if (at === null || at.held || event.touches.length !== 1) {
      return;
    }
    const dx = event.touches[0].clientX - at.x;
    const dy = event.touches[0].clientY - at.y;
    if (pulled === null && (scroller.scrollTop > 0 || dy <= Math.abs(dx) || dy < 2 || !handlers.canPull())) {
      return;
    }
    // Kept from the browser, which would scroll (or reload the page) with it.
    if (event.cancelable) {
      event.preventDefault();
    }
    settle();
    pulled = Math.max(0, Math.min(PULL_MAX, dy * PULL_PACE));
    handlers.pull(pulled);
  };
  const onUp = (): void => {
    settle();
    endPinch();
    endPull(true);
  };
  const onTouchCancel = (): void => {
    settle();
    endPinch();
    endPull(false);
  };

  target.addEventListener("pointerdown", onDown);
  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointercancel", onCancel);
  target.addEventListener("pointerup", settle);
  target.addEventListener("click", onClick);
  target.addEventListener("contextmenu", onMenu);
  target.addEventListener("touchstart", onTouchStart, { passive: false });
  target.addEventListener("touchmove", onTouchMove, { passive: false });
  target.addEventListener("touchend", onUp);
  target.addEventListener("touchcancel", onTouchCancel);
  return () => {
    settle();
    target.removeEventListener("pointerdown", onDown);
    target.removeEventListener("pointermove", onMove);
    target.removeEventListener("pointercancel", onCancel);
    target.removeEventListener("pointerup", settle);
    target.removeEventListener("click", onClick);
    target.removeEventListener("contextmenu", onMenu);
    target.removeEventListener("touchstart", onTouchStart);
    target.removeEventListener("touchmove", onTouchMove);
    target.removeEventListener("touchend", onUp);
    target.removeEventListener("touchcancel", onTouchCancel);
  };
}
