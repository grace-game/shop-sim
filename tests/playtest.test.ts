import assert from "node:assert/strict";
import test from "node:test";
import { eventReport } from "../src/calendar.ts";
import { shelfUnits } from "../src/inventory.ts";
import { record } from "../src/ledger.ts";
import {
  createState,
  DAY,
  DEFAULT_HOURS,
  FOOTBALL_MATCH,
  WEEK,
} from "../src/model.ts";
import { readSnapshot } from "../src/migrations.ts";
import { expectedArrival, order, setCart } from "../src/ordering.ts";
import { createFootballPlaytest } from "../src/playtest.ts";
import { advance } from "../src/simulation.ts";
import { editSchedule, eventStaffing } from "../src/schedule.ts";
import {
  calendarView,
  deliveryPreview,
  inventoryView,
  overview,
  planningView,
} from "../src/views.ts";
import { setShelf } from "./helpers.ts";

test("the cart previews the actual delivery time and relates it to the relevant event", () => {
  const state = createState();
  state.tick = 3 * DAY + 720;
  assert.match(deliveryPreview(state), /Freitag, 12:00.*Ankunft vor Beginn/);
  setCart(state, "sneakers", 1);
  assert.doesNotMatch(deliveryPreview(state), /Fußballspiel/);
  setCart(state, "chips", 1);
  assert.match(deliveryPreview(state), /Fußballspiel/);

  state.tick = FOOTBALL_MATCH.start - DAY;
  assert.match(deliveryPreview(state), /Samstag, 14:00.*Ankunft zum Beginn/);
  state.tick++;
  assert.match(deliveryPreview(state), /Ankunft während des Ereignisses/);
  state.tick = FOOTBALL_MATCH.end - DAY;
  assert.match(deliveryPreview(state), /Ankunft nach Ende/);
  const tick = expectedArrival(state);
  assert.equal(order(state), undefined);
  assert.ok(state.deliveries.every(({ arrival }) => arrival === tick));

  state.tick = WEEK - 60;
  assert.match(deliveryPreview(state), /Montag, 23:00 · Woche 2/);
});

test("the schedule shows only the uncovered part of the event during opening hours", () => {
  const state = createState();
  assert.deepEqual(eventStaffing(state, 5, FOOTBALL_MATCH), {
    gaps: [{ from: 840, to: 1080 }],
  });
  assert.match(
    planningView(state, 5),
    /Fußballspiel · 14:00–18:00.*Kein Personal eingeplant: 14:00–18:00/,
  );
  assert.equal(
    editSchedule(
      state,
      5,
      { open: 900, close: 1020, start: 915, end: 1005 },
      true,
    ),
    undefined,
  );
  assert.deepEqual(eventStaffing(state, 5, FOOTBALL_MATCH), {
    gaps: [
      { from: 900, to: 915 },
      { from: 1005, to: 1020 },
    ],
  });
  assert.equal(
    editSchedule(state, 5, { ...DEFAULT_HOURS, end: 1080 }, true),
    undefined,
  );
  assert.match(
    planningView(state, 5),
    /Während der Öffnung ist Personal eingeplant/,
  );
  state.workers = state.workers.filter(({ kind }) => kind === "ceo");
  assert.deepEqual(eventStaffing(state, 5, FOOTBALL_MATCH), {
    gaps: [{ from: 840, to: 1080 }],
  });
  assert.equal(
    editSchedule(state, 5, { ...DEFAULT_HOURS, start: 0, end: 0 }, true),
    undefined,
  );
  assert.match(planningView(state, 5), /Kein Personal eingeplant/);
  assert.equal(
    editSchedule(state, 5, { open: 0, close: 0, start: 0, end: 0 }, true),
    undefined,
  );
  assert.match(
    planningView(state, 5),
    /Keine Ladenöffnung während des Ereignisses/,
  );
});

test("the HUD distinguishes shelf and refill stock and the assortment shows recent sales by variant", () => {
  const state = createState();
  setShelf(state, "chips", 0);
  state.inventory.chips.backroom = 18;
  record(state, "sales", 150, "chips", 1);
  record(state, "sales", 100, "chips-green", 1);
  state.tick += DAY + 1;
  record(state, "sales", 450, "chips", 3);
  assert.match(
    overview(state),
    /Chips<\/span><strong>0 \/ 30<\/strong>[\s\S]*?18 Stück zum Nachfüllen im Lager/,
  );
  assert.match(inventoryView(state), /Verkauft \(24 Std\.\)/);
  assert.match(
    inventoryView(state),
    /Standard<\/span><\/span><\/th><td>0<\/td><td>18<\/td><td>0<\/td><td>0<\/td><td>0<\/td><td>3<\/td>/,
  );
});

test("the event report totals only affected products during the completed event window", () => {
  const state = createState();
  const { start, end } = FOOTBALL_MATCH;
  state.tick = start - 1;
  record(state, "sales", 150, "chips", 1);
  state.tick = start;
  record(state, "sales", 300, "chips", 2);
  record(state, "cogs", 140, "chips", 2);
  record(state, "sales", 100, "chips-green", 1);
  record(state, "cogs", 50, "chips-green", 1);
  record(state, "sales", 4500, "sneakers", 1);
  record(state, "purchase", 1400, "chips", 20);
  state.loss.push(
    { tick: start - 1, product: "chips", reason: "soldOut" },
    { tick: start, product: "chips", reason: "soldOut" },
    { tick: start + 1, product: "chips-green", reason: "soldOut" },
    { tick: start + 1, product: "chips", reason: "backroom" },
    { tick: start + 1, product: "sneakers", reason: "price" },
    { tick: end, product: "chips", reason: "soldOut" },
  );
  state.tick = end - 1;
  assert.doesNotMatch(calendarView(state), /Ereignisauswertung/);
  state.tick = end;
  record(state, "sales", 150, "chips", 1);
  assert.deepEqual(eventReport(state, FOOTBALL_MATCH), [
    {
      product: "chips",
      sold: 3,
      gross: 210,
      losses: new Map([
        ["soldOut", 2],
        ["backroom", 1],
      ]),
    },
  ]);
  assert.match(
    calendarView(state),
    /Ereignisauswertung[\s\S]*3 Stück[\s\S]*2,10\s€/,
  );
  assert.match(overview(state), /Zur Auswertung/);
});

test("the Thursday test save starts paused and gives a repeatable comparison", () => {
  const control = createFootballPlaytest();
  const planned = createFootballPlaytest();
  assert.deepEqual(planned, control);
  assert.deepEqual(readSnapshot(structuredClone(planned)), planned);
  assert.equal(planned.paused, true);
  assert.equal(planned.tick, 3 * DAY + 720);
  assert.equal(shelfUnits(planned, "chips"), 10);
  assert.equal(planned.pendingWages, 3025);
  assert.deepEqual(planned.deliveries, []);

  setCart(planned, "chips", 1);
  assert.equal(order(planned), undefined);
  assert.equal(
    editSchedule(planned, 5, { ...DEFAULT_HOURS, end: 1080 }, true),
    undefined,
  );
  for (const state of [control, planned]) {
    state.paused = false;
    advance(state, FOOTBALL_MATCH.end - state.tick);
  }
  const [unprepared] = eventReport(control, FOOTBALL_MATCH);
  const [prepared] = eventReport(planned, FOOTBALL_MATCH);
  assert.equal(unprepared.sold, 1);
  assert.equal(unprepared.losses.get("soldOut"), 10);
  assert.equal(prepared.sold, 6);
  assert.equal(prepared.losses.get("soldOut"), undefined);
  assert.equal(prepared.gross - unprepared.gross, 400);
});
