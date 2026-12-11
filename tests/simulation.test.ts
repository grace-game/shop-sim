import assert from "node:assert/strict";
import test from "node:test";
import {
  CATALOG,
  createState,
  DAY,
  DEFAULT_HOURS,
  DEFAULT_LAYOUT,
  FOOTBALL_MATCH,
  WEEK,
} from "../src/model.ts";
import type { Customer, Product, State } from "../src/model.ts";
import { checkoutPositions, path } from "../src/layout.ts";
import { demandMultiplier } from "../src/calendar.ts";
import {
  moveFurniture,
  placeFurniture,
  rotateFurniture,
} from "../src/construction.ts";
import {
  inCustomerBaskets,
  setPrice,
  shelfCapacity,
  shelfUnits,
  unitCost,
  valuedUnits,
} from "../src/inventory.ts";
import { totalsFor } from "../src/ledger.ts";
import { readSnapshot } from "../src/migrations.ts";
import {
  fillFromSales,
  order,
  orderTotal,
  recentSold,
  setCart,
  soldOutMinutes,
} from "../src/ordering.ts";
import {
  beginResearch,
  fillFromForecast,
  forecast,
  researched,
} from "../src/research.ts";
import { editSchedule, isOpen, scheduleFor } from "../src/schedule.ts";
import { advance } from "../src/simulation.ts";
import { requestRefill, setRole, statusLabel } from "../src/staff.ts";
import { ceo, legacySnapshot, setShelf, staff } from "./helpers.ts";

const EVENT = FOOTBALL_MATCH;
const ENTRANCE = DEFAULT_LAYOUT.entrance;

const nobody = { customerArrival: () => {} };

function customer(
  state: State,
  product: Product = "chips",
  overrides: Partial<Customer> = {},
): void {
  state.customers.push({
    id: state.nextId++,
    product,
    point: { ...ENTRANCE },
    budget: 6000,
    willingness: 6000,
    needsAdvice: false,
    stage: "shopping",
    deadline: state.tick + 60,
    ...overrides,
  });
}

function running(): State {
  const state = createState();
  state.paused = false;
  return state;
}

test("the first week connects event demand, paid order, delivery, staffing and reporting", () => {
  function run(planned: boolean) {
    const state = running();
    const arrivals = {
      customerArrival: (s: State) => {
        const day = Math.floor(s.tick / DAY);
        const local = s.tick % DAY;
        if (
          (day < 5 && [610, 645, 680, 715].includes(local)) ||
          (day === 4 && [745, 775, 805].includes(local))
        )
          customer(s);
        if (
          demandMultiplier(s, "chips", s.tick) > 1 &&
          (s.tick - EVENT.start) % 25 === 0 &&
          s.tick < EVENT.start + 200
        )
          customer(s);
      },
    };
    const thursday = 3 * DAY + 720;
    advance(state, thursday - state.tick, arrivals);
    if (planned) {
      setCart(state, "chips", 1);
      assert.equal(order(state), undefined);
      assert.equal(state.deliveries[0].arrival, 4 * DAY + 720);
      assert.equal(
        editSchedule(state, 5, { ...DEFAULT_HOURS, end: 1080 }, true),
        undefined,
      );
    }
    advance(state, EVENT.start - state.tick - 1, arrivals);
    assert.equal(
      shelfUnits(state, "chips") + state.inventory.chips.backroom,
      planned ? 21 : 1,
    );
    advance(state, WEEK - state.tick, arrivals);
    return state;
  }

  const planned = run(true);
  const control = run(false);
  const totals = (s: State) => totalsFor(s, 0, WEEK);
  const eventSales = (s: State) => totalsFor(s, EVENT.start, EVENT.end);
  assert.equal(eventSales(planned).sales, 1200);
  assert.equal(eventSales(control).sales, 150);
  assert.equal(
    control.loss.filter(
      (loss) => loss.tick >= EVENT.start && loss.reason === "soldOut",
    ).length,
    7,
  );
  assert.equal(totals(planned).purchase, 1400);
  assert.equal(totals(planned).wages - totals(control).wages, 6000);
  assert.equal(
    eventSales(planned).sales -
      eventSales(planned).cogs -
      eventSales(control).sales +
      eventSales(control).cogs,
    560,
  );
});

test("delivery stages, weighted inventory value and one sale preserve value and cash", () => {
  const state = running();
  setShelf(state, "chips", 30);
  state.inventory.chips = { backroom: 0, value: 2100, price: 150 };
  assert.equal(order(state), "Der Warenkorb ist leer.");
  assert.equal(setCart(state, "chips", -1), false);
  assert.equal(setCart(state, "chips", 1), true);
  assert.equal(orderTotal(state), 1400);
  assert.equal(order(state), undefined);
  const delivery = state.deliveries[0];
  delivery.cost = 110; // Legacy receipt in units at a different historical price.
  delivery.units = 10;
  state.ledger[0].cents = 1100;
  state.ledger[0].units = 10;
  state.funds += 300;
  advance(state, DAY, nobody);
  assert.equal(delivery.stage, "dock");
  assert.equal(state.inventory.chips.backroom, 0);
  advance(state, 40, nobody);
  assert.equal(state.deliveries.length, 0);
  assert.equal(state.inventory.chips.backroom, 10);
  assert.equal(unitCost(state, "chips"), 80);
  customer(state);
  advance(state, 32, nobody);
  assert.equal(shelfUnits(state, "chips") + state.inventory.chips.backroom, 39);
  assert.equal(state.inventory.chips.value, 3120);
  assert.equal(
    state.ledger.filter((entry) => entry.kind === "sales").length,
    1,
  );
  assert.equal(
    state.ledger.filter((entry) => entry.kind === "cogs")[0].cents,
    80,
  );
  const totals = totalsFor(state, 0, state.tick + 1);
  assert.equal(totals.cash, state.funds - 200000);
  assert.equal(totals.result, 150 - 80 - totals.wages);
});

test("24-hour copy includes exact boundary, ignores earlier sales, and reports sold-out minutes", () => {
  const state = running();
  state.tick = 3 * DAY + 900;
  state.ledger = [
    {
      tick: state.tick - DAY - 1,
      kind: "sales",
      cents: 150,
      product: "chips",
      units: 1,
    },
    {
      tick: state.tick - DAY,
      kind: "sales",
      cents: 150,
      product: "chips",
      units: 1,
    },
    {
      tick: 3 * DAY + 660,
      kind: "sales",
      cents: 300,
      product: "chips",
      units: 2,
    },
  ];
  state.availability.chips.soldOut = [{ from: 3 * DAY + 660, to: state.tick }];
  assert.equal(recentSold(state, "chips"), 3);
  assert.equal(soldOutMinutes(state, "chips"), 240);
  fillFromSales(state);
  assert.equal(state.cart.chips, 1);
  assert.equal(
    Object.values(state.cart).reduce((sum, cartons) => sum + cartons, 0),
    1,
  );
});

test("forecast unlocks after exactly 48 game hours and considers availability, event and incoming stock", () => {
  const state = running();
  assert.equal(forecast(state, "chips"), null);
  fillFromForecast(state);
  assert.equal(beginResearch(state), undefined);
  assert.equal(beginResearch(state), "Die Forschung wurde bereits gestartet.");
  advance(state, 2 * DAY - 1, nobody);
  assert.equal(researched(state), false);
  advance(state, 1, nobody);
  assert.equal(researched(state), true);
  setShelf(state, "chips", 0);
  state.inventory.chips.value = 0;
  state.tick = 3 * DAY + 660;
  state.availability.chips.saleable = [
    { from: state.tick - 100, to: state.tick },
  ];
  state.ledger.push({
    tick: state.tick - 20,
    kind: "sales",
    cents: 1500,
    product: "chips",
    units: 10,
  });
  const result = forecast(state, "chips")!;
  assert.ok(result.eventMinutes > 0);
  state.availability.chips.soldOut = [
    { from: state.tick - 200, to: state.tick - 100 },
  ];
  assert.equal(forecast(state, "chips")!.expected, result.expected);
  setCart(state, "chips", 1);
  order(state);
  assert.equal(forecast(state, "chips")!.quantity, result.quantity - 20);
  assert.equal(forecast(state, "sneakers")!.eventMinutes, 0);
  fillFromForecast(state);
  assert.equal(state.cart.chips, Math.ceil((result.quantity - 20) / 20));
});

test("future scheduling handles recurrence, single week overrides, and active/expired protection", () => {
  const state = running();
  const saturday = { open: 630, close: 1020, start: 660, end: 900 };
  assert.equal(editSchedule(state, 5, saturday, false), undefined);
  assert.deepEqual(scheduleFor(state, 12), saturday);
  assert.equal(editSchedule(state, 5, DEFAULT_HOURS, true), undefined);
  assert.deepEqual(scheduleFor(state, 5), DEFAULT_HOURS);
  assert.deepEqual(scheduleFor(state, 12), saturday);
  assert.equal(
    editSchedule(state, 1, { ...DEFAULT_HOURS, close: 400 }, true),
    "Bitte gültige Zeiten mit Start vor Ende eingeben.",
  );
  state.tick = DAY + 600;
  assert.equal(isOpen(state), true);
  assert.match(editSchedule(state, 0, DEFAULT_HOURS, false)!, /Vergangene/);
  assert.match(
    editSchedule(state, 1, { ...DEFAULT_HOURS, end: 990 }, true)!,
    /Schichten/,
  );
  assert.match(
    editSchedule(state, 1, { ...DEFAULT_HOURS, close: 990 }, false)!,
    /Öffnungszeiten/,
  );
  assert.equal(editSchedule(state, 3, DEFAULT_HOURS, false), undefined);
  state.tick = 6 * DAY + 600;
  assert.equal(isOpen(state), false);
});

test("pause allows construction without advancing; closing serves existing customer and bills overtime", () => {
  const state = running();
  assert.match(placeFurniture(state, "chips", { x: 4, y: 4 })!, /an/);
  state.paused = true;
  advance(state, 60);
  assert.equal(state.tick, 540);
  assert.match(placeFurniture(state, "chips", ENTRANCE)!, /belegt/);
  assert.equal(placeFurniture(state, "chips", { x: 4, y: 4 }), undefined);
  assert.equal(shelfCapacity(state, "chips"), 60);
  assert.equal(state.funds, 197500);
  assert.equal(
    editSchedule(state, 0, { ...DEFAULT_HOURS, end: 1080 }, true),
    undefined,
  );
  state.paused = false;
  state.tick = 1079;
  const checkout = { x: 7, y: 5 };
  customer(state, "chips", { stage: "checkout", point: checkout });
  const cashier = staff(state);
  cashier.point = { x: 5, y: 5 };
  cashier.speed = 1;
  cashier.task = {
    kind: "checkout",
    customer: state.customers[0].id,
    station: { x: 6, y: 5 },
    steps: [{ at: { x: 5, y: 5 }, minutes: 4, action: "serve" }],
  };
  const initialFunds = state.funds;
  let admitted = 0;
  advance(state, 4, {
    customerArrival: () => {
      admitted++;
    },
  });
  assert.equal(admitted, 0);
  assert.equal(isOpen(state), false);
  assert.equal(state.funds - initialFunds, 150);
  assert.equal(totalsFor(state, 1080, 1084).wages, 0);
  assert.equal(state.customers[0].stage, "exit");
  assert.equal(state.pendingWages, 100);

  const loaded = readSnapshot(structuredClone(state));
  advance(loaded, DAY - loaded.tick - 1, nobody);
  assert.equal(loaded.funds, initialFunds + 150);
  assert.equal(loaded.ledger.filter(({ kind }) => kind === "wages").length, 0);
  advance(loaded, 1, nobody);
  assert.equal(loaded.funds, initialFunds + 50);
  assert.equal(loaded.pendingWages, 0);
  assert.deepEqual(
    loaded.ledger
      .filter(({ kind }) => kind === "wages")
      .map(({ tick, cents }) => ({ tick, cents })),
    [{ tick: DAY, cents: 100 }],
  );
  advance(loaded, 1, nobody);
  assert.equal(loaded.funds, initialFunds + 50);
});

test("price, shelf availability and advice produce distinct reasons for missed sales", () => {
  function run(
    kind: "price" | "backroom" | "soldOut" | "advice" | "checkout" | "success",
  ) {
    const state = running();
    state.tick = 630;
    if (kind === "price") {
      assert.equal(setPrice(state, "sneakers", 9000), true);
      assert.equal(setPrice(state, "sneakers", 0), false);
    }
    if (kind === "backroom" || kind === "soldOut") {
      if (kind === "backroom") state.inventory.sneakers.backroom = 8;
      setShelf(state, "sneakers", 0);
      setRole(state, "ceo", "checkout");
      setRole(state, "staff", "checkout");
    }
    if (kind === "advice") {
      setRole(state, "ceo", "stock");
      setRole(state, "staff", "stock");
    }
    if (kind === "checkout") {
      setRole(state, "ceo", "advice");
      setRole(state, "staff", "advice");
    }
    customer(state, "sneakers", {
      needsAdvice: kind === "success" || kind === "advice",
    });
    advance(state, 75, nobody);
    return state;
  }
  for (const kind of [
    "price",
    "backroom",
    "soldOut",
    "advice",
    "checkout",
  ] as const) {
    assert.equal(run(kind).loss[0].reason, kind);
  }
  assert.equal(
    run("success").ledger.filter((entry) => entry.kind === "sales").length,
    1,
  );
});

test("persisting midway through a working day preserves seeded future simulation", () => {
  const state = running();
  advance(state, 227);
  const loaded = readSnapshot(structuredClone(state));
  assert.deepEqual(loaded, state);
  assert.throws(() => readSnapshot({ ...state, version: 999 }));
  assert.throws(() => readSnapshot({ ...state, funds: "unknown" }));
  advance(state, 787);
  advance(loaded, 787);
  assert.deepEqual(loaded, state);
});

test("A* can detour and reports a completely blocked destination", () => {
  const from = { x: 2, y: 2 };
  const to = { x: 4, y: 2 };
  const layout = DEFAULT_LAYOUT;
  assert.deepEqual(path(layout, from, from, []), []);
  assert.equal(path(layout, from, to, [{ x: 3, y: 2 }])?.length, 4);
  assert.equal(path(layout, from, to, [to]), null);
  const state = running();
  assert.equal(demandMultiplier(state, "chips", EVENT.start - 1), 1);
  assert.equal(demandMultiplier(state, "chips", EVENT.start), 2);
  assert.equal(demandMultiplier(state, "chips", EVENT.end), 1);
  assert.equal(demandMultiplier(state, "sneakers", EVENT.start), 1);
  state.funds = 1;
  setCart(state, "chips", 20);
  assert.match(order(state)!, /Budget/);
  assert.match(beginResearch(state)!, /Budget/);
  assert.equal(unitCost(state, "chips"), CATALOG.chips.cost);
});

test("workers give way and a blocked delivery releases its task without duplicating goods", () => {
  const state = running();
  state.tick = 630;
  const destination = { x: 4, y: 4 };
  const boss = ceo(state);
  const colleague = staff(state);
  colleague.point = destination;
  colleague.status = "ready";
  boss.point = { x: 4, y: 5 };
  // A refill for a shelf that no longer exists ends once its first step is reached.
  boss.task = {
    kind: "refill",
    product: "chips",
    shelf: { x: 9, y: 0 },
    carried: 0,
    steps: [{ at: destination, minutes: 1, action: "takeGoods" }],
  };
  advance(state, 5, nobody);
  assert.notDeepEqual(colleague.point, destination);
  assert.equal(boss.task, null);
  assert.deepEqual(boss.point, destination);

  const taskTarget = { x: 0, y: 0 };
  state.furniture.push(
    { x: 1, y: 0, kind: "checkout", units: 0 },
    { x: 0, y: 1, kind: "checkout", units: 0 },
  );
  assert.match(
    placeFurniture({ ...state, paused: true }, "chips", { x: 4, y: 3 })!,
    /Zugang blockieren/,
  );
  const delivery = {
    id: state.nextId++,
    product: "chips",
    units: 12,
    cost: 70,
    arrival: state.tick,
    stage: "carried",
  } as const;
  state.deliveries.push(delivery);
  boss.task = {
    kind: "receive",
    delivery: delivery.id,
    steps: [{ at: taskTarget, minutes: 1, action: "storeCarton" }],
  };
  // A requested role change takes effect after the carried goods are safely put back.
  setRole(state, "ceo", "checkout");
  setRole(state, "staff", "advice");
  advance(state, 8, nobody);
  assert.equal(boss.task, null);
  assert.equal(boss.status, "deferred");
  assert.match(statusLabel(boss), /zurückgestellt/);
  assert.equal(state.deliveries[0].stage, "dock");
  assert.equal(state.inventory.chips.value, 1680);
  assert.equal(state.deliveries.length, 1);
});

test("version 1 restores the old balances and releases tasks that lack a physical destination", () => {
  const legacy = legacySnapshot(1);
  legacy.workers.ceo.task = {
    kind: "refill",
    product: "chips",
    target: { x: 3, y: 2 },
    remaining: 3,
  };
  legacy.workers.staff.task = {
    kind: "unpack",
    id: 9,
    target: { x: 0, y: 0 },
    remaining: 1,
  };
  const migrated = readSnapshot(legacy);
  assert.equal(migrated.version, 7);
  assert.deepEqual(migrated.inventory.chips, {
    backroom: 0,
    value: 24 * 70,
    price: 150,
  });
  assert.equal(shelfUnits(migrated, "chips"), 24);
  assert.equal(ceo(migrated).task, null);
  assert.deepEqual(staff(migrated).task, {
    kind: "unpack",
    delivery: 9,
    steps: [{ at: { x: 0, y: 0 }, minutes: 1, action: "unpack" }],
  });
  assert.equal(staff(migrated).status, "offDuty");
});

test("each shelf trip picks up its product's carton limit and conserves the stock value through a reload", () => {
  for (const [product, limit, capacity] of [
    ["chips", 20, 30],
    ["sneakers", 8, 10],
  ] as const) {
    const state = running();
    state.tick = 900;
    state.paused = true;
    assert.equal(placeFurniture(state, product, { x: 4, y: 4 }), undefined);
    state.paused = false;
    setShelf(state, product, capacity);
    state.inventory[product] = {
      backroom: 45,
      value: (capacity + 45) * CATALOG[product].cost,
      price: CATALOG[product].price,
    };
    ceo(state).point = { x: 4, y: 5 };
    const position = ceo(state).point;
    let loaded = false;
    for (let minute = 0; minute < 40 && !loaded; minute++) {
      advance(state, 1, nobody);
      const task = ceo(state).task;
      if (task?.kind !== "refill" || !task.carried) continue;
      assert.deepEqual(ceo(state).point, { x: 0, y: 0 });
      assert.notDeepEqual(ceo(state).point, position);
      assert.equal(task.carried, limit);
      assert.equal(shelfUnits(state, product), capacity);
      assert.equal(state.inventory[product].backroom, 45 - limit);
      assert.equal(unitCost(state, product), CATALOG[product].cost);
      const restored = readSnapshot(structuredClone(state));
      setRole(restored, "ceo", "checkout");
      advance(restored, 40, nobody);
      assert.equal(shelfUnits(restored, product), capacity + limit);
      assert.equal(
        restored.furniture.find((item) => item.x === 4 && item.y === 4)?.units,
        limit,
      );
      assert.equal(
        restored.inventory[product].value,
        state.inventory[product].value,
      );
      assert.equal(ceo(restored).task, null);
      loaded = true;
    }
    assert.equal(loaded, true);
    advance(state, 90, nobody);
    assert.equal(shelfUnits(state, product), 2 * capacity);
    assert.equal(state.inventory[product].backroom, 45 - capacity);
  }
});

test("a worker that cannot reach the shelf physically brings the carton back", () => {
  const state = running();
  state.tick = 900;
  setShelf(state, "chips", 0);
  state.inventory.chips.value = 1400;
  const worker = ceo(state);
  worker.point = { x: 1, y: 2 };
  worker.role = "checkout";
  worker.impeded = 7;
  worker.task = {
    kind: "refill",
    product: "chips",
    shelf: { x: 2, y: 2 },
    carried: 20,
    steps: [{ at: { x: 2, y: 2 }, minutes: 3, action: "fillShelf" }],
  };
  advance(state, 1, nobody);
  assert.equal(worker.task?.kind, "refill");
  assert.equal(state.inventory.chips.backroom, 0);
  assert.equal(unitCost(state, "chips"), 70);
  advance(state, 12, nobody);
  assert.deepEqual(worker.point, { x: 0, y: 0 });
  assert.equal(state.inventory.chips.backroom, 20);
  assert.equal(worker.task, null);
});

test("forecast consumes inventory before arrival and only counts incoming stock when it can cover demand", () => {
  const state = running();
  state.tick = 2 * DAY + 600;
  state.researchUntil = 500;
  setShelf(state, "chips", 20);
  state.inventory.chips = { backroom: 0, value: 1400, price: 150 };
  state.availability.chips.saleable = [{ from: DAY + 600, to: DAY + 1080 }];
  state.ledger.push({
    tick: DAY + 660,
    kind: "sales",
    cents: 3000,
    product: "chips",
    units: 20,
  });
  assert.equal(forecast(state, "chips")!.quantity, 40);
  state.deliveries.push({
    id: 1,
    arrival: state.tick + DAY + 480,
    stage: "ordered",
    cost: 70,
    product: "chips",
    units: 40,
  });
  assert.equal(forecast(state, "chips")!.quantity, 20);
  state.deliveries[0].arrival = state.tick + 600;
  assert.equal(forecast(state, "chips")!.quantity, 0);
});

test("two checkout stations keep staff and customers at the station where the sale takes place", () => {
  const state = running();
  state.tick = 900;
  state.furniture.push({ x: 8, y: 2, kind: "checkout", units: 0 });
  ceo(state).point = { x: 1, y: 5 };
  customer(state, "chips", { stage: "checkout", point: { x: 9, y: 2 } });
  advance(state, 1, nobody);
  const task = ceo(state).task;
  assert.ok(task?.kind === "checkout");
  assert.deepEqual(task.station, { x: 8, y: 2 });
  assert.deepEqual(task.steps[0].at, { x: 7, y: 2 });
  const payments: { point: { x: number; y: number }; cents: number }[] = [];
  advance(state, 30, {
    ...nobody,
    onPayment: (payment) => payments.push(payment),
  });
  assert.deepEqual(payments, [{ point: { x: 9, y: 2 }, cents: 150 }]);
  assert.equal(
    state.ledger.filter((entry) => entry.kind === "sales").length,
    1,
  );
});

test("default customers wait on separate cells throughout the opening day", () => {
  const state = running();
  while (state.tick < 1140) {
    advance(state, 1);
    const points = state.customers.map(({ point }) => `${point.x},${point.y}`);
    assert.equal(new Set(points).size, points.length);
  }
});

test("construction leaves room for both people to use a checkout or advice station", () => {
  const state = createState();
  assert.equal(placeFurniture(state, "chips", { x: 8, y: 0 }), undefined);
  assert.match(
    placeFurniture(state, "checkout", { x: 9, y: 0 })!,
    /gegenüberliegende, freie Plätze/,
  );
  const roomy = createState();
  assert.equal(placeFurniture(roomy, "advice", { x: 9, y: 0 }), undefined);
  assert.match(
    placeFurniture(roomy, "sneakers", { x: 9, y: 1 })!,
    /zwei freie Zugänge/,
  );
  assert.equal(placeFurniture(roomy, "chips", { x: 7, y: 0 }), undefined);
});

test("the stockroom wall only allows a route through its doorway", () => {
  const route = path(DEFAULT_LAYOUT, { x: 1, y: 1 }, { x: 0, y: 0 }, []);
  assert.ok(route);
  assert.deepEqual(
    route.find((point) => point.x === 0),
    { x: 0, y: 3 },
  );
  assert.equal(
    path(DEFAULT_LAYOUT, { x: 1, y: 1 }, { x: 0, y: 0 }, [{ x: 0, y: 3 }]),
    null,
  );
  const state = createState();
  assert.match(placeFurniture(state, "chips", { x: 1, y: 3 })!, /Lagertür/);
  assert.match(placeFurniture(state, "chips", { x: 7, y: 5 })!, /Kassenplatz/);
  assert.match(placeFurniture(state, "chips", { x: 5, y: 5 })!, /Kassenplatz/);
});

test("a direct refill request survives loading and fills the chosen shelf before resuming the worker's role", () => {
  const state = createState();
  const destination = { x: 4, y: 4 };
  assert.equal(placeFurniture(state, "chips", destination), undefined);
  assert.match(requestRefill(state, "ceo", destination)!, /keine Ware/);
  state.inventory.chips.backroom = 25;
  state.inventory.chips.value += 25 * CATALOG.chips.cost;
  setRole(state, "ceo", "checkout");
  assert.equal(requestRefill(state, "ceo", destination), undefined);
  assert.match(requestRefill(state, "staff", destination)!, /andere Person/);
  const loaded = readSnapshot(structuredClone(state));
  loaded.paused = false;
  loaded.tick = 900;
  advance(loaded, 1, nobody);
  const task = ceo(loaded).task;
  assert.ok(task?.kind === "refill");
  assert.deepEqual(task.shelf, destination);
  advance(loaded, 80, nobody);
  assert.equal(
    loaded.furniture.find((shelf) => shelf.x === 4 && shelf.y === 4)?.units,
    20,
  );
  assert.equal(
    loaded.furniture.find((shelf) => shelf.x === 2 && shelf.y === 2)?.units,
    24,
  );
  assert.equal(ceo(loaded).role, "checkout");
  assert.equal(ceo(loaded).requestedRefill, undefined);
});

test("advice happens on the customer's spot and an available adviser walks to it without a table", () => {
  const state = running();
  state.tick = 635;
  state.furniture = state.furniture.filter(({ kind }) => kind !== "advice");
  ceo(state).point = { x: 7, y: 1 };
  setRole(state, "ceo", "advice");
  setRole(state, "staff", "stock");
  const waitingSpot = { x: 5, y: 3 };
  customer(state, "sneakers", {
    needsAdvice: true,
    stage: "advice",
    point: waitingSpot,
  });
  const shopper = state.customers[0];
  advance(state, 1, nobody);
  assert.deepEqual(shopper.point, waitingSpot);
  const task = ceo(state).task;
  assert.ok(task?.kind === "advise");
  assert.deepEqual(task.station, waitingSpot);
  const target = task.steps[0].at;
  assert.equal(
    Math.abs(target.x - waitingSpot.x) + Math.abs(target.y - waitingSpot.y),
    1,
  );
  while (shopper.stage === "advice" && state.tick < 655) {
    advance(state, 1, nobody);
    assert.deepEqual(shopper.point, waitingSpot);
  }
  assert.equal(shopper.stage, "checkout");
  assert.deepEqual(ceo(state).point, target);
});

test("version 5 preserves wages already paid and the existing checkout", () => {
  const snapshot = {
    ...createState(),
    version: 5,
    tick: DAY - 1,
    paused: false,
    funds: 199975,
    ledger: [{ tick: 600, kind: "wages", cents: 25 }],
  };
  Reflect.deleteProperty(snapshot, "pendingWages");
  const state = readSnapshot(snapshot);
  assert.equal(state.pendingWages, 0);
  assert.deepEqual(state.furniture, snapshot.furniture);
  advance(state, 1, nobody);
  assert.equal(state.funds, snapshot.funds);
  assert.deepEqual(state.ledger, snapshot.ledger);
});

test("moving and rotating a stocked shelf keeps its stock, reservations and price", () => {
  const state = createState();
  const shelf = { x: 2, y: 2 };
  const destination = { x: 4, y: 4 };
  setShelf(state, "chips", 23);
  customer(state, "chips", { stage: "checkout", pickedFrom: shelf });
  staff(state).requestedRefill = shelf;
  ceo(state).task = {
    kind: "refill",
    product: "chips",
    shelf,
    carried: 3,
    steps: [{ at: { x: 2, y: 3 }, minutes: 1, action: "fillShelf" }],
  };
  state.inventory.chips.value += 3 * CATALOG.chips.cost;
  assert.match(moveFurniture(state, 0, { x: 5, y: 2 })!, /belegt/);
  assert.deepEqual(state.customers[0].pickedFrom, shelf);
  assert.equal(rotateFurniture(state, 0), undefined);
  assert.equal(moveFurniture(state, 0, destination), undefined);
  const loaded = readSnapshot(structuredClone(state));
  assert.deepEqual(loaded.furniture[0], {
    ...destination,
    kind: "chips",
    units: 23,
    facing: "west",
  });
  assert.equal(loaded.tick, 540);
  assert.equal(loaded.funds, 200000);
  assert.equal(loaded.inventory.chips.price, 150);
  assert.deepEqual(loaded.customers[0].pickedFrom, destination);
  assert.deepEqual(staff(loaded).requestedRefill, destination);
  const task = ceo(loaded).task;
  assert.ok(task?.kind === "refill");
  assert.deepEqual(task.shelf, destination);
  assert.notDeepEqual(task.steps[0].at, { x: 2, y: 3 });
  loaded.customers[0].deadline = loaded.tick + 1;
  loaded.paused = false;
  advance(loaded, 20, nobody);
  assert.equal(shelfUnits(loaded, "chips"), 27);
  assert.equal(unitCost(loaded, "chips"), CATALOG.chips.cost);
});

test("rotating a checkout updates both service spots and keeps reserved stations clear", () => {
  const state = createState();
  const index = 2;
  const station = { x: 6, y: 5 };
  customer(state, "chips", { stage: "checkout", station });
  assert.match(rotateFurniture(state, index)!, /läuft gerade/);
  assert.match(moveFurniture(state, index, { x: 6, y: 3 })!, /läuft gerade/);
  state.customers.length = 0;
  assert.equal(rotateFurniture(state, index), undefined);
  assert.deepEqual(checkoutPositions(state.layout, station, state.furniture), {
    customer: { x: 6, y: 6 },
    staff: { x: 6, y: 4 },
  });
  assert.match(placeFurniture(state, "chips", { x: 6, y: 4 })!, /Kassenplatz/);
  assert.match(
    moveFurniture(state, index, { x: 6, y: 0 })!,
    /gegenüberliegende/,
  );
  assert.equal(moveFurniture(state, index, { x: 7, y: 2 }), undefined);
  assert.deepEqual(
    checkoutPositions(state.layout, { x: 7, y: 2 }, state.furniture),
    {
      customer: { x: 7, y: 3 },
      staff: { x: 7, y: 1 },
    },
  );
  state.paused = false;
  assert.match(rotateFurniture(state, index)!, /Spieluhr/);
  assert.match(moveFurniture(state, index, station)!, /Spieluhr/);
});

test("furniture edits respect missing fixtures, blocked checkout sides and other counters", () => {
  const state = createState();
  assert.match(
    moveFurniture(state, 20, { x: 4, y: 4 })!,
    /nicht mehr vorhanden/,
  );
  assert.match(rotateFurniture(state, 20)!, /nicht mehr vorhanden/);

  const station = { x: 6, y: 5 };
  assert.equal(moveFurniture(state, 2, station), undefined);
  assert.equal(placeFurniture(state, "chips", { x: 6, y: 4 }), undefined);
  assert.match(rotateFurniture(state, 2)!, /gegenüberliegende/);
  assert.equal(moveFurniture(state, 3, { x: 3, y: 5 }), undefined);
  assert.equal(placeFurniture(state, "checkout", { x: 7, y: 4 }), undefined);
  assert.match(rotateFurniture(state, 2)!, /gegenüberliegende/);
  assert.equal(moveFurniture(state, 4, { x: 7, y: 2 }), undefined);
  assert.equal(rotateFurniture(state, 2), undefined);
  assert.equal(rotateFurniture(state, 2), undefined);
  assert.equal(state.furniture[2].facing, "west");
});

test("moving a shelf redirects a shopper and a refill that has not picked up stock yet", () => {
  const state = createState();
  const shelf = { x: 2, y: 2 };
  customer(state, "chips", { station: shelf });
  ceo(state).task = {
    kind: "refill",
    product: "chips",
    shelf,
    carried: 0,
    steps: [
      { at: { ...state.layout.backroom }, minutes: 1, action: "takeGoods" },
    ],
  };
  const destination = { x: 3, y: 2 };
  assert.equal(moveFurniture(state, 0, destination), undefined);
  assert.deepEqual(state.customers[0].station, destination);
  const task = ceo(state).task;
  assert.ok(task?.kind === "refill");
  assert.deepEqual(task.shelf, destination);
  assert.deepEqual(task.steps[0].at, state.layout.backroom);
});

test("moving an automatically oriented checkout keeps its working sides", () => {
  const state = createState();
  assert.equal(placeFurniture(state, "checkout", { x: 9, y: 2 }), undefined);
  assert.equal(moveFurniture(state, 3, { x: 7, y: 2 }), undefined);
  assert.equal(state.furniture[3].facing, "south");
  customer(state, "chips", { stage: "checkout", point: { x: 7, y: 3 } });
  assert.match(rotateFurniture(state, 3)!, /läuft gerade/);
});

test("the last unit leaves the shelf at pickup and can only be sold once", () => {
  const state = running();
  setShelf(state, "chips", 1);
  state.inventory.chips.value = 70;
  setRole(state, "ceo", "stock");
  customer(state, "chips", { point: { x: 2, y: 3 } });
  customer(state, "chips", { point: { x: 3, y: 2 } });

  advance(state, 1, nobody);
  assert.equal(shelfUnits(state, "chips"), 0);
  assert.equal(inCustomerBaskets(state, "chips"), 1);
  assert.equal(valuedUnits(state, "chips"), 1);
  assert.equal(state.inventory.chips.value, 70);
  assert.equal(state.funds, 200000);
  assert.equal(state.ledger.length, 0);
  assert.equal(state.customers[0].stage, "checkout");
  assert.equal(state.customers[1].stage, "exit");
  assert.equal(state.loss[0].reason, "soldOut");

  const loaded = readSnapshot(structuredClone(state));
  setRole(loaded, "ceo", "checkout");
  ceo(loaded).point = { x: 5, y: 5 };
  loaded.customers[0].point = { x: 7, y: 5 };
  advance(loaded, 10, nobody);
  assert.equal(shelfUnits(loaded, "chips"), 0);
  assert.equal(inCustomerBaskets(loaded, "chips"), 0);
  assert.equal(valuedUnits(loaded, "chips"), 0);
  assert.equal(loaded.inventory.chips.value, 0);
  assert.equal(loaded.funds, 200150);
  assert.deepEqual(
    loaded.ledger.map(({ kind, cents }) => [kind, cents]),
    [
      ["sales", 150],
      ["cogs", 70],
    ],
  );
});

test("abandoned goods return to the shelf without overflowing a refill or posting a sale", () => {
  const state = running();
  setShelf(state, "chips", 30);
  state.inventory.chips.backroom = 1;
  state.inventory.chips.value = 31 * CATALOG.chips.cost;
  setRole(state, "ceo", "stock");
  customer(state, "chips", { point: { x: 2, y: 3 }, needsAdvice: true });
  advance(state, 1, nobody);
  assert.equal(shelfUnits(state, "chips"), 29);
  assert.equal(inCustomerBaskets(state, "chips"), 1);
  assert.match(requestRefill(state, "ceo", { x: 2, y: 2 })!, /kein Platz/);
  assert.equal(ceo(state).task, null);
  advance(state, 22, nobody);
  assert.equal(shelfUnits(state, "chips"), 30);
  assert.equal(inCustomerBaskets(state, "chips"), 0);
  assert.equal(state.inventory.chips.backroom, 1);
  assert.equal(state.inventory.chips.value, 31 * CATALOG.chips.cost);
  assert.equal(state.ledger.length, 0);
  assert.equal(state.loss[0].reason, "advice");
});

test("if a price changes before payment, the rejected unit goes back to stock", () => {
  const state = running();
  customer(state, "chips", { point: { x: 2, y: 3 }, willingness: 150 });
  advance(state, 1, nobody);
  const shopper = state.customers[0];
  assert.ok(shopper.pickedFrom);
  setPrice(state, "chips", 151);
  ceo(state).point = { x: 5, y: 5 };
  shopper.point = { x: 7, y: 5 };
  advance(state, 10, nobody);
  assert.equal(state.loss[0].reason, "price");
  assert.equal(state.ledger.length, 0);
  assert.equal(shelfUnits(state, "chips"), 24);
  assert.equal(inCustomerBaskets(state, "chips"), 0);
});

test("loading version 6 moves unpaid selections off the shelf exactly once", () => {
  const state = createState();
  const origin = { x: 2, y: 2 };
  setShelf(state, "chips", 1);
  state.inventory.chips.value = CATALOG.chips.cost;
  customer(state, "chips", { stage: "checkout", pickedFrom: origin });
  customer(state, "chips", { stage: "advice", pickedFrom: origin });
  customer(state, "chips", { stage: "exit", pickedFrom: origin });
  const loaded = readSnapshot({ ...state, version: 6 });
  const reloaded = readSnapshot(structuredClone(loaded));
  assert.deepEqual(loaded, reloaded);
  assert.equal(loaded.version, 7);
  assert.equal(shelfUnits(loaded, "chips"), 0);
  assert.equal(inCustomerBaskets(loaded, "chips"), 1);
  assert.equal(valuedUnits(loaded, "chips"), 1);
  assert.equal(loaded.customers[1].stage, "shopping");
  assert.equal(loaded.customers[2].stage, "exit");
  assert.equal(loaded.customers[2].pickedFrom, undefined);
});
