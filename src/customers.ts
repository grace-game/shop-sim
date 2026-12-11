import {
  acceptsProduct,
  alternativeGrade,
  brandFactor,
  customerDemand,
  MAX_BRAND_FACTOR,
  willingnessFor,
} from "./brand.ts";
import { demandMultiplier, maxDemandMultiplier } from "./calendar.ts";
import {
  inRefillTransit,
  pickUp,
  returnBasket,
  shelfUnits,
} from "./inventory.ts";
import { checkoutPositions, distance, same } from "./layout.ts";
import { CATALOG, isProduct, PRODUCTS, random } from "./model.ts";
import type { Customer, LossReason, State } from "./model.ts";
import { approaches, move, relocate, type Occupancy } from "./movement.ts";

/** Chance per open minute that someone enters at normal demand and without brand bonus. */
export const ARRIVAL_CHANCE = 0.041;
/** Minutes an adviser or the checkout has before a waiting customer gives up. */
export const SERVICE_PATIENCE = 22;

export function generateCustomer(state: State): void {
  // Avoid drawing a complete customer profile when nobody could enter even at peak demand.
  const roll = random(state);
  if (roll >= ARRIVAL_CHANCE * maxDemandMultiplier(state) * MAX_BRAND_FACTOR)
    return;
  const { product, segment } = customerDemand(state);
  const base = CATALOG[product].base;
  if (
    roll >=
    ARRIVAL_CHANCE *
      demandMultiplier(state, product, state.tick) *
      brandFactor(state, CATALOG[product].groupId, segment)
  )
    return;
  const market = CATALOG[product].market;
  state.customers.push({
    id: state.nextId++,
    point: { ...state.layout.entrance },
    product,
    segment,
    budget: Math.ceil(market * (0.95 + random(state) * 1.25)),
    willingness: Math.ceil(market * (0.83 + random(state) * 0.67)),
    needsAdvice: random(state) < (base === "sneakers" ? 0.58 : 0.04),
    stage: "shopping",
    deadline: state.tick + 26 + Math.floor(random(state) * 19),
  });
}

/** The customer heads for the exit. A reason records a lost sale. */
export function leave(
  state: State,
  customer: Customer,
  reason?: LossReason,
): void {
  returnBasket(state, customer);
  if (reason)
    state.loss.push({
      tick: state.tick,
      product: customer.product,
      reason,
      segment: customer.segment,
    });
  customer.stage = "exit";
}

export function missingStockReason(
  state: State,
  customer: Customer,
): LossReason {
  const product = customer.product;
  const base = CATALOG[product].base;
  if (
    state.inventory[product].backroom ||
    shelfUnits(state, product) ||
    inRefillTransit(state, product)
  )
    return "backroom";
  const displayed = state.furniture.filter(
    (item) => isProduct(item.kind) && CATALOG[item.kind].base === base,
  );
  if (!displayed.length) return "assortment";
  const alternatives = PRODUCTS.filter(
    (id) =>
      id !== product && CATALOG[id].base === base && shelfUnits(state, id),
  );
  if (customer.segment && alternatives.length) {
    const group = customer.segment;
    return alternatives.some((id) => acceptsProduct(group, id))
      ? "price"
      : "quality";
  }
  return "soldOut";
}

export function nextCustomerStep(
  state: State,
  customer: Customer,
  occupancy: Occupancy,
): void {
  const walls = state.furniture;
  const occupied = occupancy.for(customer);
  if (customer.stage === "exit") {
    const step = move(state, customer.point, state.layout.entrance, occupied);
    if (step) relocate(occupancy, customer, step);
    return;
  }
  if (state.tick >= customer.deadline) {
    leave(state, customer, customer.stage === "advice" ? "advice" : "checkout");
    return;
  }
  if (customer.stage === "advice") return;
  if (customer.stage === "shopping" && !customer.station)
    customer.product = alternativeGrade(state, customer);
  const kind =
    customer.stage === "shopping" ? customer.product : customer.stage;
  const candidates = walls.filter((item) => item.kind === kind);
  if (customer.stage === "shopping" && !candidates.length) {
    leave(state, customer, missingStockReason(state, customer));
    return;
  }
  const stocked =
    customer.stage === "shopping"
      ? candidates.filter((item) => item.units > 0)
      : [];
  const stations = (stocked.length ? stocked : candidates).sort(
    (a, b) => distance(a, customer.point) - distance(b, customer.point),
  );
  const assigned = stations.find(
    (station) => customer.station && same(station, customer.station),
  );
  const destinations = assigned ? [assigned] : stations;
  for (const station of destinations) {
    if (customer.stage === "checkout") {
      const positions = checkoutPositions(state.layout, station, walls);
      if (
        !positions ||
        state.customers.some(
          (other) =>
            other !== customer &&
            other.stage === "checkout" &&
            other.station &&
            same(other.station, station),
        )
      )
        continue;
      const step = move(state, customer.point, positions.customer, occupied);
      if (!step) continue;
      customer.station = { x: station.x, y: station.y };
      relocate(occupancy, customer, step);
      return;
    }
    for (const target of approaches(state, station, customer.point, occupied)) {
      const step = move(state, customer.point, target, occupied);
      if (!step) continue;
      customer.station = { x: station.x, y: station.y };
      if (!same(customer.point, target)) {
        relocate(occupancy, customer, step);
        return;
      }
      if (!station.units)
        leave(state, customer, missingStockReason(state, customer));
      else if (
        state.inventory[customer.product].price >
        willingnessFor(state, customer)
      )
        leave(state, customer, "price");
      else {
        pickUp(customer, station);
        customer.station = undefined;
        customer.stage = customer.needsAdvice ? "advice" : "checkout";
        if (customer.stage === "advice")
          customer.deadline = state.tick + SERVICE_PATIENCE;
      }
      return;
    }
  }
}
