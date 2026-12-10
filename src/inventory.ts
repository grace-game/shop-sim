import { CATALOG } from "./model.ts";
import type { Product, State } from "./model.ts";

// Every unit has exactly one location: a shelf fixture, the unpacked backroom stock,
// a worker's hands during a refill, or a carton of a delivery. Totals are always derived.

export function shelfUnits(state: State, product: Product): number {
  return state.furniture.reduce(
    (sum, item) => (item.kind === product ? sum + item.units : sum),
    0,
  );
}

export function shelfCapacity(state: State, product: Product): number {
  return (
    state.furniture.filter((item) => item.kind === product).length *
    CATALOG[product].shelfUnits
  );
}

export function inRefillTransit(state: State, product: Product): number {
  return state.workers.reduce(
    (total, { task }) =>
      task?.kind === "refill" && task.product === product
        ? total + task.carried
        : total,
    0,
  );
}

/** Units that carry stock value: shelves, backroom, carried goods and stored cartons. */
export function valuedUnits(state: State, product: Product): number {
  return (
    shelfUnits(state, product) +
    state.inventory[product].backroom +
    inRefillTransit(state, product) +
    state.deliveries
      .filter(
        (delivery) =>
          delivery.product === product && delivery.stage === "packed",
      )
      .reduce((sum, delivery) => sum + delivery.units, 0)
  );
}

/** Moving average cost per unit. */
export function unitCost(state: State, product: Product): number {
  const units = valuedUnits(state, product);
  return units
    ? Math.round(state.inventory[product].value / units)
    : CATALOG[product].cost;
}

export function setPrice(
  state: State,
  product: Product,
  cents: number,
): boolean {
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 1000000)
    return false;
  state.inventory[product].price = cents;
  return true;
}
