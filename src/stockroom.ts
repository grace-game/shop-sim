import { CATALOG, PRODUCTS, type Product, type State } from "./model.ts";

export const STOCKROOM_CAPACITY = 16;

export function cartonCount(product: Product, units: number): number {
  return Math.ceil(units / CATALOG[product].transportUnits);
}

export function stockroomUsage(state: State, excludingDelivery?: number) {
  let stored = 0;
  let reserved = 0;
  for (const product of PRODUCTS) {
    const units = state.inventory[product].backroom;
    const cartons = cartonCount(product, units);
    stored += cartons;
    const carried = state.workers.reduce(
      (sum, { task }) =>
        task?.kind === "refill" && task.product === product
          ? sum + task.carried
          : sum,
      0,
    );
    reserved += cartonCount(product, units + carried) - cartons;
  }
  for (const delivery of state.deliveries) {
    if (delivery.id === excludingDelivery) continue;
    if (delivery.stage === "packed")
      stored += cartonCount(delivery.product, delivery.units);
    if (delivery.stage === "carried")
      reserved += cartonCount(delivery.product, delivery.units);
  }
  return {
    stored,
    reserved,
    free: Math.max(0, STOCKROOM_CAPACITY - stored - reserved),
  };
}

export interface CartonContents {
  product: Product;
  units: number;
}

export function visibleCartons(
  state: State,
  area: "storage" | "dock",
  limit: number,
): CartonContents[] {
  const cartons: CartonContents[] = [];
  function append(product: Product, units: number) {
    const size = CATALOG[product].transportUnits;
    while (units > 0 && cartons.length < limit) {
      cartons.push({ product, units: Math.min(units, size) });
      units -= size;
    }
  }
  if (area === "storage") {
    for (const product of PRODUCTS)
      append(product, state.inventory[product].backroom);
  }
  const stage = area === "storage" ? "packed" : "dock";
  for (const delivery of state.deliveries) {
    if (delivery.stage === stage) append(delivery.product, delivery.units);
  }
  return cartons;
}
