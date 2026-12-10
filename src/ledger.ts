import { DAY } from "./model.ts";
import type { CustomerGroup, Entry, Product, State } from "./model.ts";

/** Books one ledger entry and applies its cash effect. Cost of goods sold moves no cash. */
export function record(
  state: State,
  kind: Entry["kind"],
  cents: number,
  product?: Product,
  units?: number,
  segment?: CustomerGroup,
): void {
  if (!cents) return;
  const last = state.ledger.at(-1);
  if (
    kind === "wages" &&
    last?.kind === "wages" &&
    Math.floor(last.tick / DAY) === Math.floor(state.tick / DAY)
  ) {
    last.cents += cents;
    last.tick = state.tick;
  } else {
    state.ledger.push({
      tick: state.tick,
      kind,
      cents,
      product,
      units,
      ...(segment ? { segment } : {}),
    });
  }
  if (kind !== "cogs") state.funds += kind === "sales" ? cents : -cents;
}

export function totalsFor(state: State, from: number, to: number) {
  const totals = {
    purchase: 0,
    sales: 0,
    cogs: 0,
    wages: 0,
    build: 0,
    research: 0,
  };
  for (const entry of state.ledger) {
    if (entry.tick >= from && entry.tick < to)
      totals[entry.kind] += entry.cents;
  }
  return {
    ...totals,
    result:
      totals.sales -
      totals.cogs -
      totals.wages -
      totals.build -
      totals.research,
    cash:
      totals.sales -
      totals.purchase -
      totals.wages -
      totals.build -
      totals.research,
  };
}
