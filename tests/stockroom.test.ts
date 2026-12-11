import assert from "node:assert/strict";
import test from "node:test";
import { CATALOG, createState } from "../src/model.ts";
import { shelfUnits } from "../src/inventory.ts";
import { readSnapshot } from "../src/migrations.ts";
import { inventoryView, stockView } from "../src/views.ts";
import { advance } from "../src/simulation.ts";
import { requestRefill, setRole } from "../src/staff.ts";
import { ceo, legacySnapshot, setShelf } from "./helpers.ts";
import {
  cartonCount,
  STOCKROOM_CAPACITY,
  stockroomUsage,
  visibleCartons,
} from "../src/stockroom.ts";

const nobody = { customerArrival() {} };

test("warehouse counts SKU cartons, partial cartons, packed arrivals and reserved space", () => {
  const state = createState();
  assert.deepEqual(stockroomUsage(state), {
    stored: 0,
    reserved: 0,
    free: STOCKROOM_CAPACITY,
  });
  assert.equal(cartonCount("chips", 21), 2);
  assert.equal(cartonCount("sneakers", 9), 2);
  state.inventory.chips.backroom = 21;
  state.inventory.sneakers.backroom = 8;
  state.deliveries.push(
    {
      id: 1,
      product: "chips",
      cost: 70,
      units: 10,
      stage: "packed",
      arrival: state.tick,
    },
    {
      id: 2,
      product: "sneakers",
      cost: 2200,
      units: 9,
      stage: "carried",
      arrival: state.tick,
    },
    {
      id: 3,
      product: "chips",
      cost: 70,
      units: 200,
      stage: "dock",
      arrival: state.tick,
    },
  );
  ceo(state).task = {
    kind: "refill",
    product: "chips",
    shelf: { x: 2, y: 2 },
    carried: 20,
    steps: [{ at: { x: 2, y: 1 }, minutes: 3, action: "fillShelf" }],
  };
  assert.deepEqual(stockroomUsage(state), {
    stored: 4,
    reserved: 3,
    free: STOCKROOM_CAPACITY - 7,
  });
});

test("oversized arrivals stay at the dock and part of the order moves in as space becomes available", () => {
  const state = createState();
  state.inventory.chips.backroom =
    STOCKROOM_CAPACITY * CATALOG.chips.transportUnits;
  state.inventory.chips.value +=
    state.inventory.chips.backroom * CATALOG.chips.cost;
  setShelf(state, "chips", CATALOG.chips.shelfUnits);
  state.inventory.chips.value += 6 * CATALOG.chips.cost;
  state.paused = false;
  state.tick = 1000;
  state.deliveries.push({
    id: state.nextId++,
    product: "sneakers",
    units: 25,
    cost: 2200,
    stage: "dock",
    arrival: state.tick,
  });
  advance(state, 30, nobody);
  assert.equal(stockroomUsage(state).free, 0);
  assert.equal(state.deliveries[0].units, 25);
  assert.equal(state.deliveries[0].stage, "dock");
  state.furniture.find((item) => item.kind === "chips")!.units = 0;
  state.inventory.chips.value -= 30 * CATALOG.chips.cost;
  setRole(state, "ceo", "checkout");
  assert.equal(requestRefill(state, "ceo", { x: 2, y: 2 }), undefined);
  advance(state, 40, nobody);
  assert.equal(shelfUnits(state, "chips"), 20);
  assert.equal(stockroomUsage(state).stored, STOCKROOM_CAPACITY - 1);
  setRole(state, "ceo", "stock");
  advance(state, 100, nobody);
  assert.equal(
    state.inventory.sneakers.backroom + shelfUnits(state, "sneakers"),
    16,
  );
  assert.equal(state.deliveries[0].units, 17);
  assert.equal(state.deliveries[0].stage, "dock");
  assert.equal(stockroomUsage(state).stored, STOCKROOM_CAPACITY);
  assert.deepEqual(readSnapshot(state), state);
});

test("visible cartons report the remaining contents of unpacked stock and individual arrivals", () => {
  const state = createState();
  state.inventory.chips.backroom = 23;
  state.deliveries.push(
    {
      id: 1,
      product: "sneakers-red",
      cost: 4730,
      units: 10,
      stage: "packed",
      arrival: state.tick,
    },
    {
      id: 2,
      product: "chips",
      cost: 70,
      units: 19,
      stage: "dock",
      arrival: state.tick,
    },
  );
  assert.deepEqual(visibleCartons(state, "storage", 16), [
    { product: "chips", units: 20 },
    { product: "chips", units: 3 },
    { product: "sneakers-red", units: 8 },
    { product: "sneakers-red", units: 2 },
  ]);
  assert.deepEqual(visibleCartons(state, "dock", 4), [
    { product: "chips", units: 19 },
  ]);
  assert.deepEqual(visibleCartons(state, "storage", 1), [
    { product: "chips", units: 20 },
  ]);
});

test("saved starter carts migrate from pieces to cartons without charging or rewriting an arrival", () => {
  const legacy = legacySnapshot(3);
  legacy.cart.chips = 21;
  legacy.cart.sneakers = 8;
  legacy.deliveries.push({
    id: 1,
    product: "chips",
    cost: 70,
    units: 12,
    stage: "ordered",
    arrival: legacy.tick,
  });
  const restored = readSnapshot(legacy);
  assert.equal(restored.cart.chips, 2);
  assert.equal(restored.cart.sneakers, 1);
  assert.equal(restored.funds, legacy.funds);
  assert.equal(restored.deliveries[0].units, 12);
});

test("assortment includes store stock from unpacked cartons, shelves, and refills", () => {
  const state = createState();
  const price = "Verkaufspreis Sneaker Premium in Euro";
  const delivery = {
    id: 1,
    product: "sneakers-red",
    units: 8,
    cost: CATALOG["sneakers-red"].cost,
    arrival: state.tick + 60,
    stage: "ordered",
  } as const;
  state.deliveries.push(delivery);
  const carton = state.deliveries[0];
  assert.match(stockView(state), /Kartons Sneaker Premium/);
  assert.doesNotMatch(inventoryView(state), new RegExp(price));
  carton.stage = "dock";
  assert.doesNotMatch(inventoryView(state), new RegExp(price));
  carton.stage = "packed";
  assert.match(inventoryView(state), new RegExp(price));
  state.deliveries.length = 0;
  state.inventory["sneakers-red"].backroom = carton.units;
  assert.match(inventoryView(state), new RegExp(price));
  state.inventory["sneakers-red"].backroom = 0;
  ceo(state).task = {
    kind: "refill",
    product: "sneakers-red",
    shelf: { x: 2, y: 2 },
    carried: carton.units,
    steps: [{ at: { x: 2, y: 1 }, minutes: 1, action: "fillShelf" }],
  };
  assert.match(inventoryView(state), new RegExp(price));
  ceo(state).task = null;
  assert.doesNotMatch(inventoryView(state), new RegExp(price));
  assert.match(inventoryView(state), /Verkaufspreis Sneaker Standard in Euro/);
});
