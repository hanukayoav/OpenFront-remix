import { UnitView } from "../../client/view";
import { PlayerID, Unit, UnitType } from "./Game";
import { GameMap, TileRef } from "./GameMap";

export type UnitPredicate = (value: {
  unit: Unit | UnitView;
  distSquared: number;
}) => boolean;

export class UnitGrid {
  private grid: Map<UnitType, Set<Unit | UnitView>>[][];
  private readonly cellSize = 100;

  constructor(private gm: GameMap) {
    this.grid = Array(Math.ceil(gm.height() / this.cellSize))
      .fill(null)
      .map(() =>
        Array(Math.ceil(gm.width() / this.cellSize))
          .fill(null)
          .map(() => new Map<UnitType, Set<Unit | UnitView>>()),
      );
  }

  // Add a unit to the grid
  addUnit(unit: Unit | UnitView) {
    const tile = unit.tile();
    const cellSize = this.cellSize;
    const gridX = Math.floor(this.gm.x(tile) / cellSize);
    const gridY = Math.floor(this.gm.y(tile) / cellSize);

    if (this.isValidCell(gridX, gridY)) {
      const unitSet = this.grid[gridY][gridX].get(unit.type());
      if (unitSet !== undefined) {
        unitSet.add(unit);
      } else {
        this.grid[gridY][gridX].set(
          unit.type(),
          new Set<Unit | UnitView>([unit]),
        );
      }
    }
  }

  // Remove a unit from the grid
  removeUnit(unit: Unit | UnitView) {
    const tile = unit.tile();
    this.removeUnitByTile(unit, tile);
  }

  removeUnitByTile(unit: Unit | UnitView, tile: TileRef) {
    const cellSize = this.cellSize;
    const gridX = Math.floor(this.gm.x(tile) / cellSize);
    const gridY = Math.floor(this.gm.y(tile) / cellSize);

    if (this.isValidCell(gridX, gridY)) {
      const unitSet = this.grid[gridY][gridX].get(unit.type());
      if (unitSet !== undefined) {
        unitSet.delete(unit);
      }
    }
  }

  /**
   * Move an unit to its new cell if it changed
   */
  updateUnitCell(unit: Unit | UnitView) {
    const newTile = unit.tile();
    const oldTile = unit.lastTile();
    const cellSize = this.cellSize;
    const gridX = Math.floor(this.gm.x(oldTile) / cellSize);
    const gridY = Math.floor(this.gm.y(oldTile) / cellSize);
    const newGridX = Math.floor(this.gm.x(newTile) / cellSize);
    const newGridY = Math.floor(this.gm.y(newTile) / cellSize);
    if (gridX !== newGridX || gridY !== newGridY) {
      this.removeUnitByTile(unit, oldTile);
      this.addUnit(unit);
    }
  }

  private isValidCell(gridX: number, gridY: number): boolean {
    return (
      gridX >= 0 &&
      gridX < this.grid[0].length &&
      gridY >= 0 &&
      gridY < this.grid.length
    );
  }

  // Get all units within range of a point
  // Returns [unit, distanceSquared] pairs for efficient filtering
  nearbyUnits(
    tile: TileRef,
    searchRange: number,
    types: readonly UnitType[] | UnitType,
    predicate?: UnitPredicate,
    includeUnderConstruction: boolean = false,
  ): Array<{ unit: Unit | UnitView; distSquared: number }> {
    const nearby: Array<{ unit: Unit | UnitView; distSquared: number }> = [];
    const gm = this.gm;
    const x = gm.x(tile);
    const y = gm.y(tile);
    const cellSize = this.cellSize;
    const gridX = Math.floor(x / cellSize);
    const gridY = Math.floor(y / cellSize);
    const startGridX = Math.max(
      0,
      gridX - Math.ceil((searchRange - (x % cellSize)) / cellSize),
    );
    const endGridX = Math.min(
      this.grid[0].length - 1,
      gridX + Math.ceil((searchRange - (cellSize - (x % cellSize))) / cellSize),
    );
    const startGridY = Math.max(
      0,
      gridY - Math.ceil((searchRange - (y % cellSize)) / cellSize),
    );
    const endGridY = Math.min(
      this.grid.length - 1,
      gridY + Math.ceil((searchRange - (cellSize - (y % cellSize))) / cellSize),
    );
    const rangeSquared = searchRange * searchRange;

    if (Array.isArray(types)) {
      for (let cy = startGridY; cy <= endGridY; cy++) {
        const row = this.grid[cy];
        for (let cx = startGridX; cx <= endGridX; cx++) {
          const cell = row[cx];
          for (let ti = 0; ti < types.length; ti++) {
            const unitSet = cell.get(types[ti]);
            if (unitSet === undefined) continue;
            for (const unit of unitSet) {
              if (!unit.isActive()) continue;
              // Exclude units under construction by default (e.g., defense posts being built)
              // But include them for spacing checks
              if (!includeUnderConstruction && unit.isUnderConstruction())
                continue;
              const unitTile = unit.tile();
              const dx = gm.x(unitTile) - x;
              const dy = gm.y(unitTile) - y;
              const distSquared = dx * dx + dy * dy;
              if (distSquared > rangeSquared) continue;
              const value = { unit, distSquared };
              if (predicate !== undefined && !predicate(value)) continue;
              nearby.push(value);
            }
          }
        }
      }
      return nearby;
    }

    const type = types;
    for (let cy = startGridY; cy <= endGridY; cy++) {
      const row = this.grid[cy];
      for (let cx = startGridX; cx <= endGridX; cx++) {
        const unitSet = row[cx].get(type as UnitType);
        if (unitSet === undefined) continue;
        for (const unit of unitSet) {
          if (!unit.isActive()) continue;
          // Exclude units under construction by default (e.g., defense posts being built)
          // But include them for spacing checks
          if (!includeUnderConstruction && unit.isUnderConstruction()) continue;
          const unitTile = unit.tile();
          const dx = gm.x(unitTile) - x;
          const dy = gm.y(unitTile) - y;
          const distSquared = dx * dx + dy * dy;
          if (distSquared > rangeSquared) continue;
          const value = { unit, distSquared };
          if (predicate !== undefined && !predicate(value)) continue;
          nearby.push(value);
        }
      }
    }
    return nearby;
  }

  // Return true if it finds an owned specific unit in range
  hasUnitNearby(
    tile: TileRef,
    searchRange: number,
    type: UnitType,
    playerId?: PlayerID,
    includeUnderConstruction: boolean = false,
  ): boolean {
    const gm = this.gm;
    const x = gm.x(tile);
    const y = gm.y(tile);
    const cellSize = this.cellSize;
    const gridX = Math.floor(x / cellSize);
    const gridY = Math.floor(y / cellSize);
    const startGridX = Math.max(
      0,
      gridX - Math.ceil((searchRange - (x % cellSize)) / cellSize),
    );
    const endGridX = Math.min(
      this.grid[0].length - 1,
      gridX + Math.ceil((searchRange - (cellSize - (x % cellSize))) / cellSize),
    );
    const startGridY = Math.max(
      0,
      gridY - Math.ceil((searchRange - (y % cellSize)) / cellSize),
    );
    const endGridY = Math.min(
      this.grid.length - 1,
      gridY + Math.ceil((searchRange - (cellSize - (y % cellSize))) / cellSize),
    );
    const rangeSquared = searchRange * searchRange;
    for (let cy = startGridY; cy <= endGridY; cy++) {
      const row = this.grid[cy];
      for (let cx = startGridX; cx <= endGridX; cx++) {
        const unitSet = row[cx].get(type);
        if (unitSet === undefined) continue;
        for (const unit of unitSet) {
          if (!unit.isActive()) continue;
          if (!includeUnderConstruction && unit.isUnderConstruction()) continue;
          if (playerId !== undefined && unit.owner().id() !== playerId) {
            continue;
          }
          const unitTile = unit.tile();
          const dx = gm.x(unitTile) - x;
          const dy = gm.y(unitTile) - y;
          if (dx * dx + dy * dy <= rangeSquared) {
            return true;
          }
        }
      }
    }
    return false;
  }

  // Return true if any unit of the given types matches the predicate
  anyUnitNearby(
    tile: TileRef,
    searchRange: number,
    types: readonly UnitType[],
    predicate: (unit: Unit | UnitView) => boolean,
    playerId?: PlayerID,
    includeUnderConstruction: boolean = false,
  ): boolean {
    const gm = this.gm;
    const x = gm.x(tile);
    const y = gm.y(tile);
    const cellSize = this.cellSize;
    const gridX = Math.floor(x / cellSize);
    const gridY = Math.floor(y / cellSize);
    const startGridX = Math.max(
      0,
      gridX - Math.ceil((searchRange - (x % cellSize)) / cellSize),
    );
    const endGridX = Math.min(
      this.grid[0].length - 1,
      gridX + Math.ceil((searchRange - (cellSize - (x % cellSize))) / cellSize),
    );
    const startGridY = Math.max(
      0,
      gridY - Math.ceil((searchRange - (y % cellSize)) / cellSize),
    );
    const endGridY = Math.min(
      this.grid.length - 1,
      gridY + Math.ceil((searchRange - (cellSize - (y % cellSize))) / cellSize),
    );
    const rangeSquared = searchRange * searchRange;
    for (let cy = startGridY; cy <= endGridY; cy++) {
      const row = this.grid[cy];
      for (let cx = startGridX; cx <= endGridX; cx++) {
        const cell = row[cx];
        for (let ti = 0; ti < types.length; ti++) {
          const unitSet = cell.get(types[ti]);
          if (unitSet === undefined) continue;
          for (const unit of unitSet) {
            if (!unit.isActive()) continue;
            if (!includeUnderConstruction && unit.isUnderConstruction()) {
              continue;
            }
            if (playerId !== undefined && unit.owner().id() !== playerId) {
              continue;
            }
            const unitTile = unit.tile();
            const dx = gm.x(unitTile) - x;
            const dy = gm.y(unitTile) - y;
            if (dx * dx + dy * dy <= rangeSquared && predicate(unit)) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }
}
