import assert from "node:assert/strict";
import test from "node:test";
import {
  articleSalesFor,
  latestCashEntries,
  record,
  totalsFor,
} from "../src/ledger.ts";
import { createState, DAY } from "../src/model.ts";
import { financeView } from "../src/views.ts";

test("cash history skips historical cost entries before counting the visible cash movements", () => {
  const state = createState();
  state.tick = DAY - 1;
  record(state, "build", 2500);
  state.tick = DAY;
  record(state, "purchase", 1400, "chips", 20);
  state.tick++;
  record(state, "sales", 300, "chips", 2);
  record(state, "cogs", 140, "chips", 2);
  assert.deepEqual(
    latestCashEntries(state, DAY, state.tick + 1, 2).map(({ kind }) => kind),
    ["sales", "purchase"],
  );
  assert.deepEqual(
    latestCashEntries(state, DAY + 1, state.tick + 1, 3).map(
      ({ kind }) => kind,
    ),
    ["sales"],
  );
  assert.deepEqual(
    latestCashEntries(state, DAY, state.tick, 3).map(({ kind }) => kind),
    ["purchase"],
  );
  const totals = totalsFor(state, DAY, state.tick + 1);
  assert.equal(totals.cash, -1100);
  assert.equal(totals.result, 160);
  assert.equal(state.funds, 196400);
  const markup = financeView(state, "today");
  assert.match(markup, /Wareneinkauf ·/);
  assert.match(markup, /Verkauf ·/);
  assert.doesNotMatch(markup, /Wareneinsatz|Ladenbau/);
});

test("article reporting combines dates, product and grade and uses cost at sale", () => {
  const state = createState();
  state.tick = DAY - 1;
  record(state, "sales", 150, "chips", 1);
  record(state, "cogs", 60, "chips", 1);

  state.tick = DAY;
  record(state, "purchase", 1400, "chips", 20);
  record(state, "sales", 300, "chips", 2);
  record(state, "cogs", 140, "chips", 2);
  record(state, "sales", 170, "chips", 1);
  record(state, "cogs", 80, "chips", 1);
  record(state, "sales", 130, "chips-green", 1);
  record(state, "cogs", 140, "chips-green", 1);
  record(state, "sales", 4500, "sneakers", 1);
  record(state, "cogs", 2200, "sneakers", 1);

  assert.deepEqual(articleSalesFor(state, DAY, DAY + 1).get("chips"), {
    units: 3,
    revenue: 470,
    cost: 220,
  });
  assert.deepEqual(articleSalesFor(state, 0, DAY + 1).get("chips"), {
    units: 4,
    revenue: 620,
    cost: 280,
  });

  const report = (markup: string) =>
    markup.match(/data-finance-live="articles">([\s\S]*?)<\/section>/)?.[1] ??
    "";
  const standardChips = { article: "chips", quality: "blue" } as const;
  const today = report(financeView(state, "today", standardChips));
  assert.match(today, /3 Stück.*4,70\s€.*2,50\s€/);
  assert.doesNotMatch(today, /Sneaker|Basis/);
  assert.match(
    report(financeView(state, "all", standardChips)),
    /4 Stück.*6,20\s€.*3,40\s€/,
  );
  assert.match(
    report(financeView(state, "today", { article: "all", quality: "green" })),
    /1 Stück.*1,30\s€.*-0,10\s€/,
  );
  assert.match(
    report(
      financeView(state, "today", { article: "sneakers", quality: "red" }),
    ),
    /Keine Verkäufe für diese Auswahl/,
  );
});
