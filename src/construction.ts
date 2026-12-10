import { buildError } from "./layout.ts";
import { record } from "./ledger.ts";
import { FURNITURE_COST } from "./model.ts";
import type { Fixture, Point, State } from "./model.ts";

export function placeFurniture(
  state: State,
  kind: Fixture,
  point: Point,
): string | undefined {
  if (!state.paused) return "Halte die Spieluhr zum Bauen an.";
  const error = buildError(state, { ...point, kind });
  if (error) return error;
  const price = FURNITURE_COST[kind];
  if (state.funds < price)
    return "Das Budget reicht für diese Einrichtung nicht.";
  state.furniture.push({ x: point.x, y: point.y, kind, units: 0 });
  record(state, "build", price);
}
