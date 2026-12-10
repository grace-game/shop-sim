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

type Totals = Record<Entry["kind"], number>;

const emptyTotals = (): Totals => ({
  purchase: 0,
  sales: 0,
  cogs: 0,
  wages: 0,
  build: 0,
  research: 0,
});

/**
 * The ledger is sorted by tick and only grows. Apart from the running wage entry of the
 * current day, which `record` extends, no entry changes after booking.
 */
function firstIndexAt(ledger: readonly Entry[], tick: number): number {
  let low = 0;
  let high = ledger.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ledger[middle].tick < tick) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Entries with `from <= tick < to`, found by binary search. */
export function entriesBetween(
  state: State,
  from: number,
  to: number,
): Entry[] {
  return state.ledger.slice(
    firstIndexAt(state.ledger, from),
    firstIndexAt(state.ledger, to),
  );
}

interface DayIndex {
  /** Number of leading entries summed into `days`; the last entry is never included. */
  counted: number;
  days: Map<number, Totals>;
}

// Daily totals of every entry except the last, which may still grow. Built incrementally.
const dayIndexes = new WeakMap<Entry[], DayIndex>();

function dailyTotals(ledger: Entry[]): Map<number, Totals> {
  let index = dayIndexes.get(ledger);
  if (!index) {
    index = { counted: 0, days: new Map() };
    dayIndexes.set(ledger, index);
  }
  for (; index.counted < ledger.length - 1; index.counted++) {
    const entry = ledger[index.counted];
    const day = Math.floor(entry.tick / DAY);
    let totals = index.days.get(day);
    if (!totals) index.days.set(day, (totals = emptyTotals()));
    totals[entry.kind] += entry.cents;
  }
  return index.days;
}

function addEntries(totals: Totals, entries: readonly Entry[]): void {
  for (const entry of entries) totals[entry.kind] += entry.cents;
}

export function totalsFor(state: State, from: number, to: number) {
  const totals = emptyTotals();
  const firstDay = Math.ceil(from / DAY);
  const endDay = Math.floor(to / DAY);
  if (firstDay >= endDay) {
    addEntries(totals, entriesBetween(state, from, to));
  } else {
    // Whole days come from the daily index, the partial days at both ends from the entries.
    addEntries(totals, entriesBetween(state, from, firstDay * DAY));
    addEntries(totals, entriesBetween(state, endDay * DAY, to));
    const days = dailyTotals(state.ledger);
    for (let day = firstDay; day < endDay; day++) {
      const daily = days.get(day);
      if (daily)
        for (const kind of Object.keys(totals) as Entry["kind"][])
          totals[kind] += daily[kind];
    }
    const last = state.ledger.at(-1);
    if (last && last.tick >= firstDay * DAY && last.tick < endDay * DAY)
      totals[last.kind] += last.cents;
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
