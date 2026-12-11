import { entriesBetween } from "./ledger.ts";
import { CATALOG } from "./model.ts";
import type { DemandEvent, LossReason, Product, State } from "./model.ts";

function affects(event: DemandEvent, product: Product): boolean {
  return event.products.includes(CATALOG[product].base);
}

/** Demand factor for one article. Overlapping events do not add up: the strongest one applies. */
export function demandMultiplier(
  state: State,
  product: Product,
  tick: number,
): number {
  let percent = 100;
  for (const event of state.events) {
    if (affects(event, product) && tick >= event.start && tick < event.end)
      percent = Math.max(percent, event.demandPercent);
  }
  return percent / 100;
}

/** Upper bound of every demand factor in the calendar, at least 1. */
export function maxDemandMultiplier(state: State): number {
  return Math.max(100, ...state.events.map((e) => e.demandPercent)) / 100;
}

/**
 * Demand-weighted minutes between `from` and `until`. One minute at a 200 % event counts twice.
 * `eventMinutes` counts the minutes with raised demand.
 */
export function weightedMinutes(
  state: State,
  product: Product,
  from: number,
  until: number,
): { weighted: number; eventMinutes: number } {
  if (from >= until) return { weighted: 0, eventMinutes: 0 };
  const cuts = new Set([from, until]);
  for (const event of state.events) {
    if (!affects(event, product)) continue;
    for (const tick of [event.start, event.end])
      if (tick > from && tick < until) cuts.add(tick);
  }
  const points = [...cuts].sort((a, b) => a - b);
  let weighted = 0;
  let eventMinutes = 0;
  for (let index = 1; index < points.length; index++) {
    const minutes = points[index] - points[index - 1];
    const factor = demandMultiplier(state, product, points[index - 1]);
    weighted += minutes * factor;
    if (factor > 1) eventMinutes += minutes;
  }
  return { weighted, eventMinutes };
}

export type EventPhase = "upcoming" | "running" | "ended";

/** The event to show in the overview: a running one, else the next one, else the last one. */
export function featuredEvent(
  state: State,
): { event: DemandEvent; phase: EventPhase } | undefined {
  const byStart = [...state.events].sort((a, b) => a.start - b.start);
  const running = byStart.find(
    (event) => state.tick >= event.start && state.tick < event.end,
  );
  if (running) return { event: running, phase: "running" };
  const next = byStart.find((event) => event.start > state.tick);
  if (next) return { event: next, phase: "upcoming" };
  const last = byStart.at(-1);
  return last && { event: last, phase: "ended" };
}

/** Purchases and missed sales in the event window for the product groups it affects. */
export function eventReport(state: State, event: DemandEvent) {
  const groups = new Map(
    event.products.map((product) => [
      product,
      { product, sold: 0, gross: 0, losses: new Map<LossReason, number>() },
    ]),
  );
  for (const entry of entriesBetween(state, event.start, event.end)) {
    if (!entry.product) continue;
    const group = groups.get(CATALOG[entry.product].base);
    if (!group) continue;
    if (entry.kind === "sales") {
      group.sold += entry.units ?? 0;
      group.gross += entry.cents;
    } else if (entry.kind === "cogs") group.gross -= entry.cents;
  }
  for (const loss of state.loss) {
    if (loss.tick < event.start || loss.tick >= event.end) continue;
    const group = groups.get(CATALOG[loss.product].base);
    if (group)
      group.losses.set(loss.reason, (group.losses.get(loss.reason) ?? 0) + 1);
  }
  return [...groups.values()];
}
