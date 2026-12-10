import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptsProduct,
  alternativeGrade,
  brandFactor,
  brandPoints,
  customerDemand,
  strengthenBrand,
  willingnessFor,
} from "../src/brand.ts";
import {
  BASE_PRODUCTS,
  CATALOG,
  createState,
  FOOTBALL_MATCH,
  GRADES,
  PRODUCTS,
} from "../src/model.ts";
import type { Customer, Product, State } from "../src/model.ts";
import { demandMultiplier } from "../src/calendar.ts";
import { placeFurniture } from "../src/construction.ts";
import { setPrice, shelfUnits } from "../src/inventory.ts";
import { readSnapshot } from "../src/migrations.ts";
import { order, setCart } from "../src/ordering.ts";
import { advance } from "../src/simulation.ts";
import { legacySnapshot, setShelf } from "./helpers.ts";

function buyer(state: State, overrides: Partial<Customer> = {}): Customer {
  return {
    id: state.nextId++,
    product: "sneakers-red",
    segment: "premium",
    point: { x: 8, y: 7 },
    budget: 12000,
    willingness: 11000,
    needsAdvice: false,
    stage: "shopping",
    deadline: state.tick + 60,
    ...overrides,
  };
}

function addStock(state: State, product: Product, units: number): void {
  setShelf(state, product, units);
  state.inventory[product].value = units * CATALOG[product].cost;
}

const noArrivals = { customerArrival() {} };

test("each article has all four qualities, with separate prices, stock and order lines", () => {
  for (const base of BASE_PRODUCTS) {
    const variants = PRODUCTS.filter((id) => CATALOG[id].base === base);
    assert.deepEqual(
      variants.map((id) => CATALOG[id].grade),
      [...GRADES],
    );
    assert.ok(CATALOG[variants[3]].price > CATALOG[variants[1]].price);
    assert.ok(CATALOG[variants[0]].cost < CATALOG[variants[1]].cost);
  }
  const state = createState();
  assert.equal(setPrice(state, "chips-red", 650), true);
  assert.equal(state.inventory.chips.price, 150);
  setCart(state, "chips", 3);
  setCart(state, "chips-red", 7);
  assert.equal(order(state), undefined);
  assert.deepEqual(
    state.deliveries.map((d) => [d.product, d.units]),
    [
      ["chips", 60],
      ["chips-red", 140],
    ],
  );
  assert.equal(demandMultiplier(state, "chips-red", FOOTBALL_MATCH.start), 2);
});

test("customer profiles generate only explicitly requested articles and acceptable qualities", () => {
  const state = createState();
  let premium = 0;
  let standard = 0;
  const seen = new Set<Product>();
  for (let index = 0; index < 700; index++) {
    const { segment, product } = customerDemand(state);
    seen.add(product);
    assert.equal(acceptsProduct(segment, product), true);
    if (CATALOG[product].grade === "red") premium++;
    if (CATALOG[product].grade === "blue") standard++;
  }
  assert.ok(premium > 0 && premium < standard);
  assert.equal(seen.size, PRODUCTS.length);
  assert.equal(acceptsProduct("premium", "chips-red"), false);
  assert.equal(acceptsProduct("premium", "sneakers"), false);
  assert.equal(acceptsProduct("premium", "sneakers-yellow"), true);
});

test("quality substitutions respect the group and the price, even for an established brand", () => {
  const state = createState();
  const customer = buyer(state, { willingness: 7000 });
  assert.equal(alternativeGrade(state, customer), "sneakers-red");
  // Shelf stock only exists on a fixture.
  assert.equal(
    placeFurniture(state, "sneakers-yellow", { x: 5, y: 3 }),
    undefined,
  );
  assert.equal(
    placeFurniture(state, "sneakers-red", { x: 7, y: 2 }),
    undefined,
  );
  addStock(state, "sneakers-yellow", 1);
  assert.equal(alternativeGrade(state, customer), "sneakers-yellow");
  setPrice(state, "sneakers-yellow", 9000);
  assert.equal(alternativeGrade(state, customer), "sneakers-red");
  const noSegment = buyer(state, { segment: undefined });
  assert.equal(alternativeGrade(state, noSegment), "sneakers-red");
  addStock(state, "sneakers-red", 1);
  assert.equal(alternativeGrade(state, customer), "sneakers-red");
});

test("premium shoes earn more reputation than other accepted grades; the bonus stays in its group and within the budget", () => {
  const state = createState();
  const standardBuyer = buyer(state, { product: "sneakers-yellow" });
  strengthenBrand(state, standardBuyer);
  assert.equal(brandPoints(state, "shoes", "premium"), 3);
  const premium = buyer(state, { willingness: 10000, budget: 11000 });
  strengthenBrand(state, premium);
  assert.equal(brandPoints(state, "shoes", "premium"), 7);
  for (let i = 0; i < 30; i++) strengthenBrand(state, premium);
  strengthenBrand(state, buyer(state, { product: "chips-red" }));
  strengthenBrand(state, buyer(state, { segment: undefined }));
  assert.equal(brandFactor(state, "shoes", "premium"), 1.25);
  assert.equal(brandFactor(state, "shoes", "students"), 1);
  assert.equal(brandFactor(state, "snacks", "premium"), 1);
  assert.equal(willingnessFor(state, premium), 11000);
  assert.equal(
    willingnessFor(
      state,
      buyer(state, { segment: undefined, budget: 2000, willingness: 1800 }),
    ),
    1800,
  );
});

test("a real premium purchase records its customer group, builds reputation and keeps its cost", () => {
  const state = createState();
  assert.equal(
    placeFurniture(state, "sneakers-red", { x: 5, y: 3 }),
    undefined,
  );
  addStock(state, "sneakers-red", 2);
  state.paused = false;
  state.tick = 630;
  state.customers.push(buyer(state));
  advance(state, 60, noArrivals);
  assert.equal(shelfUnits(state, "sneakers-red"), 1);
  assert.equal(shelfUnits(state, "sneakers"), 8);
  assert.equal(brandPoints(state, "shoes", "premium"), 4);
  const sale = state.ledger.find((entry) => entry.kind === "sales");
  const cogs = state.ledger.find((entry) => entry.kind === "cogs");
  assert.equal(sale?.segment, "premium");
  assert.equal(sale?.product, "sneakers-red");
  assert.equal(cogs?.cents, CATALOG["sneakers-red"].cost);
  const loaded = readSnapshot(structuredClone(state));
  assert.equal(brandPoints(loaded, "shoes", "premium"), 4);
  assert.deepEqual(loaded, state);
});

test("missed sales distinguish unavailable articles, missing grades, and grade prices", () => {
  function run(variant: "assortment" | "quality" | "price") {
    const state = createState();
    if (variant === "assortment")
      state.furniture = state.furniture.filter(
        ({ kind }) => kind !== "sneakers",
      );
    if (variant === "price") {
      placeFurniture(state, "sneakers-yellow", { x: 5, y: 3 });
      addStock(state, "sneakers-yellow", 1);
      setPrice(state, "sneakers-yellow", 16000);
    }
    state.paused = false;
    state.tick = 630;
    state.customers.push(buyer(state));
    advance(state, 30, noArrivals);
    assert.equal(state.loss[0]?.reason, variant);
  }
  for (const reason of ["assortment", "quality", "price"] as const) run(reason);
});

test("pre-quality saves move existing stock, orders and shelves into the blue standard quality", () => {
  const legacy = legacySnapshot(2);
  legacy.funds -= 1400;
  legacy.deliveries.push({
    id: 1,
    product: "chips",
    units: 20,
    cost: 70,
    arrival: legacy.tick + 1440,
    stage: "ordered",
  });
  const saved = { ...legacy, reputation: undefined };
  const savedFields = Object.fromEntries(
    (["inventory", "availability", "cart"] as const).map((key) => {
      const value = saved[key];
      return [key, { chips: value.chips, sneakers: value.sneakers }];
    }),
  );
  const restored = readSnapshot({ ...saved, ...savedFields });
  assert.equal(restored.version, 5);
  assert.deepEqual(restored.inventory.chips, {
    backroom: 0,
    value: 24 * 70,
    price: 150,
  });
  assert.equal(shelfUnits(restored, "chips"), 24);
  assert.deepEqual(restored.deliveries, legacy.deliveries);
  assert.equal(shelfUnits(restored, "chips-red"), 0);
  assert.equal(restored.inventory["chips-red"].backroom, 0);
  assert.equal(CATALOG[restored.furniture[0].kind as Product].grade, "blue");
  assert.equal(brandPoints(restored, "snacks", "students"), 0);
});

test("established reputation can turn down an initial price objection without exceeding the customer's budget", () => {
  function run(points: number, budget: number): State {
    const state = createState();
    placeFurniture(state, "sneakers-red", { x: 5, y: 3 });
    addStock(state, "sneakers-red", 1);
    state.reputation.shoes.premium = points;
    state.paused = false;
    state.tick = 630;
    state.customers.push(buyer(state, { willingness: 9000, budget }));
    advance(state, 60, noArrivals);
    return state;
  }
  assert.equal(run(0, 11000).loss[0]?.reason, "price");
  assert.equal(run(100, 9400).loss[0]?.reason, "price");
  assert.equal(
    run(100, 11000).ledger.some((entry) => entry.kind === "sales"),
    true,
  );
});
