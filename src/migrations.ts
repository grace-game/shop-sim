import { z } from "zod";
import { pickUp } from "./inventory.ts";
import { same } from "./layout.ts";
import {
  CATALOG,
  count,
  CUSTOMER_GROUPS,
  DAY,
  DEFAULT_LAYOUT,
  FOOTBALL_MATCH,
  FORMAT_VERSION,
  fixtures,
  PRODUCTS,
  productRecord,
  stateSchema,
  versionFiveSchema,
  versionSixSchema,
} from "./model.ts";
import type {
  Product,
  State,
  Step,
  Work,
  Worker,
  WorkerStatus,
} from "./model.ts";

// Frozen schema of the save formats 1 to 4. It is only used to read and migrate older saves.
const positive = count.min(1);
const timeOfDay = count.max(DAY);
const product = z.enum(PRODUCTS);
const segment = z.enum(CUSTOMER_GROUPS);
const point = z.object({ x: count.max(9), y: count.max(7) });
const schedule = z
  .object({
    open: timeOfDay,
    close: timeOfDay,
    start: timeOfDay,
    end: timeOfDay,
  })
  .refine(({ open, close, start, end }) => open <= close && start <= end);
const stock = z.object({
  shelf: count,
  backroom: count,
  value: count,
  price: positive,
});
const legacyWork = z.discriminatedUnion("kind", [
  z.object({
    kind: z.enum(["receive", "unpack"]),
    id: positive,
    target: point,
    remaining: count,
  }),
  z.object({
    kind: z.literal("refill"),
    product,
    target: point,
    remaining: count,
    shelf: point.optional(),
    carried: count.optional(),
    returning: z.boolean().optional(),
  }),
  z.object({
    kind: z.enum(["checkout", "advise"]),
    id: positive,
    target: point,
    remaining: count,
    station: point.optional(),
  }),
]);
type LegacyWork = z.infer<typeof legacyWork>;
const legacyWorker = z.object({
  point,
  role: z.enum(["auto", "checkout", "advice", "stock"]),
  speed: positive,
  advice: positive,
  task: legacyWork.nullable(),
  requestedRefill: point.optional(),
  impeded: count,
  status: z.string(),
});
type LegacyWorker = z.infer<typeof legacyWorker>;
const period = z
  .object({ from: count, to: count })
  .refine(({ from, to }) => from < to);
const availability = z.object({
  saleable: z.array(period),
  soldOut: z.array(period),
});
const numericKey = z.string().regex(/^(0|[1-9]\d*)$/);
const legacySchema = z.object({
  version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  tick: count,
  seed: count.min(1).max(0xffffffff),
  nextId: positive,
  paused: z.boolean(),
  funds: count.or(z.number().int().negative().min(Number.MIN_SAFE_INTEGER)),
  inventory: z.object(
    productRecord((id) =>
      stock.default(() => ({
        shelf: 0,
        backroom: 0,
        value: 0,
        price: CATALOG[id].price,
      })),
    ),
  ),
  furniture: z.array(
    point.extend({ kind: z.enum(fixtures), units: count.optional() }),
  ),
  weeks: z.record(numericKey, z.record(numericKey, schedule)),
  exceptions: z.record(numericKey, schedule),
  deliveries: z.array(
    z.object({
      id: positive,
      product,
      units: positive,
      cost: positive,
      arrival: count,
      stage: z.enum(["ordered", "dock", "carried", "packed"]),
    }),
  ),
  customers: z.array(
    z.object({
      id: positive,
      point,
      product,
      segment: segment.optional(),
      budget: count,
      willingness: count,
      needsAdvice: z.boolean(),
      stage: z.enum(["shopping", "advice", "checkout", "exit"]),
      deadline: count,
      station: point.optional(),
      pickedFrom: point.optional(),
    }),
  ),
  workers: z.object({ ceo: legacyWorker, staff: legacyWorker }),
  ledger: z.array(
    z.object({
      tick: count,
      kind: z.enum(["purchase", "sales", "cogs", "wages", "build", "research"]),
      cents: positive,
      product: product.optional(),
      units: positive.optional(),
      segment: segment.optional(),
    }),
  ),
  loss: z.array(
    z.object({
      tick: count,
      product,
      reason: z.enum([
        "assortment",
        "quality",
        "soldOut",
        "backroom",
        "price",
        "advice",
        "checkout",
      ]),
      segment: segment.optional(),
    }),
  ),
  availability: z.object(
    productRecord(() =>
      availability.default(() => ({ saleable: [], soldOut: [] })),
    ),
  ),
  cart: z.object(productRecord(() => count.max(999).default(0))),
  reputation: z
    .object({
      snacks: z.record(segment, count.max(100)),
      shoes: z.record(segment, count.max(100)),
    })
    .default(() => ({ snacks: {}, shoes: {} })),
  researchUntil: count.nullable(),
});
type Legacy = z.infer<typeof legacySchema>;

// Formats 1 to 3 could store a shelf total that does not match the fixtures.
function allocateShelves(legacy: Legacy): void {
  for (const id of PRODUCTS) {
    const shelves = legacy.furniture.filter((item) => item.kind === id);
    let remaining = legacy.inventory[id].shelf;
    if (
      shelves.every((shelf) => shelf.units !== undefined) &&
      shelves.reduce((sum, shelf) => sum + (shelf.units ?? 0), 0) === remaining
    )
      continue;
    for (const shelf of shelves) {
      shelf.units = Math.min(remaining, CATALOG[id].shelfUnits);
      remaining -= shelf.units;
    }
  }
}

function legacySteps(task: LegacyWork, legacy: Legacy): Step[] {
  const here = (action: Step["action"]): Step => ({
    at: task.target,
    minutes: task.remaining,
    action,
  });
  if (task.kind === "receive") {
    const delivery = legacy.deliveries.find((item) => item.id === task.id);
    return delivery?.stage === "carried"
      ? [here("storeCarton")]
      : [
          here("pickUpCarton"),
          { at: DEFAULT_LAYOUT.backroom, minutes: 1, action: "storeCarton" },
        ];
  }
  if (task.kind === "unpack") return [here("unpack")];
  if (task.kind === "refill") {
    if (task.returning) return [here("returnGoods")];
    return [here(task.carried ? "fillShelf" : "takeGoods")];
  }
  return [here(task.kind === "checkout" ? "serve" : "advise")];
}

function migrateTask(task: LegacyWork | null, legacy: Legacy): Work | null {
  if (!task) return null;
  const steps = legacySteps(task, legacy);
  if (task.kind === "receive" || task.kind === "unpack")
    return { kind: task.kind, delivery: task.id, steps };
  if (task.kind === "refill") {
    if (!task.shelf) return null;
    return {
      kind: "refill",
      product: task.product,
      shelf: task.shelf,
      carried: task.carried ?? 0,
      steps,
    };
  }
  if (!("station" in task) || !task.station) return null;
  return { kind: task.kind, customer: task.id, station: task.station, steps };
}

function migrateStatus(worker: LegacyWorker, task: Work | null): WorkerStatus {
  if (worker.status === "Außer Dienst") return "offDuty";
  if (worker.status === "Wartet auf freien Weg") return "waiting";
  if (worker.status.includes("zurückgestellt")) return "deferred";
  return task ? "working" : "ready";
}

function migrateWorker(
  id: "ceo" | "staff",
  worker: LegacyWorker,
  legacy: Legacy,
): Worker {
  const task = migrateTask(worker.task, legacy);
  return {
    id,
    kind: id === "ceo" ? "ceo" : "employee",
    name: id === "ceo" ? "CEO" : "Mitarbeitende",
    point: worker.point,
    role: worker.role,
    speed: worker.speed,
    advice: worker.advice,
    task,
    ...(worker.requestedRefill
      ? { requestedRefill: worker.requestedRefill }
      : {}),
    impeded: worker.impeded,
    status: migrateStatus(worker, task),
  };
}

function migrateLegacy(legacy: Legacy): State {
  if (legacy.version === 1) {
    // Older refill and service tasks have no specific shelf or service station.
    for (const worker of Object.values(legacy.workers)) {
      if (
        worker.task?.kind === "refill" ||
        worker.task?.kind === "checkout" ||
        worker.task?.kind === "advise"
      ) {
        worker.task = null;
        worker.impeded = 0;
      }
    }
  }
  if (legacy.version < 4) {
    // Before format 4 the cart held units. Since then it holds whole cartons.
    for (const id of PRODUCTS) {
      legacy.cart[id] = Math.ceil(legacy.cart[id] / CATALOG[id].transportUnits);
    }
  }
  allocateShelves(legacy);
  const inventory = productRecord((id: Product) => {
    const { backroom, value, price } = legacy.inventory[id];
    return { backroom, value, price };
  });
  return {
    version: FORMAT_VERSION,
    tick: legacy.tick,
    seed: legacy.seed,
    nextId: legacy.nextId,
    paused: legacy.paused,
    funds: legacy.funds,
    pendingWages: 0,
    layout: structuredClone(DEFAULT_LAYOUT),
    inventory,
    furniture: legacy.furniture.map((item) => ({
      x: item.x,
      y: item.y,
      kind: item.kind,
      units: item.units ?? 0,
    })),
    weeks: legacy.weeks,
    exceptions: legacy.exceptions,
    events: [structuredClone(FOOTBALL_MATCH)],
    deliveries: legacy.deliveries,
    customers: legacy.customers,
    workers: [
      migrateWorker("ceo", legacy.workers.ceo, legacy),
      migrateWorker("staff", legacy.workers.staff, legacy),
    ],
    ledger: legacy.ledger,
    loss: legacy.loss,
    availability: legacy.availability,
    cart: legacy.cart,
    reputation: legacy.reputation,
    researchUntil: legacy.researchUntil,
  };
}

/** Older snapshots recorded the shelf a customer picked from but left its units untouched. */
function migrateCustomerBaskets(state: State): State {
  for (const customer of state.customers) {
    const origin = customer.pickedFrom;
    if (!origin) continue;
    customer.pickedFrom = undefined;
    if (customer.stage !== "advice" && customer.stage !== "checkout") continue;
    const shelf = state.furniture.find(
      (item) =>
        item.kind === customer.product && item.units > 0 && same(item, origin),
    );
    if (shelf) pickUp(customer, shelf);
    else {
      customer.station = undefined;
      customer.stage = "shopping";
    }
  }
  return stateSchema.parse(state);
}

/** Validates a stored snapshot and migrates older formats to the current one. */
export function readSnapshot(value: unknown): State {
  const { version } = z.object({ version: z.number() }).parse(value);
  if (version === FORMAT_VERSION) return stateSchema.parse(value);
  if (version === 6)
    return migrateCustomerBaskets({
      ...versionSixSchema.parse(value),
      version: FORMAT_VERSION,
    });
  if (version === 5)
    return migrateCustomerBaskets({
      ...versionFiveSchema.parse(value),
      version: FORMAT_VERSION,
      pendingWages: 0,
    });
  return migrateCustomerBaskets(migrateLegacy(legacySchema.parse(value)));
}
