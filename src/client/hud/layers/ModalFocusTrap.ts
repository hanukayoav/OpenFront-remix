const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

const BLOCKING_MODAL_SELECTORS = [
  'settings-modal [data-blocking-modal="true"]',
  'graphics-settings-modal [data-blocking-modal="true"]',
  'confirm-dialog, [data-confirm-dialog-overlay="true"]',
].join(", ");

/**
 * Returns true when an in-game blocking modal (Basic Settings, Graphics
 * Settings, or ConfirmDialog) is currently open so gameplay input handlers
 * ignore shortcuts and camera controls behind it.
 */
export function isBlockingInGameModalOpen(): boolean {
  if (typeof document === "undefined") return false;
  return document.querySelector(BLOCKING_MODAL_SELECTORS) !== null;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => {
    if (el.hasAttribute("disabled")) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    if (el.closest(".hidden, [hidden]")) return false;
    return true;
  });
}

export function focusFirstElement(container: HTMLElement | null): void {
  if (!container) return;
  const focusables = getFocusableElements(container);
  if (focusables.length > 0) {
    focusables[0].focus();
    return;
  }
  container.focus();
}

export function trapFocusKeyDown(
  event: KeyboardEvent,
  container: HTMLElement | null,
): void {
  if (!container || event.key !== "Tab") return;

  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement as HTMLElement | null;

  if (event.shiftKey) {
    if (!active || active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else {
    if (!active || active === last || !container.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }
}

export function keepFocusInside(
  event: FocusEvent,
  container: HTMLElement | null,
): void {
  if (!container) return;
  const target = event.target as Node | null;
  if (target && container.contains(target)) return;
  focusFirstElement(container);
}

export function restoreFocus(element: HTMLElement | null): void {
  if (!element || !element.isConnected) return;
  if (typeof element.focus === "function") {
    element.focus();
  }
}
