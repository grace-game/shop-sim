import { buildError, checkoutPositions, same } from "./layout.ts";
import { approaches, nobodyInTheWay } from "./movement.ts";
import { record } from "./ledger.ts";
import { directions, FURNITURE_COST } from "./model.ts";
import type { Direction, Fixture, Furniture, Point, State } from "./model.ts";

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

export function moveFurniture(
  state: State,
  index: number,
  point: Point,
): string | undefined {
  const item = state.furniture[index];
  if (!state.paused) return "Halte die Spieluhr zum Bauen an.";
  if (!item) return "Die Einrichtung ist nicht mehr vorhanden.";
  if (same(item, point)) return;
  const busy = checkoutInUse(state, item);
  if (busy) return busy;
  const facing = item.facing ?? checkoutFacing(state, item);
  const destination = { x: point.x, y: point.y };
  const error = buildError(state, { ...item, ...destination, facing }, item);
  if (error) return error;
  for (const customer of state.customers) {
    if (customer.station && same(customer.station, item))
      customer.station = destination;
    if (customer.pickedFrom && same(customer.pickedFrom, item))
      customer.pickedFrom = destination;
  }
  const moved = { ...item, ...destination, facing };
  state.furniture[index] = moved;
  for (const worker of state.workers) {
    if (worker.requestedRefill && same(worker.requestedRefill, item))
      worker.requestedRefill = destination;
    const task = worker.task;
    if (task?.kind !== "refill" || !same(task.shelf, item)) continue;
    task.shelf = destination;
    const step = task.steps[0];
    if (step.action === "fillShelf") {
      const tiles = approaches(state, moved, worker.point, nobodyInTheWay);
      if (!tiles.some((tile) => same(tile, step.at))) {
        step.at = tiles[0];
        step.minutes = 3;
        worker.impeded = 0;
      }
    }
  }
}

export function rotateFurniture(
  state: State,
  index: number,
): string | undefined {
  const item = state.furniture[index];
  if (!state.paused) return "Halte die Spieluhr zum Bauen an.";
  if (!item) return "Die Einrichtung ist nicht mehr vorhanden.";
  const busy = checkoutInUse(state, item);
  if (busy) return busy;
  const current = item.facing ?? checkoutFacing(state, item) ?? "south";
  const facing =
    directions[(directions.indexOf(current) + 1) % directions.length];
  if (item.kind === "checkout") {
    const places = checkoutPositions(
      state.layout,
      { ...item, facing },
      state.furniture,
    );
    const reserved = state.furniture
      .filter((other) => other !== item && other.kind === "checkout")
      .flatMap((counter) => {
        const positions = checkoutPositions(
          state.layout,
          counter,
          state.furniture,
        );
        return positions ? [positions.customer, positions.staff] : [];
      });
    if (
      !places ||
      reserved.some(
        (point) => same(point, places.staff) || same(point, places.customer),
      )
    )
      return "Eine Kasse braucht gegenüberliegende, freie Plätze für Kunde und Personal.";
  }
  item.facing = facing;
}

function checkoutFacing(state: State, item: Furniture): Direction | undefined {
  if (item.kind !== "checkout") return;
  const places = checkoutPositions(state.layout, item, state.furniture);
  // Automatic positioning tries the east/west pair first, then south/north.
  if (!places) return;
  if (places.customer.x === places.staff.x) return "south";
  if (places.customer.y === places.staff.y) return "east";
}

function checkoutInUse(state: State, item: Furniture): string | undefined {
  if (item.kind !== "checkout") return;
  const places = checkoutPositions(state.layout, item, state.furniture);
  if (
    state.customers.some(
      (customer) =>
        customer.stage === "checkout" &&
        ((customer.station && same(customer.station, item)) ||
          (places && same(customer.point, places.customer))),
    ) ||
    state.workers.some(
      ({ task }) => task?.kind === "checkout" && same(task.station, item),
    )
  )
    return "An dieser Kasse läuft gerade ein Einkauf.";
}
