import { render } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SoloTutorial,
  tutorialControls,
} from "../../src/client/hud/SoloTutorial";
import type { PlayerView } from "../../src/client/view/PlayerView";
import { UnitType } from "../../src/core/game/Game";

describe("Solo first match tutorial", () => {
  let hud: HTMLElement;
  let tutorial: SoloTutorial;
  let tiles: number;
  let attacks: Array<{ id: string; troops: number }>;
  let structures: Array<{ id: () => number }>;
  const player = {
    isAlive: () => true,
    numTilesOwned: () => tiles,
    outgoingAttacks: () => attacks,
    units: (type: UnitType) =>
      type === UnitType.TransportShip ? [] : structures,
  } as unknown as PlayerView;

  beforeEach(() => {
    localStorage.clear();
    hud = document.createElement("aside");
    document.body.append(hud);
    tiles = 10;
    attacks = [];
    structures = [];
  });

  afterEach(() => {
    tutorial?.dispose();
    hud.remove();
  });

  function click(container: HTMLElement, text: string) {
    const button = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === text,
    );
    expect(button).toBeDefined();
    button!.click();
  }

  it.each([true, false])(
    "requires real actions in all four steps (Nations %s)",
    (nations) => {
      tutorial = new SoloTutorial(hud, nations);
      tutorial.update(player, 0.3, 0);
      expect(hud.textContent).toContain("Tutorial 1/4");
      tiles++;
      tutorial.update(player, 0.3, 0);
      expect(hud.textContent).toContain("Tutorial 2/4");

      attacks = [{ id: "before-ratio", troops: 120 }];
      tutorial.update(player, 0.3, 0);
      tutorial.update(player, 0.4, 0);
      expect(hud.textContent).toContain("Tutorial 2/4");
      attacks.push({ id: "after-ratio", troops: 160 });
      tutorial.update(player, 0.4, 0);
      expect(hud.textContent).toContain("Tutorial 3/4");

      structures.push({ id: () => 7 });
      tutorial.update(player, 0.4, 0);
      expect(hud.textContent).toContain(
        nations ? "Use a Nations ability" : "Push the border",
      );
      if (nations) {
        tiles++;
        tutorial.update(player, 0.4, 0);
        expect(hud.textContent).toContain("Tutorial 4/4");
      } else {
        attacks.push({ id: "border", troops: 80 });
      }
      tutorial.update(player, 0.4, Number(nations));
      expect(hud.textContent).toContain("Tutorial complete");
      click(hud, "Replay Tutorial");
      expect(hud.textContent).toContain("Tutorial 1/4");
    },
  );

  it("remembers Skip, replays on request, and removes the match listener and DOM on exit", () => {
    tutorial = new SoloTutorial(hud, true);
    tutorial.update(player, 0.3, 0);
    click(hud, "Skip Tutorial");
    expect(hud.textContent).toBe("");
    const exitedTutorial = tutorial;
    const removesListener = vi.spyOn(window, "removeEventListener");
    tutorial.dispose();
    expect(removesListener).toHaveBeenCalledWith(
      "frontierx-replay-solo-tutorial",
      expect.any(Function),
    );
    removesListener.mockRestore();
    expect(hud.children).toHaveLength(0);

    tutorial = new SoloTutorial(hud, false);
    tutorial.update(player, 0.3, 0);
    expect(hud.textContent).toBe("");
    const settings = document.createElement("div");
    render(tutorialControls(), settings);
    click(settings, "Replay Tutorial");
    expect(hud.textContent).toContain("Tutorial 1/4");
    expect(hud.children).toHaveLength(1);

    exitedTutorial.update(player, 0.3, 0);
    expect(hud.children).toHaveLength(1);
  });
});
