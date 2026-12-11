import { checkoutPositions, same } from "./layout.ts";
import { shelfSpace } from "./inventory.ts";
import { isProduct, PRODUCTS } from "./model.ts";
import type {
  Customer,
  Delivery,
  Furniture,
  Point,
  Product,
  Role,
  State,
  Work,
  Worker,
} from "./model.ts";
import {
  approaches,
  move,
  nobodyInTheWay,
  type Blocked,
  type Occupancy,
} from "./movement.ts";
import { stockroomUsage } from "./stockroom.ts";

/** Work the store needs right now, in priority order. Workers claim jobs that suit their role. */
export type Job =
  | { kind: "checkout"; role: "checkout"; customer: Customer }
  | { kind: "advise"; role: "advice"; customer: Customer }
  | { kind: "unpack"; role: "stock"; delivery: Delivery }
  | { kind: "receive"; role: "stock"; delivery: Delivery }
  | { kind: "refill"; role: "stock"; product: Product; shelf: Furniture };

/** Open jobs, computed from the current state. The generator stops as soon as a job is claimed. */
export function* openJobs(state: State): Generator<Job> {
  for (const customer of state.customers)
    if (customer.stage === "checkout")
      yield { kind: "checkout", role: "checkout", customer };
  for (const customer of state.customers)
    if (customer.stage === "advice")
      yield { kind: "advise", role: "advice", customer };
  for (const delivery of state.deliveries)
    if (delivery.stage === "packed")
      yield { kind: "unpack", role: "stock", delivery };
  if (stockroomUsage(state).free)
    for (const delivery of state.deliveries)
      if (delivery.stage === "dock")
        yield { kind: "receive", role: "stock", delivery };
  for (const product of PRODUCTS) {
    if (!state.inventory[product].backroom) continue;
    for (const shelf of state.furniture)
      if (
        shelf.kind === product &&
        shelfSpace(state, shelf) > 0 &&
        approaches(state, shelf, state.layout.backroom, nobodyInTheWay).length >
          0
      )
        yield { kind: "refill", role: "stock", product, shelf };
  }
}

/** What the other workers have reserved through their tasks and refill requests. */
export interface Claims {
  /** Current work tiles of other workers. */
  tiles: Point[];
  customers: Set<number>;
  deliveries: Set<number>;
  /** Products another worker is currently refilling. */
  products: Set<Product>;
  /** Shelves another worker was directly asked to refill. */
  requestedShelves: Point[];
}

export function claimsOf(state: State, worker: Worker): Claims {
  const claims: Claims = {
    tiles: [],
    customers: new Set(),
    deliveries: new Set(),
    products: new Set(),
    requestedShelves: [],
  };
  for (const other of state.workers) {
    if (other === worker) continue;
    if (other.requestedRefill)
      claims.requestedShelves.push(other.requestedRefill);
    const task = other.task;
    if (!task) continue;
    claims.tiles.push(task.steps[0].at);
    if ("customer" in task) claims.customers.add(task.customer);
    else if ("delivery" in task) claims.deliveries.add(task.delivery);
    else claims.products.add(task.product);
  }
  return claims;
}

function claimed(tiles: Point[], point: Point): boolean {
  return tiles.some((tile) => same(tile, point));
}

export function refillWork(product: Product, shelf: Point, at: Point): Work {
  return {
    kind: "refill",
    product,
    shelf: { x: shelf.x, y: shelf.y },
    carried: 0,
    steps: [{ at: { ...at }, minutes: 1, action: "takeGoods" }],
  };
}

function planCheckout(
  state: State,
  worker: Worker,
  customer: Customer,
  claims: Claims,
  occupied: Blocked,
): Work | undefined {
  const station = state.furniture.find(
    (item) =>
      item.kind === "checkout" &&
      (!customer.station || same(item, customer.station)) &&
      same(
        checkoutPositions(state.layout, item, state.furniture)?.customer ??
          item,
        customer.point,
      ),
  );
  const positions =
    station && checkoutPositions(state.layout, station, state.furniture);
  if (!station || !positions || claimed(claims.tiles, positions.staff)) return;
  // An idle colleague on the cashier tile steps aside when this worker arrives.
  const idle = state.workers.filter(
    (other) =>
      other !== worker && !other.task && same(other.point, positions.staff),
  );
  const obstacles: Blocked = (point) =>
    occupied(point) && !idle.some((other) => same(other.point, point));
  if (!move(state, worker.point, positions.staff, obstacles)) return;
  return {
    kind: "checkout",
    customer: customer.id,
    station: { x: station.x, y: station.y },
    steps: [{ at: positions.staff, minutes: 2, action: "serve" }],
  };
}

function planAdvice(
  state: State,
  worker: Worker,
  customer: Customer,
  occupied: Blocked,
): Work | undefined {
  const target = approaches(state, customer.point, worker.point, occupied).find(
    (point) => move(state, worker.point, point, occupied) !== undefined,
  );
  if (!target) return;
  return {
    kind: "advise",
    customer: customer.id,
    station: { ...customer.point },
    steps: [{ at: target, minutes: worker.advice, action: "advise" }],
  };
}

function plan(
  state: State,
  worker: Worker,
  job: Job,
  claims: Claims,
  occupancy: Occupancy,
): Work | undefined {
  const { backroom, dock } = state.layout;
  if (job.kind === "checkout" || job.kind === "advise") {
    if (claims.customers.has(job.customer.id)) return;
    // Other people and the work tiles of colleagues are in the way, the own tile is not.
    const occupied: Blocked = (point) =>
      !same(point, worker.point) &&
      (occupancy.has(point) || claimed(claims.tiles, point));
    return job.kind === "checkout"
      ? planCheckout(state, worker, job.customer, claims, occupied)
      : planAdvice(state, worker, job.customer, occupied);
  }
  if (job.kind === "unpack") {
    if (
      claims.deliveries.has(job.delivery.id) ||
      claimed(claims.tiles, backroom)
    )
      return;
    return {
      kind: "unpack",
      delivery: job.delivery.id,
      steps: [{ at: { ...backroom }, minutes: 3, action: "unpack" }],
    };
  }
  if (job.kind === "receive") {
    if (claims.deliveries.has(job.delivery.id) || claimed(claims.tiles, dock))
      return;
    return {
      kind: "receive",
      delivery: job.delivery.id,
      steps: [
        { at: { ...dock }, minutes: 1, action: "pickUpCarton" },
        { at: { ...backroom }, minutes: 1, action: "storeCarton" },
      ],
    };
  }
  if (
    claimed(claims.tiles, backroom) ||
    claims.products.has(job.product) ||
    claimed(claims.requestedShelves, job.shelf)
  )
    return;
  return refillWork(job.product, job.shelf, backroom);
}

/** A direct refill order from the player takes precedence over routine work. */
function requestedWork(
  state: State,
  worker: Worker,
  claims: Claims,
): Work | "wait" | undefined {
  const requested = worker.requestedRefill;
  if (!requested) return;
  const shelf = state.furniture.find((item) => same(item, requested));
  if (
    shelf &&
    isProduct(shelf.kind) &&
    shelfSpace(state, shelf) > 0 &&
    state.inventory[shelf.kind].backroom
  ) {
    if (
      claimed(claims.tiles, state.layout.backroom) ||
      claims.products.has(shelf.kind)
    )
      return "wait";
    worker.requestedRefill = undefined;
    return refillWork(shelf.kind, shelf, state.layout.backroom);
  }
  worker.requestedRefill = undefined;
}

export function allowed(worker: Worker, role: Role): boolean {
  return worker.role === "auto" || worker.role === role;
}

/**
 * Claims the first open job this worker may take. While `finishing` after closing time
 * only customers in the store are served.
 */
export function nextWork(
  state: State,
  worker: Worker,
  finishing: boolean,
  occupancy: Occupancy,
): Work | undefined {
  const claims = claimsOf(state, worker);
  if (!finishing) {
    const requested = requestedWork(state, worker, claims);
    if (requested === "wait") return;
    if (requested) return requested;
  }
  for (const job of openJobs(state)) {
    if (job.role === "stock" && finishing) return;
    if (!allowed(worker, job.role)) continue;
    const work = plan(state, worker, job, claims, occupancy);
    if (work) return work;
  }
}
