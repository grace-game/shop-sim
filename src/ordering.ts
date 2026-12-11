import { entriesBetween, record } from "./ledger.ts";
import { inRefillTransit, shelfUnits } from "./inventory.ts";
import { CATALOG, DAY, PRODUCTS, WEEK } from "./model.ts";
import type { Product, State } from "./model.ts";
import { cartonCount } from "./stockroom.ts";

export const DELIVERY_TIME = DAY;
export function expectedArrival(state: State): number {
  return state.tick + DELIVERY_TIME;
}

export function setCart(
  state: State,
  product: Product,
  cartons: number,
): boolean {
  if (!Number.isSafeInteger(cartons) || cartons < 0 || cartons > 999)
    return false;
  state.cart[product] = cartons;
  return true;
}

export function orderTotal(state: State): number {
  return PRODUCTS.reduce(
    (total, product) =>
      total +
      state.cart[product] *
        CATALOG[product].transportUnits *
        CATALOG[product].cost,
    0,
  );
}

export function order(state: State): string | undefined {
  const total = orderTotal(state);
  if (!total) return "Der Warenkorb ist leer.";
  if (total > state.funds)
    return "Das Budget reicht für diese Bestellung nicht.";
  for (const product of PRODUCTS) {
    const units = state.cart[product] * CATALOG[product].transportUnits;
    if (!units) continue;
    const cost = CATALOG[product].cost;
    state.deliveries.push({
      id: state.nextId++,
      product,
      units,
      cost,
      arrival: expectedArrival(state),
      stage: "ordered",
    });
    record(state, "purchase", cost * units, product, units);
    state.cart[product] = 0;
  }
}

export function recentSold(state: State, product: Product): number {
  return entriesBetween(state, state.tick - DAY, state.tick + 1).reduce(
    (sum, item) =>
      item.kind === "sales" && item.product === product
        ? sum + (item.units ?? 0)
        : sum,
    0,
  );
}

export function minutesIn(
  periods: { from: number; to: number }[],
  from: number,
  until: number,
): number {
  return periods.reduce(
    (sum, period) =>
      sum +
      Math.max(0, Math.min(until, period.to) - Math.max(from, period.from)),
    0,
  );
}

export function soldOutMinutes(state: State, product: Product): number {
  return minutesIn(
    state.availability[product].soldOut,
    state.tick - DAY,
    state.tick,
  );
}

export function fillFromSales(state: State): void {
  for (const product of PRODUCTS)
    state.cart[product] = Math.min(
      999,
      cartonCount(product, recentSold(state, product)),
    );
}

function addMinute(
  periods: { from: number; to: number }[],
  tick: number,
): void {
  const last = periods.at(-1);
  if (last?.to === tick) last.to++;
  else periods.push({ from: tick, to: tick + 1 });
}

/** Records one open minute as saleable (on a shelf) or sold out (nowhere in the store). */
export function trackAvailability(state: State): void {
  for (const product of PRODUCTS) {
    if (shelfUnits(state, product))
      addMinute(state.availability[product].saleable, state.tick);
    else if (
      !state.inventory[product].backroom &&
      !inRefillTransit(state, product)
    )
      addMinute(state.availability[product].soldOut, state.tick);
  }
}

/**
 * Forgets availability periods that no report reads any more: the forecast looks back one
 * week, the sold-out time one day.
 */
export function pruneAvailability(state: State): void {
  const horizon = state.tick - WEEK - DAY;
  for (const product of PRODUCTS) {
    const periods = state.availability[product];
    periods.saleable = periods.saleable.filter((period) => period.to > horizon);
    periods.soldOut = periods.soldOut.filter((period) => period.to > horizon);
  }
}
