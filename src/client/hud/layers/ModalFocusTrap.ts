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

interface ActiveModalEntry {
  token: symbol;
  getContainer: () => HTMLElement | null;
}

const activeModalStack: ActiveModalEntry[] = [];

export function activateModal(
  token: symbol,
  getContainer: () => HTMLElement | null,
): void {
  const existingIdx = activeModalStack.findIndex(
    (entry) => entry.token === token,
  );
  if (existingIdx !== -1) {
    activeModalStack.splice(existingIdx, 1);
  }
  activeModalStack.push({ token, getContainer });
}

export function deactivateModal(token: symbol): void {
  const idx = activeModalStack.findIndex((entry) => entry.token === token);
  if (idx !== -1) {
    activeModalStack.splice(idx, 1);
  }
}

export function isTopmostModal(token: symbol): boolean {
  return (
    activeModalStack.length > 0 &&
    activeModalStack[activeModalStack.length - 1].token === token
  );
}

export function focusTopmostModal(): void {
  if (activeModalStack.length === 0) return;
  const top = activeModalStack[activeModalStack.length - 1];
  focusFirstElement(top.getContainer());
}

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
    if (
      !active ||
      active === first ||
      active === container ||
      !container.contains(active)
    ) {
      event.preventDefault();
      last.focus();
    }
  } else {
    if (
      !active ||
      active === last ||
      active === container ||
      !container.contains(active)
    ) {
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

export function restoreFocus(element: HTMLElement | null): boolean {
  if (!element || !element.isConnected) return false;
  if (typeof element.focus === "function") {
    element.focus();
    return true;
  }
  return false;
}
