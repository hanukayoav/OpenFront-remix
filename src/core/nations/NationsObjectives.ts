import { Game, Player, UnitType } from "../game/Game";
import { NationRosterEntry, NATIONS_TICKS_PER_MINUTE } from "./NationsTypes";

type Goal =
  | "territory"
  | "nearbyCapitals"
  | "ports"
  | "warships"
  | "westPort"
  | "eastPort"
  | "cities"
  | "survival";

export const objectiveGoalLabels: Record<Goal, string> = {
  territory: "Tiles held",
  nearbyCapitals: "Nearby rival capitals held",
  ports: "Operational ports",
  warships: "Operational warships",
  westPort: "Pacific port",
  eastPort: "Atlantic port",
  cities: "Operational cities",
  survival: "Minutes with home capital held",
};

export interface NationsObjective {
  name: string;
  reward: number;
  goals: ReadonlyArray<{ goal: Goal; target: number }>;
}

export function countryObjective(country: NationRosterEntry): NationsObjective {
  const reward = Math.max(8000, Math.floor(country.starting.gold / 5));
  const territory = (growth: number, minimum: number) => ({
    goal: "territory" as const,
    target:
      country.tileCount +
      Math.max(minimum, Math.ceil(country.tileCount * growth)),
  });
  if (country.id === "USA") {
    return {
      name: "Two Ocean Dominance",
      reward,
      goals: [
        territory(0.18, 1500),
        { goal: "westPort", target: 1 },
        { goal: "eastPort", target: 1 },
      ],
    };
  }
  if (country.rank <= 8) {
    return {
      name: "Global Hegemony",
      reward,
      goals: [
        territory(0.35, 1200),
        { goal: "nearbyCapitals", target: 2 },
        { goal: "cities", target: 2 },
      ],
    };
  }
  if (
    country.rank > 25 &&
    country.tileCount < 1500 &&
    country.starting.warships >= 2 &&
    country.ratings.navy >= 35
  ) {
    return {
      name: "Maritime Trade Security",
      reward,
      goals: [
        { goal: "ports", target: 1 },
        { goal: "warships", target: country.starting.warships + 1 },
      ],
    };
  }
  if (country.rank <= 90) {
    return {
      name: "Regional Power Dominance",
      reward,
      goals: [territory(0.3, 30), { goal: "nearbyCapitals", target: 1 }],
    };
  }
  return {
    name: "Survival and Growth",
    reward,
    goals: [
      { goal: "survival", target: 3 },
      territory(0.2, 12),
      { goal: "cities", target: 1 },
    ],
  };
}

export function objectiveProgress(
  game: Game,
  player: Player,
  country: NationRosterEntry,
  roster: readonly NationRosterEntry[],
  objective: NationsObjective,
  homeHeldTicks: number,
) {
  const home = country.spawn!;
  const owned = (tile: number) => game.ownerID(tile) === player.smallID();
  const operational = (type: UnitType) =>
    player
      .units(type)
      .filter(
        (unit) =>
          unit.isActive() &&
          !unit.isUnderConstruction() &&
          (type === UnitType.Warship || owned(unit.tile())),
      );

  return objective.goals.map(({ goal, target }) => {
    let value: number;
    switch (goal) {
      case "territory":
        value = player.numTilesOwned();
        break;
      case "nearbyCapitals":
        value = roster.filter((rival) => {
          if (rival.id === country.id || !rival.playable || !rival.spawn)
            return false;
          const [x, y] = rival.spawn;
          return (
            Math.abs(x - home[0]) + Math.abs(y - home[1]) <= 450 &&
            owned(game.ref(x, y))
          );
        }).length;
        break;
      case "ports":
        value = operational(UnitType.Port).length;
        break;
      case "warships":
        value = operational(UnitType.Warship).length;
        break;
      case "westPort":
      case "eastPort": {
        // The USA's mainland coasts are separated by this meridian. Latitude
        // bounds keep overseas holdings and the Gulf out of the Atlantic goal.
        value = Number(
          operational(UnitType.Port).some((port) => {
            const x = game.x(port.tile());
            const y = game.y(port.tile());
            return (
              y >= 206 &&
              (goal === "westPort"
                ? y <= 360 && x >= 170 && x <= 345
                : y <= 310 && x >= 455 && x <= 550)
            );
          }),
        );
        break;
      }
      case "cities":
        value = operational(UnitType.City).length;
        break;
      case "survival":
        value = Math.floor(homeHeldTicks / NATIONS_TICKS_PER_MINUTE);
        break;
    }
    return { goal, target, value };
  });
}
