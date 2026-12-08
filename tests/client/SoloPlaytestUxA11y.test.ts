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
  AlternateViewEvent,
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

  describe("3. Homepage footer and promotions", () => {
    it("routes all feedback categories to public FrontierX issue templates", async () => {
      const footer = new Footer();
      document.body.appendChild(footer);
      await footer.updateComplete;
      const feedback = footer.querySelector<
        HTMLElement & { updateComplete: Promise<boolean> }
      >("player-feedback")!;
      await feedback.updateComplete;

      expect(
        feedback.querySelector('button[aria-haspopup="dialog"]'),
      ).not.toBeNull();
      const links = Array.from(
        feedback.querySelectorAll<HTMLAnchorElement>("dialog li a"),
      );
      expect(links).toHaveLength(3);
      const templates = [
        "bug_report.md",
        "feature_request.md",
        "feature_improvement.md",
      ];
      expect(
        links.map((link) => new URL(link.href).searchParams.get("template")),
      ).toEqual(templates);
      for (const [index, link] of links.entries()) {
        const url = new URL(link.href);
        expect(`${url.origin}${url.pathname}`).toBe(
          "https://github.com/hanukayoav/OpenFront-remix/issues/new",
        );
        expect([...url.searchParams.keys()]).toEqual(["template"]);
        expect(link.target).toBe("_blank");
        expect(link.relList.contains("noreferrer")).toBe(true);
        expect(
          fs.existsSync(
            path.join(".github", "ISSUE_TEMPLATE", templates[index]),
          ),
        ).toBe(true);
      }
      expect(feedback.querySelector("dialog > a")?.getAttribute("href")).toBe(
        "https://github.com/hanukayoav/OpenFront-remix/issues",
      );
    });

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
      expect(upstreamLink?.textContent).toContain(
        "Based on OpenFront (Upstream)",
      );
    });

    it("keeps a single language selector and serves branded legal documents from the footer", async () => {
      const footer = new Footer();
      document.body.appendChild(footer);
      await footer.updateComplete;

      expect(footer.querySelectorAll("lang-selector")).toHaveLength(1);
      expect(footer.textContent).toContain("© FrontierX and Contributors");
      for (const [key, filename, title] of [
        ["terms_of_service", "terms-of-service.html", "Terms of Service"],
        ["privacy_policy", "privacy-policy.html", "Privacy Policy"],
      ]) {
        const link = footer.querySelector<HTMLAnchorElement>(
          `a[data-i18n="main.${key}"]`,
        )!;
        expect(link.origin).toBe(window.location.origin);
        expect(link.pathname).toBe(`/${filename}`);
        const page = new DOMParser().parseFromString(
          fs.readFileSync(
            path.join(process.cwd(), "resources", filename),
            "utf8",
          ),
          "text/html",
        );
        expect(page.title).toBe(`${title} | FrontierX`);
        expect(page.querySelector("main h1")?.textContent).toBe(title);
        expect(page.querySelector("footer")?.textContent).toContain(
          "© OpenFront and Contributors",
        );
        expect(
          page.querySelector(
            'a[href="https://github.com/hanukayoav/OpenFront-remix/issues"]',
          ),
        ).not.toBeNull();
      }
    });

    it("omits upstream Steam and community promotions from the footer and mobile home", async () => {
      const footer = new Footer();
      document.body.appendChild(footer);
      await footer.updateComplete;
      const externalLinks = [...footer.querySelectorAll<HTMLAnchorElement>("a")]
        .filter(
          (link) =>
            link.origin !== window.location.origin &&
            !link.closest("player-feedback"),
        )
        .map((link) => link.href);
      expect(externalLinks).toEqual([
        "https://github.com/hanukayoav/OpenFront-remix",
        "https://github.com/openfrontio/OpenFrontIO",
      ]);
      expect(
        footer.querySelector("steam-wishlist, steam-wishlist-button, iframe"),
      ).toBeNull();
      const playPage = fs.readFileSync(
        path.join(process.cwd(), "src/client/components/PlayPage.ts"),
        "utf8",
      );
      expect(playPage).not.toContain("steam-wishlist");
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

  describe("5. Nested graphics preset confirmation dialog", () => {
    afterEach(() => {
      localStorage.clear();
    });

    async function openGraphicsSettingsWithSavedPresets(
      opts: {
        wasAlreadyPaused?: boolean;
        extraPresetName?: string;
      } = {},
    ) {
      const eventBus = new EventBus();
      const userSettings = new UserSettings();
      const pauseEvents: boolean[] = [];
      eventBus.on(PauseGameIntentEvent, (e) => {
        pauseEvents.push(e.paused);
      });

      // Give current graphics overrides a distinct custom value so saving
      // creates a uniquely identifiable custom preset.
      userSettings.setGraphicsOverrides({
        mapOverlay: { territoryAlpha: 0.77 },
      });
      if (opts.extraPresetName) {
        userSettings.setGraphicsPresets({
          [opts.extraPresetName]: {
            mapOverlay: { territoryAlpha: 0.55 },
          },
        });
      }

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
        new ShowGraphicsSettingsModalEvent(
          true,
          true,
          opts.wasAlreadyPaused ?? false,
          trigger,
        ),
      );
      await graphicsModal.updateComplete;

      // Expand Advanced -> save a custom preset via the UI controls
      const buttons = Array.from(graphicsModal.querySelectorAll("button"));
      const advancedBtn = buttons.find(
        (b) =>
          b.textContent?.includes("graphics_setting.advanced_label") ||
          b.textContent?.includes("Advanced"),
      )!;
      expect(advancedBtn).toBeDefined();
      advancedBtn.click();
      await graphicsModal.updateComplete;

      const nameInput = graphicsModal.querySelector(
        'input[type="text"]',
      ) as HTMLInputElement;
      expect(nameInput).not.toBeNull();
      nameInput.value = "Solo Custom";
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
      await graphicsModal.updateComplete;

      const saveBtn = Array.from(graphicsModal.querySelectorAll("button")).find(
        (b) =>
          b.textContent?.includes("Save") ||
          b.textContent?.includes("graphics_setting.save_preset_label"),
      )!;
      expect(saveBtn).toBeDefined();
      saveBtn.click();
      await graphicsModal.updateComplete;

      const selector = graphicsModal.querySelector(
        "graphics-preset-selector",
      ) as HTMLElement & { updateComplete: Promise<boolean> };
      expect(selector).not.toBeNull();
      await selector.updateComplete;

      // Select the newly saved custom preset
      const select = selector.querySelector("select") as HTMLSelectElement;
      expect(select).not.toBeNull();
      select.value = "user:Solo Custom";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await selector.updateComplete;

      const deleteBtn = selector.querySelector("button") as HTMLButtonElement;
      expect(deleteBtn).not.toBeNull();
      expect(deleteBtn.textContent?.trim()).toBe("✕");

      return {
        eventBus,
        userSettings,
        pauseEvents,
        trigger,
        graphicsModal,
        selector,
        select,
        deleteBtn,
      };
    }

    it("gives confirmation sole control of focus/Tab/Escape, cancels without closing Graphics Settings, and closes Graphics Settings on second Escape", async () => {
      const { userSettings, pauseEvents, trigger, graphicsModal, deleteBtn } =
        await openGraphicsSettingsWithSavedPresets({
          wasAlreadyPaused: false,
        });

      // Running Solo was paused when Graphics Settings opened
      expect(pauseEvents).toEqual([true]);

      // Click delete control to open portalled confirmation
      deleteBtn.focus();
      deleteBtn.click();

      const confirmHost = document.querySelector(
        "confirm-dialog",
      ) as ConfirmDialog;
      expect(confirmHost).not.toBeNull();
      await confirmHost.updateComplete;

      const graphicsDialog = graphicsModal.querySelector(
        '[role="dialog"]',
      ) as HTMLElement;
      const confirmDialog = document.querySelector(
        '[data-confirm-dialog-overlay="true"] [role="dialog"]',
      ) as HTMLElement;
      expect(confirmDialog).not.toBeNull();
      expect(graphicsDialog.contains(confirmDialog)).toBe(false);

      // Confirmation has sole control of initial focus
      const confirmButtons = Array.from(
        confirmDialog.querySelectorAll<HTMLButtonElement>("button"),
      );
      expect(confirmButtons).toHaveLength(2);
      const [cancelBtn, confirmBtn] = confirmButtons;
      expect(document.activeElement).toBe(cancelBtn);

      // Attempting to focus inside Graphics Settings is pulled back into confirmation
      const closeGraphicsBtn = graphicsDialog.querySelector(
        "button[aria-label]",
      ) as HTMLElement;
      closeGraphicsBtn.focus();
      expect(confirmDialog.contains(document.activeElement)).toBe(true);

      // Shift+Tab from first button wraps to last inside confirmation
      cancelBtn.focus();
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          code: "Tab",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(document.activeElement).toBe(confirmBtn);

      // Tab from last button wraps to first inside confirmation
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          code: "Tab",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(document.activeElement).toBe(cancelBtn);

      // First Escape cancels ONLY confirmation, preserves preset & Solo pause, returns focus to deleteBtn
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
      await graphicsModal.updateComplete;

      expect(
        graphicsModal.querySelector('[data-blocking-modal="true"]'),
      ).not.toBeNull();
      expect(userSettings.graphicsPresets()).toHaveProperty("Solo Custom");
      expect(pauseEvents).toEqual([true]);
      expect(document.activeElement).toBe(deleteBtn);

      // Second Escape closes Graphics Settings and resumes Solo
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await graphicsModal.updateComplete;

      expect(isBlockingInGameModalOpen()).toBe(false);
      expect(pauseEvents).toEqual([true, false]);
      expect(document.activeElement).toBe(trigger);
    });

    it("deletes only the selected custom preset on confirm, returns focus to an available control, and preserves already-paused Solo on second Escape", async () => {
      const {
        userSettings,
        pauseEvents,
        trigger,
        graphicsModal,
        selector,
        select,
        deleteBtn,
      } = await openGraphicsSettingsWithSavedPresets({
        wasAlreadyPaused: true,
        extraPresetName: "Keep Me",
      });

      // Solo was already paused before opening Graphics Settings
      expect(pauseEvents).toEqual([]);

      deleteBtn.focus();
      deleteBtn.click();

      const confirmHost = document.querySelector(
        "confirm-dialog",
      ) as ConfirmDialog;
      expect(confirmHost).not.toBeNull();
      await confirmHost.updateComplete;

      const confirmDialog = document.querySelector(
        '[data-confirm-dialog-overlay="true"] [role="dialog"]',
      ) as HTMLElement;
      const confirmButtons = Array.from(
        confirmDialog.querySelectorAll<HTMLButtonElement>("button"),
      );
      const confirmBtn = confirmButtons[1];

      // Confirm deletion
      confirmBtn.click();
      await vi.waitFor(() => {
        expect(document.querySelector("confirm-dialog")).toBeNull();
      });
      await selector.updateComplete;
      await graphicsModal.updateComplete;

      // Only the selected preset is deleted; other custom preset remains
      expect(userSettings.graphicsPresets()).not.toHaveProperty("Solo Custom");
      expect(userSettings.graphicsPresets()).toHaveProperty("Keep Me");

      // Graphics Settings remains open and focus lands on an available control inside it
      const graphicsDialog = graphicsModal.querySelector(
        '[role="dialog"]',
      ) as HTMLElement;
      expect(graphicsDialog).not.toBeNull();
      expect(document.activeElement).toBe(select);
      expect(graphicsDialog.contains(document.activeElement)).toBe(true);
      expect((document.activeElement as HTMLElement).isConnected).toBe(true);

      // Second Escape closes Graphics Settings without unpausing an already-paused Solo match
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await graphicsModal.updateComplete;

      expect(isBlockingInGameModalOpen()).toBe(false);
      expect(pauseEvents).toEqual([]);
      expect(document.activeElement).toBe(trigger);
    });
  });

  describe("6. Alternate map view hold-to-view interrupted by Settings", () => {
    afterEach(() => {
      localStorage.clear();
    });

    it("handles ordinary Space press/release, releases hold-to-view when Space is released behind Settings, keeps shortcuts blocked, and works on fresh press after closing Settings", async () => {
      const eventBus = new EventBus();
      const userSettings = new UserSettings();
      const uiState = { ghostStructure: null } as UIState;
      const canvas = document.createElement("canvas");
      document.body.appendChild(canvas);

      const game = createFakeGame({ gameType: GameType.Singleplayer });
      const inputHandler = new InputHandler(game, uiState, canvas, eventBus);
      inputHandler.initialize();

      const sidebar = new GameRightSidebar();
      sidebar.game = game;
      sidebar.eventBus = eventBus;
      document.body.appendChild(sidebar);
      sidebar.init();
      await sidebar.updateComplete;

      const settingsModal = new SettingsModal();
      settingsModal.eventBus = eventBus;
      settingsModal.userSettings = userSettings;
      document.body.appendChild(settingsModal);
      settingsModal.init();

      const altViewEvents: boolean[] = [];
      eventBus.on(AlternateViewEvent, (e) => {
        altViewEvents.push(e.alternateView);
      });

      let tacticalCycles = 0;
      eventBus.on(CycleTacticalOverlayEvent, () => {
        tacticalCycles++;
      });

      // 1. Ordinary press and release of default toggleView (Space)
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: " ",
          code: "Space",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(altViewEvents).toEqual([true]);

      window.dispatchEvent(
        new KeyboardEvent("keyup", {
          key: " ",
          code: "Space",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(altViewEvents).toEqual([true, false]);

      // 2. Hold Space, click Settings, release Space while Settings is open
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: " ",
          code: "Space",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(altViewEvents).toEqual([true, false, true]);

      const settingsBtn = sidebar.querySelector(
        'button[aria-label="Settings"]',
      ) as HTMLButtonElement;
      expect(settingsBtn).not.toBeNull();
      settingsBtn.focus();
      settingsBtn.click();
      await settingsModal.updateComplete;
      expect(isBlockingInGameModalOpen()).toBe(true);

      // Release Space while Settings is open
      window.dispatchEvent(
        new KeyboardEvent("keyup", {
          key: " ",
          code: "Space",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(altViewEvents).toEqual([true, false, true, false]);

      // Gameplay shortcuts remain blocked behind Settings (both keydown and keyup)
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "o",
          code: "KeyO",
          bubbles: true,
          cancelable: true,
        }),
      );
      window.dispatchEvent(
        new KeyboardEvent("keyup", {
          key: "1",
          code: "Digit1",
          bubbles: true,
          cancelable: true,
        }),
      );
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: " ",
          code: "Space",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(tacticalCycles).toBe(0);
      expect(uiState.ghostStructure).toBeNull();
      expect(altViewEvents).toEqual([true, false, true, false]);

      // 3. Close Settings via Escape -> alternate view is not stuck
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await settingsModal.updateComplete;
      expect(isBlockingInGameModalOpen()).toBe(false);
      expect(altViewEvents).toEqual([true, false, true, false]);

      // 4. Fresh Space press and release after closing Settings works normally
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: " ",
          code: "Space",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(altViewEvents).toEqual([true, false, true, false, true]);

      window.dispatchEvent(
        new KeyboardEvent("keyup", {
          key: " ",
          code: "Space",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(altViewEvents).toEqual([true, false, true, false, true, false]);

      inputHandler.destroy();
    });

    it("does not emit spurious AlternateViewEvent(false) behind Settings when Space was not held", async () => {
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

      const settingsModal = new SettingsModal();
      settingsModal.eventBus = eventBus;
      settingsModal.userSettings = userSettings;
      document.body.appendChild(settingsModal);
      settingsModal.init();

      const altViewEvents: boolean[] = [];
      eventBus.on(AlternateViewEvent, (e) => {
        altViewEvents.push(e.alternateView);
      });

      eventBus.emit(new ShowSettingsModalEvent(true, true, false));
      await settingsModal.updateComplete;

      // Toggle terrain directly inside Settings while Space was never held
      const terrainBtn = Array.from(
        settingsModal.querySelectorAll("button"),
      ).find(
        (b) =>
          b.textContent?.includes("user_setting.toggle_terrain") ||
          b.textContent?.includes("Toggle Terrain"),
      )!;
      expect(terrainBtn).toBeDefined();
      terrainBtn.click();
      await settingsModal.updateComplete;
      expect(altViewEvents).toEqual([true]);

      // Key events behind Settings must not overwrite the Settings toggle
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: " ",
          code: "Space",
          bubbles: true,
          cancelable: true,
        }),
      );
      window.dispatchEvent(
        new KeyboardEvent("keyup", {
          key: " ",
          code: "Space",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(altViewEvents).toEqual([true]);

      inputHandler.destroy();
    });
  });
});
