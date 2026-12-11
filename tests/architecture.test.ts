import assert from "node:assert/strict";
import test from "node:test";
import {
  featuredEvent,
  demandMultiplier,
  maxDemandMultiplier,
  weightedMinutes,
} from "../src/calendar.ts";
import { placeFurniture } from "../src/construction.ts";
import { inRefillTransit, shelfUnits } from "../src/inventory.ts";
import { openJobs } from "../src/jobs.ts";
import { neighbors, path, storageDoor } from "../src/layout.ts";
import { totalsFor } from "../src/ledger.ts";
import { readSnapshot } from "../src/migrations.ts";
import { createState, DAY, FOOTBALL_MATCH, PRODUCTS } from "../src/model.ts";
import type { Product, State, Worker } from "../src/model.ts";
import { actorsAt } from "../src/motion.ts";
import { advance } from "../src/simulation.ts";
import { requestRefill, setRole, statusLabel } from "../src/staff.ts";
import { STOCKROOM_CAPACITY } from "../src/stockroom.ts";
import { ceo, legacySnapshot, staff } from "./helpers.ts";

const nobody = { customerArrival() {} };

function running(tick: number): State {
  const state = createState();
  state.paused = false;
  state.tick = tick;
  return state;
}

function employee(id: string, point: { x: number; y: number }): Worker {
  return {
    id,
    kind: "employee",
    name: `Aushilfe ${id}`,
    point,
    role: "auto",
    speed: 1,
    advice: 4,
    task: null,
    impeded: 0,
    status: "offDuty",
  };
}

/** Every unit of a product, wherever it is: shelves, backroom, hands and cartons. */
function unitsEverywhere(state: State, product: Product): number {
  return (
    shelfUnits(state, product) +
    state.inventory[product].backroom +
    inRefillTransit(state, product) +
    state.deliveries
      .filter((delivery) => delivery.product === product)
      .reduce((sum, delivery) => sum + delivery.units, 0)
  );
}

test("a format-4 save taken mid-task migrates each task into steps and continues without losing goods", () => {
  const legacy = legacySnapshot(4);
  legacy.tick = 700;
  legacy.paused = false;
  legacy.inventory.chips = {
    shelf: 4,
    backroom: 10,
    value: 34 * 70,
    price: 150,
  };
  legacy.furniture[0].units = 4;
  legacy.deliveries.push({
    id: 7,
    product: "chips",
    units: 20,
    cost: 70,
    arrival: 600,
    stage: "dock",
  });
  legacy.nextId = 8;
  legacy.workers.ceo.task = {
    kind: "refill",
    product: "chips",
    target: { x: 2, y: 1 },
    shelf: { x: 2, y: 2 },
    remaining: 2,
    carried: 20,
  };
  legacy.workers.ceo.status = "Regal nachfüllen";
  legacy.workers.staff.task = {
    kind: "receive",
    id: 7,
    target: { x: 0, y: 2 },
    remaining: 1,
  };
  legacy.workers.staff.point = { x: 0, y: 2 };
  legacy.workers.staff.status = "Wartet auf freien Weg";
  const before = 4 + 10 + 20 + 20;
  const state = readSnapshot(legacy);
  assert.equal(state.version, 6);
  assert.deepEqual(state.layout.entrance, { x: 8, y: 7 });
  assert.deepEqual(state.events, [FOOTBALL_MATCH]);
  assert.deepEqual(ceo(state).task, {
    kind: "refill",
    product: "chips",
    shelf: { x: 2, y: 2 },
    carried: 20,
    steps: [{ at: { x: 2, y: 1 }, minutes: 2, action: "fillShelf" }],
  });
  assert.equal(ceo(state).status, "working");
  assert.deepEqual(staff(state).task, {
    kind: "receive",
    delivery: 7,
    steps: [
      { at: { x: 0, y: 2 }, minutes: 1, action: "pickUpCarton" },
      { at: { x: 0, y: 0 }, minutes: 1, action: "storeCarton" },
    ],
  });
  assert.equal(staff(state).status, "waiting");
  assert.equal(unitsEverywhere(state, "chips"), before);
  for (let minute = 0; minute < 120; minute++) {
    advance(state, 1, nobody);
    assert.equal(unitsEverywhere(state, "chips"), before);
  }
  assert.equal(state.deliveries.length, 0);
  assert.equal(shelfUnits(state, "chips"), 30);
});

test("older task variants migrate to their remaining steps or are released", () => {
  const legacy = legacySnapshot(4);
  legacy.deliveries.push({
    id: 3,
    product: "chips",
    units: 20,
    cost: 70,
    arrival: 0,
    stage: "carried",
  });
  legacy.workers.ceo.task = {
    kind: "receive",
    id: 3,
    target: { x: 0, y: 0 },
    remaining: 1,
  };
  legacy.workers.staff.task = {
    kind: "refill",
    product: "chips",
    target: { x: 0, y: 0 },
    shelf: { x: 2, y: 2 },
    remaining: 1,
    carried: 5,
    returning: true,
  };
  legacy.workers.staff.status = "Auftrag zurückgestellt · Zugang belegt";
  let state = readSnapshot(legacy);
  assert.deepEqual(ceo(state).task?.steps, [
    { at: { x: 0, y: 0 }, minutes: 1, action: "storeCarton" },
  ]);
  assert.equal(staff(state).task?.steps[0].action, "returnGoods");
  assert.equal(staff(state).status, "deferred");

  legacy.workers.ceo.task = {
    kind: "refill",
    product: "chips",
    target: { x: 0, y: 0 },
    shelf: { x: 2, y: 2 },
    remaining: 1,
  };
  legacy.workers.ceo.status = "Bereit";
  legacy.workers.staff.task = {
    kind: "checkout",
    id: 4,
    target: { x: 5, y: 5 },
    station: { x: 6, y: 5 },
    remaining: 2,
  };
  legacy.workers.staff.status = "Kassieren";
  state = readSnapshot(legacy);
  assert.equal(ceo(state).task?.steps[0].action, "takeGoods");
  assert.equal(ceo(state).status, "working");
  assert.deepEqual(staff(state).task, {
    kind: "checkout",
    customer: 4,
    station: { x: 6, y: 5 },
    steps: [{ at: { x: 5, y: 5 }, minutes: 2, action: "serve" }],
  });

  // Tasks without a physical shelf or station are released, like in format 1.
  legacy.workers.ceo.task = {
    kind: "refill",
    product: "chips",
    target: { x: 0, y: 0 },
    remaining: 1,
  };
  legacy.workers.staff.task = {
    kind: "advise",
    id: 4,
    target: { x: 5, y: 4 },
    remaining: 2,
  };
  state = readSnapshot(legacy);
  assert.equal(ceo(state).task, null);
  assert.equal(staff(state).task, null);
  assert.equal(staff(state).status, "ready");
  assert.equal(readSnapshot({ ...legacy, workers: legacy.workers }).version, 6);
});

test("the current format rejects positions outside the layout, duplicate workers and a missing CEO", () => {
  const state = createState();
  assert.deepEqual(readSnapshot(structuredClone(state)), state);
  const outside = structuredClone(state);
  outside.furniture.push({ x: 10, y: 0, kind: "checkout", units: 0 });
  assert.throws(() => readSnapshot(outside), /outside the store layout/);
  const twice = structuredClone(state);
  twice.workers.push(structuredClone(twice.workers[1]));
  assert.throws(() => readSnapshot(twice), /unique/);
  const headless = structuredClone(state);
  headless.workers = headless.workers.filter((item) => item.kind !== "ceo");
  assert.throws(() => readSnapshot(headless), /CEO/);
});

test("a larger store layout moves its entrance, bounds and stockroom doorway", () => {
  const state = createState();
  state.layout = {
    width: 14,
    height: 10,
    entrance: { x: 12, y: 9 },
    dock: { x: 0, y: 4 },
    backroom: { x: 0, y: 0 },
    doorRow: 6,
  };
  assert.equal(storageDoor(state.layout, []), 6);
  assert.equal(
    storageDoor(state.layout, [
      { x: 1, y: 6 },
      { x: 1, y: 7 },
    ]),
    8,
  );
  assert.equal(neighbors(state.layout, { x: 13, y: 9 }).length, 2);
  assert.equal(
    path(state.layout, { x: 12, y: 9 }, { x: 0, y: 0 }, [])?.at(-1)?.x,
    0,
  );
  state.paused = false;
  state.tick = 630;
  advance(state, 1);
  assert.deepEqual(readSnapshot(structuredClone(state)), state);
  state.customers.push({
    id: state.nextId++,
    point: { x: 12, y: 9 },
    product: "chips",
    budget: 500,
    willingness: 500,
    needsAdvice: false,
    stage: "shopping",
    deadline: state.tick + 60,
  });
  advance(state, 40, nobody);
  assert.equal(
    state.ledger.filter((entry) => entry.kind === "sales").length,
    1,
  );
});

test("several employees claim different customers and each paid minute is booked", () => {
  const state = running(700);
  state.furniture.push({ x: 8, y: 2, kind: "checkout", units: 0 });
  state.workers.push(employee("staff-2", { x: 3, y: 6 }));
  ceo(state).point = { x: 1, y: 5 };
  setRole(state, "ceo", "stock");
  for (const point of [
    { x: 9, y: 2 },
    { x: 7, y: 5 },
  ])
    state.customers.push({
      id: state.nextId++,
      point,
      product: "chips",
      budget: 500,
      willingness: 500,
      needsAdvice: false,
      stage: "checkout",
      deadline: state.tick + 60,
    });
  advance(state, 1, nobody);
  const served = state.workers.flatMap(({ task }) =>
    task?.kind === "checkout" ? [task.customer] : [],
  );
  assert.equal(served.length, 2);
  assert.equal(new Set(served).size, 2);
  assert.equal(ceo(state).task, null);
  assert.equal(totalsFor(state, 701, 702).wages, 0);
  assert.equal(state.pendingWages, 50);
  assert.equal(actorsAt(state).get("staff-2")?.label, "Aushilfe staff-2");
  advance(state, 30, nobody);
  assert.equal(
    state.ledger.filter((entry) => entry.kind === "sales").length,
    2,
  );
});

test("the job board lists customers before goods and hides deliveries without stockroom space", () => {
  const state = running(700);
  state.inventory.chips.backroom = 10;
  state.furniture[0].units = 0;
  state.customers.push(
    {
      id: 1,
      point: { x: 7, y: 5 },
      product: "chips",
      budget: 500,
      willingness: 500,
      needsAdvice: false,
      stage: "checkout",
      deadline: 800,
    },
    {
      id: 2,
      point: { x: 5, y: 3 },
      product: "sneakers",
      budget: 6000,
      willingness: 6000,
      needsAdvice: true,
      stage: "advice",
      deadline: 800,
    },
  );
  state.deliveries.push(
    { id: 3, product: "chips", units: 20, cost: 70, arrival: 0, stage: "dock" },
    {
      id: 4,
      product: "chips",
      units: 20,
      cost: 70,
      arrival: 0,
      stage: "packed",
    },
  );
  assert.deepEqual(
    [...openJobs(state)].map((job) => job.kind),
    ["checkout", "advise", "unpack", "receive", "refill"],
  );
  state.inventory.chips.backroom = STOCKROOM_CAPACITY * 20;
  assert.deepEqual(
    [...openJobs(state)].map((job) => job.kind),
    ["checkout", "advise", "unpack", "refill"],
  );
});

test("a direct refill waits while a colleague works in the stockroom", () => {
  const state = running(700);
  state.inventory.chips.backroom = 10;
  state.inventory.sneakers.backroom = 8;
  state.furniture[0].units = 0;
  state.furniture[1].units = 0;
  const colleague = staff(state);
  colleague.status = "ready";
  colleague.point = { x: 0, y: 0 };
  colleague.task = {
    kind: "refill",
    product: "chips",
    shelf: { x: 2, y: 2 },
    carried: 0,
    steps: [{ at: { x: 0, y: 0 }, minutes: 5, action: "takeGoods" }],
  };
  assert.match(requestRefill(state, "ceo", { x: 2, y: 2 })!, /andere Person/);
  assert.equal(requestRefill(state, "ceo", { x: 5, y: 2 }), undefined);
  assert.match(requestRefill(state, "nobody", { x: 5, y: 2 })!, /Person/);
  advance(state, 1, nobody);
  assert.equal(ceo(state).task, null);
  assert.deepEqual(ceo(state).requestedRefill, { x: 5, y: 2 });
  advance(state, 10, nobody);
  assert.equal(ceo(state).task?.kind, "refill");
  assert.match(requestRefill(state, "ceo", { x: 5, y: 2 })!, /dieser Person/);
});

test("goods carried to a shelf that is gone go back to the stockroom", () => {
  const state = running(900);
  const worker = ceo(state);
  setRole(state, "ceo", "checkout");
  worker.point = { x: 1, y: 3 };
  worker.task = {
    kind: "refill",
    product: "chips",
    shelf: { x: 9, y: 0 },
    carried: 5,
    steps: [{ at: { x: 1, y: 3 }, minutes: 1, action: "fillShelf" }],
  };
  advance(state, 1, nobody);
  assert.equal(worker.task?.steps[0].action, "returnGoods");
  assert.equal(inRefillTransit(state, "chips"), 5);
  advance(state, 10, nobody);
  assert.equal(worker.task, null);
  assert.equal(state.inventory.chips.backroom, 5);
});

test("a picked-up carton is shown as carried and a moved delivery ends the pick-up", () => {
  const state = running(900);
  setRole(state, "ceo", "checkout");
  state.deliveries.push({
    id: 5,
    product: "chips",
    units: 20,
    cost: 70,
    arrival: 0,
    stage: "carried",
  });
  const worker = ceo(state);
  worker.point = { x: 0, y: 2 };
  worker.task = {
    kind: "receive",
    delivery: 5,
    steps: [
      { at: { x: 0, y: 2 }, minutes: 1, action: "pickUpCarton" },
      { at: { x: 0, y: 0 }, minutes: 1, action: "storeCarton" },
    ],
  };
  assert.equal(actorsAt(state).get("ceo")?.carrying, true);
  advance(state, 1, nobody);
  assert.equal(worker.task, null);
});

test("service tasks end when the customer or the checkout position no longer matches", () => {
  const state = running(900);
  const worker = ceo(state);
  worker.point = { x: 3, y: 5 };
  worker.task = {
    kind: "checkout",
    customer: 99,
    station: { x: 6, y: 5 },
    steps: [{ at: { x: 4, y: 4 }, minutes: 2, action: "serve" }],
  };
  advance(state, 1, nobody);
  assert.equal(worker.task, null);
  worker.task = {
    kind: "advise",
    customer: 99,
    station: { x: 5, y: 3 },
    steps: [{ at: { x: 5, y: 4 }, minutes: 2, action: "advise" }],
  };
  advance(state, 1, nobody);
  assert.equal(worker.task, null);
});

test("status values are stored as codes and only translated for the interface", () => {
  const worker = ceo(createState());
  const labels = (["offDuty", "ready", "waiting", "deferred"] as const).map(
    (status) => statusLabel({ ...worker, status }),
  );
  assert.deepEqual(labels, [
    "Außer Dienst",
    "Bereit",
    "Wartet auf freien Weg",
    "Auftrag zurückgestellt · Zugang belegt",
  ]);
  assert.equal(statusLabel({ ...worker, status: "working" }), "Bereit");
  assert.equal(
    statusLabel({
      ...worker,
      status: "working",
      task: {
        kind: "unpack",
        delivery: 1,
        steps: [{ at: { x: 0, y: 0 }, minutes: 1, action: "unpack" }],
      },
    }),
    "Ware auspacken",
  );
});

test("overlapping demand events apply the strongest effect per article", () => {
  const state = createState();
  state.events.push({
    id: "festival",
    name: "Stadtfest",
    products: ["chips", "sneakers"],
    start: FOOTBALL_MATCH.start + 60,
    end: FOOTBALL_MATCH.end + 60,
    demandPercent: 150,
  });
  const start = FOOTBALL_MATCH.start;
  assert.equal(demandMultiplier(state, "chips", start + 90), 2);
  assert.equal(demandMultiplier(state, "sneakers", start + 90), 1.5);
  assert.equal(demandMultiplier(state, "chips", FOOTBALL_MATCH.end), 1.5);
  assert.equal(maxDemandMultiplier(state), 2);
  assert.deepEqual(
    weightedMinutes(state, "chips", start - 60, FOOTBALL_MATCH.end + 120),
    { weighted: 60 + 240 * 2 + 60 * 1.5 + 60, eventMinutes: 300 },
  );
  assert.deepEqual(weightedMinutes(state, "chips", start, start), {
    weighted: 0,
    eventMinutes: 0,
  });
  state.events = [];
  assert.equal(maxDemandMultiplier(state), 1);
  assert.equal(featuredEvent(state), undefined);
});

test("the featured event moves from upcoming to running to ended", () => {
  const state = createState();
  assert.equal(featuredEvent(state)?.phase, "upcoming");
  state.tick = FOOTBALL_MATCH.start;
  assert.equal(featuredEvent(state)?.phase, "running");
  state.tick = FOOTBALL_MATCH.end;
  assert.equal(featuredEvent(state)?.phase, "ended");
});

test("without calendar events customers still arrive at the normal rate", () => {
  const state = running(600);
  state.events = [];
  advance(state, DAY / 3);
  assert.ok(state.ledger.some((entry) => entry.kind === "sales"));
  for (const product of PRODUCTS)
    assert.ok(state.inventory[product].backroom >= 0);
});

test("construction needs a paused clock and enough budget", () => {
  const state = createState();
  state.funds = 100;
  assert.match(placeFurniture(state, "chips", { x: 4, y: 4 })!, /Budget/);
  assert.equal(state.furniture.length, 3);
});

test("a stored carton returns to the dock when the stockroom filled up meanwhile", () => {
  const state = running(900);
  setRole(state, "ceo", "checkout");
  state.inventory.chips.backroom = STOCKROOM_CAPACITY * 20;
  state.deliveries.push({
    id: 5,
    product: "sneakers",
    units: 8,
    cost: 2200,
    arrival: 0,
    stage: "carried",
  });
  const worker = ceo(state);
  worker.point = { x: 0, y: 0 };
  worker.task = {
    kind: "receive",
    delivery: 5,
    steps: [{ at: { x: 0, y: 0 }, minutes: 1, action: "storeCarton" }],
  };
  advance(state, 1, nobody);
  assert.equal(worker.task, null);
  assert.equal(state.deliveries[0].stage, "dock");
  assert.equal(state.inventory.sneakers.value, 8 * 2200);
  worker.task = {
    kind: "unpack",
    delivery: 42,
    steps: [{ at: { x: 0, y: 0 }, minutes: 1, action: "unpack" }],
  };
  advance(state, 1, nobody);
  assert.equal(worker.task, null);
});

test("idle workers leave the customer's checkout spot and a new shift avoids occupied tiles", () => {
  const state = running(599);
  const worker = ceo(state);
  worker.point = { x: 7, y: 5 };
  const employee = staff(state);
  employee.point = { x: 5, y: 6 };
  state.customers.push({
    id: state.nextId++,
    point: { x: 5, y: 6 },
    product: "chips",
    budget: 0,
    willingness: 0,
    needsAdvice: false,
    stage: "advice",
    deadline: 700,
  });
  setRole(state, "ceo", "stock");
  setRole(state, "staff", "stock");
  advance(state, 1, nobody);
  assert.notDeepEqual(worker.point, { x: 7, y: 5 });
  assert.notDeepEqual(employee.point, { x: 5, y: 6 });
  assert.equal(employee.status, "ready");
});
