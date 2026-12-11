import { same } from "./layout.ts";
import { CATALOG, isProduct } from "./model.ts";
import type { Customer, Furniture, Product, State } from "./model.ts";

// Every unit has exactly one location: a shelf fixture, the unpacked backroom stock,
// a worker's hands during a refill, a customer basket, or a stored carton.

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

export function pickUp(customer: Customer, shelf: Furniture): void {
  shelf.units--;
  customer.pickedFrom = { x: shelf.x, y: shelf.y };
}

export function returnBasket(state: State, customer: Customer): void {
  const origin = customer.pickedFrom;
  if (!origin) return;
  const shelf = state.furniture.find(
    (item) => item.kind === customer.product && same(item, origin),
  );
  if (shelf && shelf.units < CATALOG[customer.product].shelfUnits)
    shelf.units++;
  else state.inventory[customer.product].backroom++;
  customer.pickedFrom = undefined;
}

/** Keep room for unpaid units in case customers put them back. */
export function shelfSpace(state: State, shelf: Furniture): number {
  if (!isProduct(shelf.kind)) return 0;
  const reserved = state.customers.filter(
    ({ product, pickedFrom }) =>
      product === shelf.kind && pickedFrom && same(pickedFrom, shelf),
  ).length;
  return Math.max(0, CATALOG[shelf.kind].shelfUnits - shelf.units - reserved);
}

export function inCustomerBaskets(state: State, product: Product): number {
  return state.customers.filter(
    (customer) => customer.product === product && customer.pickedFrom,
  ).length;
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

/** Units that belong to the store, including unpaid goods in customer baskets. */
export function valuedUnits(state: State, product: Product): number {
  return (
    shelfUnits(state, product) +
    state.inventory[product].backroom +
    inRefillTransit(state, product) +
    inCustomerBaskets(state, product) +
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
