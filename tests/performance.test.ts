import assert from "node:assert/strict";
import test from "node:test";
import { placeFurniture } from "../src/construction.ts";
import { distanceField, path, reachable } from "../src/layout.ts";
import { entriesBetween, record, totalsFor } from "../src/ledger.ts";
import { createState, DAY, DEFAULT_HOURS, WEEK } from "../src/model.ts";
import type { Entry, State } from "../src/model.ts";
import { move, nobodyInTheWay, Occupancy } from "../src/movement.ts";
import { pruneAvailability } from "../src/ordering.ts";
import { editSchedule, scheduleFor } from "../src/schedule.ts";
import { advance } from "../src/simulation.ts";

function naiveTotals(state: State, from: number, to: number) {
  const totals: Record<Entry["kind"], number> = {
    purchase: 0,
    sales: 0,
    cogs: 0,
    wages: 0,
    build: 0,
    research: 0,
  };
  for (const entry of state.ledger)
    if (entry.tick >= from && entry.tick < to)
      totals[entry.kind] += entry.cents;
  return totals;
}

test("breadth-first routes are shortest, respect people and the stockroom wall", () => {
  const { layout, furniture } = createState();
  const route = path(layout, { x: 9, y: 0 }, { x: 0, y: 0 }, furniture);
  assert.ok(route);
  // 9 steps west, 3 down to the doorway row and back up: the wall forces the detour.
  assert.equal(route.length, 15);
  assert.deepEqual(route.at(-1), { x: 0, y: 0 });
  const field = distanceField(layout, { x: 0, y: 0 }, furniture);
  assert.equal(field[9], 15);
  assert.equal(field[2 * layout.width + 2], -1);
  assert.equal(distanceField(layout, { x: 2, y: 2 }, furniture)[0], -1);
  const blockedRow = (p: { x: number; y: number }) => p.x === 4 && p.y < 7;
  assert.equal(
    path(layout, { x: 9, y: 0 }, { x: 1, y: 0 }, [], 3, blockedRow)?.length,
    8 + 7 * 2,
  );
  const connected = reachable(layout, layout.entrance, furniture);
  assert.equal(connected({ x: 0, y: 0 }), true);
  assert.equal(connected({ x: 2, y: 2 }), false);
});

test("figures follow the distance field and detour only around people on their route", () => {
  const state = createState();
  const from = { x: 8, y: 4 };
  const target = { x: 8, y: 0 };
  assert.deepEqual(move(state, from, target, nobodyInTheWay), { x: 8, y: 3 });
  assert.deepEqual(move(state, target, target, nobodyInTheWay), target);
  const person = (p: { x: number; y: number }) => p.x === 8 && p.y === 2;
  const detour = move(state, from, target, person);
  assert.ok(detour && (detour.x !== 8 || detour.y !== 3));
  assert.equal(
    move(state, from, target, (p) => p.y === 0),
    undefined,
  );
  assert.equal(move(state, from, { x: 2, y: 2 }, nobodyInTheWay), undefined);
  // A wall of people closes every route.
  assert.equal(
    move(state, from, target, (p) => p.y === 2),
    undefined,
  );
});

test("the cached distance field follows newly built furniture", () => {
  const state = createState();
  const from = { x: 8, y: 4 };
  const target = { x: 8, y: 0 };
  assert.deepEqual(move(state, from, target, nobodyInTheWay), { x: 8, y: 3 });
  assert.equal(placeFurniture(state, "chips", { x: 8, y: 3 }), undefined);
  const step = move(state, from, target, nobodyInTheWay);
  assert.notDeepEqual(step, { x: 8, y: 3 });
  assert.ok(step);
});

test("the occupancy tracks moves, departures and newcomers", () => {
  const state = createState();
  state.workers[1].status = "ready";
  const occupancy = Occupancy.of(state);
  const [ceo, staff] = state.workers;
  assert.equal(occupancy.has(ceo.point), true);
  assert.equal(occupancy.has(ceo.point, ceo), false);
  assert.equal(occupancy.for(staff)(ceo.point), true);
  const before = { ...ceo.point };
  ceo.point = { x: 4, y: 4 };
  occupancy.place(ceo);
  assert.equal(occupancy.has(before), false);
  assert.equal(occupancy.has({ x: 4, y: 4 }), true);
  staff.point = { x: 4, y: 4 };
  occupancy.place(staff);
  occupancy.place(ceo, false);
  assert.equal(occupancy.has({ x: 4, y: 4 }), true);
  assert.equal(occupancy.has({ x: 4, y: 4 }, staff), false);
  state.customers.push({
    id: 1,
    point: { x: 8, y: 7 },
    product: "chips",
    budget: 1,
    willingness: 1,
    needsAdvice: false,
    stage: "shopping",
    deadline: 0,
  });
  occupancy.addNewcomers(state);
  occupancy.addNewcomers(state);
  assert.equal(occupancy.has({ x: 8, y: 7 }), true);
  occupancy.place(state.customers[0], false);
  assert.equal(occupancy.has({ x: 8, y: 7 }), false);
});

test("totals from the daily index match a full scan for every range of a played week", () => {
  const state = createState();
  state.paused = false;
  assert.equal(
    editSchedule(state, 2, { ...DEFAULT_HOURS, end: 1080 }, false),
    undefined,
  );
  advance(state, WEEK - state.tick);
  const ranges = [
    [0, WEEK],
    [600, 3 * DAY + 1000],
    [DAY, 2 * DAY],
    [DAY + 1, DAY + 2],
    [5 * DAY + 840, WEEK + 1],
  ];
  for (const [from, to] of ranges) {
    const totals = totalsFor(state, from, to);
    const expected = naiveTotals(state, from, to);
    for (const kind of Object.keys(expected) as Entry["kind"][])
      assert.equal(totals[kind], expected[kind], `${kind} ${from}-${to}`);
  }
  assert.ok(totalsFor(state, 0, WEEK).wages > 0);
  assert.deepEqual(
    entriesBetween(state, 2 * DAY, 3 * DAY),
    state.ledger.filter((e) => e.tick >= 2 * DAY && e.tick < 3 * DAY),
  );
});

test("the daily index keeps up with new entries and the growing wage entry", () => {
  const state = createState();
  state.tick = DAY + 10;
  record(state, "sales", 100);
  state.tick = DAY + 20;
  record(state, "wages", 25);
  assert.equal(totalsFor(state, 0, 3 * DAY).wages, 25);
  state.tick = DAY + 21;
  record(state, "wages", 25);
  assert.equal(totalsFor(state, 0, 3 * DAY).wages, 50);
  state.tick = 2 * DAY + 5;
  record(state, "build", 300);
  const totals = totalsFor(state, 0, 3 * DAY);
  assert.deepEqual([totals.sales, totals.wages, totals.build], [100, 50, 300]);
  assert.equal(totalsFor(state, DAY, 2 * DAY).build, 0);
});

test("availability older than the forecast window is forgotten at midnight", () => {
  const state = createState();
  state.tick = 3 * WEEK;
  state.availability.chips.saleable = [
    { from: 100, to: 200 },
    { from: 3 * WEEK - 100, to: 3 * WEEK - 50 },
  ];
  state.availability.chips.soldOut = [{ from: 300, to: 400 }];
  pruneAvailability(state);
  assert.deepEqual(state.availability.chips.saleable, [
    { from: 3 * WEEK - 100, to: 3 * WEEK - 50 },
  ]);
  assert.deepEqual(state.availability.chips.soldOut, []);
});

test("the sorted template weeks are refreshed after each schedule edit", () => {
  const state = createState();
  const late = { open: 660, close: 1020, start: 660, end: 900 };
  const early = { open: 480, close: 960, start: 480, end: 720 };
  assert.deepEqual(scheduleFor(state, 22), DEFAULT_HOURS);
  assert.equal(editSchedule(state, 8, late, false), undefined);
  assert.deepEqual(scheduleFor(state, 22), late);
  assert.equal(editSchedule(state, 15, early, false), undefined);
  assert.deepEqual(scheduleFor(state, 22), early);
  assert.deepEqual(scheduleFor(state, 8), late);
  assert.deepEqual(scheduleFor(state, 1), DEFAULT_HOURS);
});
