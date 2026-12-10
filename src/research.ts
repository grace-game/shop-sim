import { weightedMinutes, demandMultiplier } from "./calendar.ts";
import { inRefillTransit, shelfUnits } from "./inventory.ts";
import { record } from "./ledger.ts";
import { DAY, PRODUCTS, RESEARCH_COST, RESEARCH_TIME, WEEK } from "./model.ts";
import type { Product, State } from "./model.ts";
import { DELIVERY_TIME, minutesIn } from "./ordering.ts";
import { scheduleFor } from "./schedule.ts";
import { cartonCount } from "./stockroom.ts";

export function beginResearch(state: State): string | undefined {
  if (state.researchUntil !== null)
    return "Die Forschung wurde bereits gestartet.";
  if (state.funds < RESEARCH_COST)
    return "Das Budget reicht für das Forschungsprojekt nicht.";
  record(state, "research", RESEARCH_COST);
  state.researchUntil = state.tick + RESEARCH_TIME;
}

export function researched(state: State): boolean {
  return state.researchUntil !== null && state.researchUntil <= state.tick;
}

export function forecast(state: State, product: Product) {
  if (!researched(state)) return null;
  const from = state.tick - WEEK;
  const periods = state.availability[product].saleable;
  const sample = minutesIn(periods, from, state.tick);
  // Event sales are scaled back to normal demand so the base rate is not inflated.
  const baseSales = state.ledger
    .filter(
      (entry) =>
        entry.kind === "sales" &&
        entry.product === product &&
        entry.tick >= from,
    )
    .reduce(
      (sum, item) =>
        sum + (item.units ?? 0) / demandMultiplier(state, product, item.tick),
      0,
    );
  const arrival = state.tick + DELIVERY_TIME;
  const end = arrival + 2 * DAY;
  const rate = sample ? baseSales / sample : 0;
  let eventMinutes = 0;
  function demand(
    from: number,
    to: number,
    includeEventMinutes = false,
  ): number {
    let minutes = 0;
    for (let day = Math.floor(from / DAY); day <= Math.floor(to / DAY); day++) {
      const hours = scheduleFor(state, day);
      const open = Math.max(from, day * DAY + hours.open);
      const close = Math.min(to, day * DAY + hours.close);
      if (open >= close) continue;
      const window = weightedMinutes(state, product, open, close);
      minutes += window.weighted;
      if (includeEventMinutes) eventMinutes += window.eventMinutes;
    }
    return minutes * rate;
  }
  const expected = Math.ceil(demand(arrival, end, true));
  let available =
    shelfUnits(state, product) +
    state.inventory[product].backroom +
    inRefillTransit(state, product);
  let cursor = state.tick;
  let shortage = 0;
  let incoming = 0;
  const deliveries = state.deliveries
    .filter(
      (delivery) => delivery.product === product && delivery.arrival < end,
    )
    .sort((a, b) => a.arrival - b.arrival);
  for (const delivery of deliveries) {
    const due = Math.max(cursor, delivery.arrival);
    if (cursor < arrival && due >= arrival) {
      available = Math.max(0, available - demand(cursor, arrival));
      cursor = arrival;
    }
    available -= demand(cursor, due);
    if (due <= arrival) available = Math.max(0, available);
    else shortage = Math.max(shortage, -available);
    available += delivery.units;
    incoming += delivery.units;
    cursor = due;
  }
  if (cursor < arrival) {
    available = Math.max(0, available - demand(cursor, arrival));
    cursor = arrival;
  }
  shortage = Math.max(shortage, demand(cursor, end) - available);
  return {
    quantity: Math.max(0, Math.min(999, Math.ceil(shortage - 1e-9))),
    expected,
    incoming,
    eventMinutes,
    sample,
  };
}

export function fillFromForecast(state: State): void {
  if (!researched(state)) return;
  for (const product of PRODUCTS)
    state.cart[product] = cartonCount(
      product,
      forecast(state, product)!.quantity,
    );
}
