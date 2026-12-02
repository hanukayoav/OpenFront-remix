import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "../../src/client/components/ConfirmDialog";
import { Footer } from "../../src/client/components/Footer";
import { GameRightSidebar } from "../../src/client/hud/layers/GameRightSidebar";
import {
  GraphicsSettingsModal,
  ShowGraphicsSettingsModalEvent,
} from "../../src/client/hud/layers/GraphicsSettingsModal";
import { isBlockingInGameModalOpen } from "../../src/client/hud/layers/ModalFocusTrap";
import {
  SettingsModal,
  ShowSettingsModalEvent,
} from "../../src/client/hud/layers/SettingsModal";
import {
  CycleTacticalOverlayEvent,
  InputHandler,
} from "../../src/client/InputHandler";
import { PauseGameIntentEvent } from "../../src/client/Transport";
import { UIState } from "../../src/client/UIState";
import { EventBus } from "../../src/core/EventBus";
import { GameType } from "../../src/core/game/Game";
import { UserSettings } from "../../src/core/game/UserSettings";

function createFakeGame(opts: {
  gameType: GameType;
  isReplay?: boolean;
  isAlive?: boolean;
}) {
  return {
    config: () => ({
      gameConfig: () => ({ gameType: opts.gameType, maxTimerValue: null }),
      doomsdayClockConfig: () => ({ enabled: false }),
      isReplay: () => opts.isReplay ?? false,
      listed: opts.gameType === GameType.Public,
      numSpawnPhaseTurns: () => 0,
    }),
    myPlayer: () => ({
      isAlive: () => opts.isAlive ?? true,
      isLobbyCreator: () => opts.gameType === GameType.Private,
    }),
    inSpawnPhase: () => false,
    ticks: () => 100,
    elapsedGameSeconds: () => 64,
    gameID: () => "test-game",
  } as any;
}

describe("Solo playtest UX & accessibility regressions", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  describe("1. Block game input and trap focus behind Settings dialogs", () => {
    it("blocks O shortcut while Basic Settings is open, restores focus and O on close", async () => {
      const eventBus = new EventBus();
      const userSettings = new UserSettings();
      const canvas = document.createElement("canvas");
      document.body.appendChild(canvas);

      const inputHandler = new InputHandler(
        createFakeGame({ gameType: GameType.Singleplayer }),
        { ghostStructure: null } as UIState,
        canvas,
        eventBus,
      );
      inputHandler.initialize();

      let tacticalCycles = 0;
      eventBus.on(CycleTacticalOverlayEvent, () => {
        tacticalCycles++;
      });

      const trigger = document.createElement("button");
      trigger.textContent = "Settings";
      document.body.appendChild(trigger);
      trigger.focus();
      expect(document.activeElement).toBe(trigger);

      const modal = new SettingsModal();
      modal.eventBus = eventBus;
      modal.userSettings = userSettings;
      document.body.appendChild(modal);
      modal.init();

      // Open Basic Settings
      eventBus.emit(new ShowSettingsModalEvent(true, true, false));
      await modal.updateComplete;

      expect(isBlockingInGameModalOpen()).toBe(true);
      const dialog = modal.querySelector('[role="dialog"]') as HTMLElement;
      expect(dialog).not.toBeNull();
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Press O behind Basic Settings -> must NOT cycle tactical overlay
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "o",
          code: "KeyO",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(tacticalCycles).toBe(0);

      // Tab from last focusable element wraps back to first inside dialog
      const focusables = dialog.querySelectorAll<HTMLElement>(
        "button:not([disabled]), input:not([disabled])",
      );
      expect(focusables.length).toBeGreaterThan(1);
      focusables[focusables.length - 1].focus();
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          code: "Tab",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(document.activeElement).toBe(focusables[0]);

      // Escape closes dialog and restores focus to trigger
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await modal.updateComplete;

      expect(isBlockingInGameModalOpen()).toBe(false);
      expect(document.activeElement).toBe(trigger);

      // O works again during normal gameplay
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "o",
          code: "KeyO",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(tacticalCycles).toBe(1);

      inputHandler.destroy();
    });

    it("covers full viewport in Graphics Settings to block background clicks and restores focus", async () => {
      const eventBus = new EventBus();
      const userSettings = new UserSettings();

      const trigger = document.createElement("button");
      trigger.textContent = "Settings";
      document.body.appendChild(trigger);
      trigger.focus();

      const graphicsModal = new GraphicsSettingsModal();
      graphicsModal.eventBus = eventBus;
      graphicsModal.userSettings = userSettings;
      document.body.appendChild(graphicsModal);
      graphicsModal.init();

      eventBus.emit(
        new ShowGraphicsSettingsModalEvent(true, true, false, trigger),
      );
      await graphicsModal.updateComplete;

      const overlay = graphicsModal.querySelector(
        ".modal-overlay",
      ) as HTMLElement;
      expect(overlay).not.toBeNull();
      expect(overlay.className).toContain("w-full");
      expect(overlay.className).not.toContain("w-fit");
      expect(isBlockingInGameModalOpen()).toBe(true);

      const dialog = graphicsModal.querySelector(
        '[role="dialog"]',
      ) as HTMLElement;
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Clicking overlay closes modal and restores focus
      overlay.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
      await graphicsModal.updateComplete;

      expect(isBlockingInGameModalOpen()).toBe(false);
      expect(document.activeElement).toBe(trigger);
    });
  });

  describe("2. In-match toolbar keyboard accessibility", () => {
    it("renders native buttons with accessible names and visible focus rings", async () => {
      const eventBus = new EventBus();
      const sidebar = new GameRightSidebar();
      sidebar.game = createFakeGame({ gameType: GameType.Singleplayer });
      sidebar.eventBus = eventBus;
      document.body.appendChild(sidebar);
      sidebar.init();
      await sidebar.updateComplete;

      const buttons = Array.from(sidebar.querySelectorAll("button"));
      const labels = buttons.map((b) => b.getAttribute("aria-label"));
      expect(labels).toContain("Replay controls");
      expect(labels).toContain("Pause game");
      expect(labels).toContain("Settings");
      expect(labels).toContain("Exit game");

      for (const btn of buttons) {
        expect(btn.type).toBe("button");
        expect(btn.className).toContain("focus-visible:ring-2");
      }

      // Clicking Pause toggles accessible label to Resume game
      const pauseBtn = buttons.find(
        (b) => b.getAttribute("aria-label") === "Pause game",
      )!;
      pauseBtn.click();
      await sidebar.updateComplete;
      expect(pauseBtn.getAttribute("aria-label")).toBe("Resume game");
      expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    });

    it("does not swallow Space keydown when focus is on a toolbar button", () => {
      const eventBus = new EventBus();
      const canvas = document.createElement("canvas");
      document.body.appendChild(canvas);

      const inputHandler = new InputHandler(
        createFakeGame({ gameType: GameType.Singleplayer }),
        { ghostStructure: null } as UIState,
        canvas,
        eventBus,
      );
      inputHandler.initialize();

      const btn = document.createElement("button");
      btn.setAttribute("aria-label", "Pause game");
      document.body.appendChild(btn);
      btn.focus();

      const spaceEvent = new KeyboardEvent("keydown", {
        key: " ",
        code: "Space",
        bubbles: true,
        cancelable: true,
      });
      btn.dispatchEvent(spaceEvent);
      expect(spaceEvent.defaultPrevented).toBe(false);

      inputHandler.destroy();
    });
  });

  describe("3. Homepage source links and upstream signup banner", () => {
    it("links to the FrontierX fork with a separate upstream OpenFront credit", async () => {
      const footer = new Footer();
      document.body.appendChild(footer);
      await footer.updateComplete;

      const forkLink = footer.querySelector(
        'a[href="https://github.com/hanukayoav/OpenFront-remix"]',
      );
      expect(forkLink).not.toBeNull();
      expect(forkLink?.textContent).toContain("FrontierX Source");

      const upstreamLink = footer.querySelector(
        'a[href="https://github.com/openfrontio/OpenFrontIO"]',
      );
      expect(upstreamLink).not.toBeNull();
      expect(upstreamLink?.textContent).toContain("OpenFront");
    });

    it("does not mount the upstream marketing-consent-toast on the FrontierX homepage", () => {
      const indexHtml = fs.readFileSync(
        path.join(process.cwd(), "index.html"),
        "utf-8",
      );
      expect(indexHtml).not.toContain("<marketing-consent-toast>");
    });
  });

  describe("4. Pause Solo while exit confirmation is open", () => {
    it("pauses running Solo on exit confirm and resumes on Escape", async () => {
      const eventBus = new EventBus();
      const pauseEvents: boolean[] = [];
      eventBus.on(PauseGameIntentEvent, (e) => {
        pauseEvents.push(e.paused);
      });

      const sidebar = new GameRightSidebar();
      sidebar.game = createFakeGame({ gameType: GameType.Singleplayer });
      sidebar.eventBus = eventBus;
      document.body.appendChild(sidebar);
      sidebar.init();
      await sidebar.updateComplete;

      const exitBtn = sidebar.querySelector(
        'button[aria-label="Exit game"]',
      ) as HTMLButtonElement;
      exitBtn.click();

      // Solo is immediately paused while confirm-dialog is open
      expect(pauseEvents).toEqual([true]);
      const dialog = document.querySelector("confirm-dialog") as ConfirmDialog;
      expect(dialog).not.toBeNull();
      await dialog.updateComplete;

      // Press Escape to cancel -> resumes Solo
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await vi.waitFor(() => {
        expect(pauseEvents).toEqual([true, false]);
      });
      expect(document.querySelector("confirm-dialog")).toBeNull();
    });

    it("leaves already-paused Solo paused after cancelling exit confirm", async () => {
      const eventBus = new EventBus();
      const pauseEvents: boolean[] = [];
      eventBus.on(PauseGameIntentEvent, (e) => {
        pauseEvents.push(e.paused);
      });

      const sidebar = new GameRightSidebar();
      sidebar.game = createFakeGame({ gameType: GameType.Singleplayer });
      sidebar.eventBus = eventBus;
      document.body.appendChild(sidebar);
      sidebar.init();
      await sidebar.updateComplete;

      // Pause Solo first
      const pauseBtn = sidebar.querySelector(
        'button[aria-label="Pause game"]',
      ) as HTMLButtonElement;
      pauseBtn.click();
      expect(pauseEvents).toEqual([true]);

      // Open Exit confirm and cancel via Escape
      const exitBtn = sidebar.querySelector(
        'button[aria-label="Exit game"]',
      ) as HTMLButtonElement;
      exitBtn.click();
      const dialog = document.querySelector("confirm-dialog") as ConfirmDialog;
      expect(dialog).not.toBeNull();
      await dialog.updateComplete;

      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await vi.waitFor(() => {
        expect(document.querySelector("confirm-dialog")).toBeNull();
      });

      // No resume event was emitted; match stays paused
      expect(pauseEvents).toEqual([true]);
    });

    it("does not pause multiplayer matches when exit confirmation is opened", async () => {
      const eventBus = new EventBus();
      const pauseEvents: boolean[] = [];
      eventBus.on(PauseGameIntentEvent, (e) => {
        pauseEvents.push(e.paused);
      });

      const sidebar = new GameRightSidebar();
      sidebar.game = createFakeGame({ gameType: GameType.Public });
      sidebar.eventBus = eventBus;
      document.body.appendChild(sidebar);
      sidebar.init();
      await sidebar.updateComplete;

      const exitBtn = sidebar.querySelector(
        'button[aria-label="Exit game"]',
      ) as HTMLButtonElement;
      exitBtn.click();
      const dialog = document.querySelector("confirm-dialog") as ConfirmDialog;
      expect(dialog).not.toBeNull();
      await dialog.updateComplete;

      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await vi.waitFor(() => {
        expect(document.querySelector("confirm-dialog")).toBeNull();
      });

      expect(pauseEvents).toEqual([]);
    });
  });
});
