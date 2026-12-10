import { CATALOG, workerById } from "../src/model.ts";
import type { Product, State, Worker } from "../src/model.ts";

export function ceo(state: State): Worker {
  return workerById(state, "ceo")!;
}

export function staff(state: State): Worker {
  return workerById(state, "staff")!;
}

/** Fills the shelves of a product in fixture order, like a freshly stocked store. */
export function setShelf(state: State, product: Product, units: number): void {
  let remaining = units;
  for (const shelf of state.furniture.filter((item) => item.kind === product)) {
    shelf.units = Math.min(remaining, CATALOG[product].shelfUnits);
    remaining -= shelf.units;
  }
}

const products = [
  "chips-green",
  "chips",
  "chips-yellow",
  "chips-red",
  "sneakers-green",
  "sneakers",
  "sneakers-yellow",
  "sneakers-red",
] as const;
const record = <T>(make: (id: string) => T) =>
  Object.fromEntries(products.map((id) => [id, make(id)]));

/** A representative save in format 4, the last format before worker lists and step tasks. */
export function legacySnapshot(version: 1 | 2 | 3 | 4 = 4) {
  return {
    version,
    tick: 540,
    seed: 81233,
    nextId: 1,
    paused: true,
    funds: 200000,
    inventory: {
      ...record((id) => ({
        shelf: 0,
        backroom: 0,
        value: 0,
        price: CATALOG[id as Product].price,
      })),
      chips: { shelf: 24, backroom: 0, price: 150, value: 24 * 70 },
      sneakers: { shelf: 8, backroom: 0, price: 4500, value: 8 * 2200 },
    } as Record<
      string,
      { shelf: number; backroom: number; value: number; price: number }
    >,
    furniture: [
      { x: 2, y: 2, kind: "chips", units: 24 },
      { x: 5, y: 2, kind: "sneakers", units: 8 },
      { x: 6, y: 5, kind: "checkout" },
    ] as { x: number; y: number; kind: string; units?: number }[],
    weeks: {},
    exceptions: {},
    customers: [] as unknown[],
    deliveries: [] as {
      id: number;
      product: string;
      units: number;
      cost: number;
      arrival: number;
      stage: string;
    }[],
    ledger: [] as unknown[],
    loss: [] as unknown[],
    availability: record(() => ({ saleable: [], soldOut: [] })),
    reputation: { snacks: {}, shoes: {} } as unknown,
    workers: {
      ceo: {
        point: { x: 5, y: 6 },
        role: "auto",
        speed: 1,
        advice: 3,
        task: null as unknown,
        impeded: 0,
        status: "Bereit",
      },
      staff: {
        point: { x: 7, y: 6 },
        role: "auto",
        speed: 2,
        advice: 4,
        task: null as unknown,
        impeded: 0,
        status: "Außer Dienst",
      },
    },
    cart: record(() => 0),
    researchUntil: null,
  };
}
