import { z } from "zod";

export const DAY = 1440;
export const WEEK = 7 * DAY;
export const BASE_PRODUCTS = ["chips", "sneakers"] as const;
export type BaseProduct = (typeof BASE_PRODUCTS)[number];
export const GRADES = ["green", "blue", "yellow", "red"] as const;
export type Grade = (typeof GRADES)[number];
export const QUALITY = {
  green: {
    label: "Basis",
    colorName: "Grün",
    color: "#83c69a",
    priceFactor: 0.72,
    reputation: 1,
  },
  blue: {
    label: "Standard",
    colorName: "Blau",
    color: "#79b9f4",
    priceFactor: 1,
    reputation: 2,
  },
  yellow: {
    label: "Gehoben",
    colorName: "Gelb",
    color: "#f0ca6c",
    priceFactor: 1.48,
    reputation: 3,
  },
  red: {
    label: "Premium",
    colorName: "Rot",
    color: "#ef8b88",
    priceFactor: 2.15,
    reputation: 4,
  },
} satisfies Record<
  Grade,
  {
    label: string;
    colorName: string;
    color: string;
    priceFactor: number;
    reputation: number;
  }
>;

export const PRODUCTS = [
  "chips-green",
  "chips",
  "chips-yellow",
  "chips-red",
  "sneakers-green",
  "sneakers",
  "sneakers-yellow",
  "sneakers-red",
] as const;
export type Product = (typeof PRODUCTS)[number];

export const PRODUCT_GROUPS = ["snacks", "shoes"] as const;
export type ProductGroup = (typeof PRODUCT_GROUPS)[number];
export const PRODUCT_GROUP_NAMES: Record<ProductGroup, string> = {
  snacks: "Snacks",
  shoes: "Schuhe",
};

const baseCatalog = {
  chips: {
    name: "Chips",
    groupId: "snacks" as const,
    market: 150,
    cost: 70,
    transportUnits: 20,
    shelfUnits: 30,
  },
  sneakers: {
    name: "Sneaker",
    groupId: "shoes" as const,
    market: 4500,
    cost: 2200,
    transportUnits: 8,
    shelfUnits: 10,
  },
};

export function productRecord<T>(
  make: (product: Product) => T,
): Record<Product, T> {
  return Object.fromEntries(PRODUCTS.map((id) => [id, make(id)])) as Record<
    Product,
    T
  >;
}

export const CATALOG = productRecord((id) => {
  const [base, grade = "blue"] = id.split("-") as [BaseProduct, Grade?];
  const item = baseCatalog[base];
  const scale = QUALITY[grade].priceFactor;
  const market = Math.round(item.market * scale);
  return {
    ...item,
    group: PRODUCT_GROUP_NAMES[item.groupId],
    base,
    grade,
    market,
    price: market,
    cost: Math.round(item.cost * scale),
  };
});

export const CUSTOMER_GROUPS = [
  "students",
  "trades",
  "business",
  "seniors",
  "parents",
  "premium",
  "tourists",
] as const;
export type CustomerGroup = (typeof CUSTOMER_GROUPS)[number];
export const GROUP_LABELS: Record<CustomerGroup, string> = {
  students: "Studierende",
  trades: "Handwerker",
  business: "Geschäftsleute",
  seniors: "Senioren",
  parents: "Eltern",
  premium: "Premiumkundschaft",
  tourists: "Touristen",
};

export const FORMAT_VERSION = 7;

export const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positive = count.min(1);
const timeOfDay = count.max(DAY);
const product = z.enum(PRODUCTS);
const segment = z.enum(CUSTOMER_GROUPS);
const roles = z.enum(["auto", "checkout", "advice", "stock"]);
export type Role = z.infer<typeof roles>;
const point = z.object({ x: count, y: count });
export type Point = z.infer<typeof point>;

const layout = z.object({
  width: positive.max(64),
  height: positive.max(64),
  entrance: point,
  dock: point,
  backroom: point,
  // Preferred row of the doorway in the wall between stockroom column 0 and the sales floor.
  doorRow: count,
});
export type Layout = z.infer<typeof layout>;

const schedule = z
  .object({
    open: timeOfDay,
    close: timeOfDay,
    start: timeOfDay,
    end: timeOfDay,
  })
  .refine(({ open, close, start, end }) => open <= close && start <= end);
export type Schedule = z.infer<typeof schedule>;
export const fixtures = ["checkout", "advice", ...PRODUCTS] as const;
export type Fixture = (typeof fixtures)[number];
export function isProduct(value: Fixture): value is Product {
  return value !== "checkout" && value !== "advice";
}
// Shelf units live only on their fixture. Counters and advice places always hold 0.
export const directions = ["east", "south", "west", "north"] as const;
export type Direction = (typeof directions)[number];
const furniture = point.extend({
  kind: z.enum(fixtures),
  units: count,
  facing: z.enum(directions).optional(),
});
export type Furniture = z.infer<typeof furniture>;
// Unpacked backroom goods. Shelf, carried and boxed units are stored at their own location.
const stock = z.object({ backroom: count, value: count, price: positive });
const delivery = z.object({
  id: positive,
  product,
  units: positive,
  cost: positive,
  arrival: count,
  stage: z.enum(["ordered", "dock", "carried", "packed"]),
});
const demandEvent = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    products: z.array(z.enum(BASE_PRODUCTS)).min(1),
    start: count,
    end: count,
    demandPercent: positive.max(1000),
  })
  .refine(({ start, end }) => start < end);
export type DemandEvent = z.infer<typeof demandEvent>;
const reasons = [
  "assortment",
  "quality",
  "soldOut",
  "backroom",
  "price",
  "advice",
  "checkout",
] as const;
export type LossReason = (typeof reasons)[number];
const customer = z.object({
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
  // The customer carries one unpaid unit from this shelf.
  pickedFrom: point.optional(),
});

export const STEP_ACTIONS = [
  "pickUpCarton",
  "storeCarton",
  "unpack",
  "takeGoods",
  "fillShelf",
  "returnGoods",
  "serve",
  "advise",
] as const;
export type StepAction = (typeof STEP_ACTIONS)[number];
// One work step: walk to `at`, work there for `minutes`, then perform `action`.
const step = z.object({
  at: point,
  minutes: count,
  action: z.enum(STEP_ACTIONS),
});
export type Step = z.infer<typeof step>;
const steps = z.array(step).min(1);
const work = z.discriminatedUnion("kind", [
  z.object({
    kind: z.enum(["receive", "unpack"]),
    delivery: positive,
    steps,
  }),
  z.object({
    kind: z.literal("refill"),
    product,
    shelf: point,
    carried: count,
    steps,
  }),
  z.object({
    kind: z.enum(["checkout", "advise"]),
    customer: positive,
    station: point,
    steps,
  }),
]);
export type Work = z.infer<typeof work>;
export const WORKER_STATUSES = [
  "offDuty",
  "ready",
  "working",
  "waiting",
  "deferred",
] as const;
export type WorkerStatus = (typeof WORKER_STATUSES)[number];
const worker = z.object({
  id: z.string().min(1),
  // The CEO works whenever the clock runs. Employees work their scheduled shift for wages.
  kind: z.enum(["ceo", "employee"]),
  name: z.string().min(1),
  point,
  role: roles,
  speed: positive,
  advice: positive,
  task: work.nullable(),
  requestedRefill: point.optional(),
  impeded: count,
  status: z.enum(WORKER_STATUSES),
});
export type Worker = z.infer<typeof worker>;
export type WorkerId = Worker["id"];
const entries = z.object({
  tick: count,
  kind: z.enum(["purchase", "sales", "cogs", "wages", "build", "research"]),
  cents: positive,
  product: product.optional(),
  units: positive.optional(),
  segment: segment.optional(),
});
const period = z
  .object({ from: count, to: count })
  .refine(({ from, to }) => from < to);
const availability = z.object({
  saleable: z.array(period),
  soldOut: z.array(period),
});
const emptyStock = (id: Product) => ({
  backroom: 0,
  value: 0,
  price: CATALOG[id].price,
});
const emptyAvailability = () => ({ saleable: [], soldOut: [] });
const reputation = z.object({
  snacks: z.record(segment, count.max(100)),
  shoes: z.record(segment, count.max(100)),
});
const emptyReputation = (): z.infer<typeof reputation> => ({
  snacks: {},
  shoes: {},
});
const numericKey = z.string().regex(/^(0|[1-9]\d*)$/);

function inside(area: Layout, p: Point): boolean {
  return p.x < area.width && p.y < area.height;
}

const snapshotFields = z.object({
  tick: count,
  seed: count.min(1).max(0xffffffff),
  nextId: positive,
  paused: z.boolean(),
  funds: count.or(z.number().int().negative().min(Number.MIN_SAFE_INTEGER)),
  pendingWages: count,
  layout,
  inventory: z.object(productRecord(() => stock)),
  furniture: z.array(furniture),
  weeks: z.record(numericKey, z.record(numericKey, schedule)),
  exceptions: z.record(numericKey, schedule),
  events: z.array(demandEvent),
  deliveries: z.array(delivery),
  customers: z.array(customer),
  workers: z.array(worker).min(1),
  ledger: z.array(entries),
  loss: z.array(
    z.object({
      tick: count,
      product,
      reason: z.enum(reasons),
      segment: segment.optional(),
    }),
  ),
  availability: z.object(productRecord(() => availability)),
  cart: z.object(productRecord(() => count.max(999))),
  reputation,
  researchUntil: count.nullable(),
});

export const stateSchema = snapshotFields
  .extend({ version: z.literal(FORMAT_VERSION) })
  .superRefine((state, context) => {
    const points = [
      state.layout.entrance,
      state.layout.dock,
      state.layout.backroom,
      ...state.furniture,
      ...state.customers.map((item) => item.point),
      ...state.workers.flatMap((item) => [
        item.point,
        ...(item.task?.steps.map((entry) => entry.at) ?? []),
      ]),
    ];
    if (points.some((p) => !inside(state.layout, p)))
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Position outside the store layout",
      });
    const ids = state.workers.map((item) => item.id);
    if (new Set(ids).size !== ids.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Worker ids must be unique",
      });
    if (state.workers.filter((item) => item.kind === "ceo").length !== 1)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Exactly one CEO is required",
      });
  });
export const versionFiveSchema = snapshotFields
  .omit({ pendingWages: true })
  .extend({ version: z.literal(5) });

export const versionSixSchema = snapshotFields.extend({
  version: z.literal(6),
});

export type State = z.infer<typeof stateSchema>;
export type Customer = z.infer<typeof customer>;
export type Delivery = z.infer<typeof delivery>;
export type Entry = z.infer<typeof entries>;

export const DEFAULT_LAYOUT: Layout = {
  width: 10,
  height: 8,
  entrance: { x: 8, y: 7 },
  dock: { x: 0, y: 2 },
  backroom: { x: 0, y: 0 },
  doorRow: 3,
};
export const DEFAULT_HOURS: Schedule = {
  open: 600,
  close: 1080,
  start: 600,
  end: 840,
};
export const CLOSED: Schedule = { open: 0, close: 0, start: 0, end: 0 };
// The announced football match on the first Saturday raises demand for chips.
export const FOOTBALL_MATCH: DemandEvent = {
  id: "football-week-1",
  name: "Fußballspiel",
  products: ["chips"],
  start: 5 * DAY + 840,
  end: 5 * DAY + 1080,
  demandPercent: 200,
};
export const FURNITURE_COST = {
  checkout: 6500,
  advice: 4000,
  ...productRecord(() => 2500),
};
export const WAGE_PER_MINUTE = 25;
export const RESEARCH_COST = 12000;
export const RESEARCH_TIME = 2 * DAY;

export function createState(seed = 81233): State {
  return {
    version: FORMAT_VERSION,
    tick: 540,
    seed,
    nextId: 1,
    paused: true,
    funds: 200000,
    pendingWages: 0,
    layout: structuredClone(DEFAULT_LAYOUT),
    inventory: {
      ...productRecord(emptyStock),
      chips: { backroom: 0, price: 150, value: 24 * 70 },
      sneakers: { backroom: 0, price: 4500, value: 8 * 2200 },
    },
    furniture: [
      { x: 2, y: 2, kind: "chips", units: 24 },
      { x: 5, y: 2, kind: "sneakers", units: 8 },
      { x: 6, y: 5, kind: "checkout", units: 0 },
    ],
    weeks: {},
    exceptions: {},
    events: [structuredClone(FOOTBALL_MATCH)],
    customers: [],
    deliveries: [],
    ledger: [],
    loss: [],
    availability: productRecord(emptyAvailability),
    reputation: emptyReputation(),
    workers: [
      {
        id: "ceo",
        kind: "ceo",
        name: "CEO",
        point: { x: 5, y: 6 },
        role: "auto",
        speed: 1,
        advice: 3,
        task: null,
        impeded: 0,
        status: "ready",
      },
      {
        id: "staff",
        kind: "employee",
        name: "Mitarbeitende",
        point: { x: 7, y: 6 },
        role: "auto",
        speed: 2,
        advice: 4,
        task: null,
        impeded: 0,
        status: "offDuty",
      },
    ],
    cart: productRecord(() => 0),
    researchUntil: null,
  };
}

export function workerById(state: State, id: WorkerId): Worker | undefined {
  return state.workers.find((item) => item.id === id);
}

export function random(state: State): number {
  let n = state.seed;
  n ^= n << 13;
  n ^= n >>> 17;
  n ^= n << 5;
  state.seed = n >>> 0;
  return state.seed / 0x100000000;
}
