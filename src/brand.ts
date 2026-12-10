import { shelfUnits } from "./inventory.ts";
import {
  BASE_PRODUCTS,
  CATALOG,
  CUSTOMER_GROUPS,
  PRODUCTS,
  QUALITY,
  random,
} from "./model.ts";
import type {
  BaseProduct,
  Customer,
  CustomerGroup,
  Grade,
  Product,
  ProductGroup,
  State,
} from "./model.ts";

interface Demand {
  weight: number;
  grades: readonly Grade[];
}

// Each group explicitly chooses articles. The order of its grades is its preference.
const DEMAND: Record<CustomerGroup, Partial<Record<BaseProduct, Demand>>> = {
  students: {
    chips: { weight: 5, grades: ["green", "blue"] },
    sneakers: { weight: 2, grades: ["blue", "green"] },
  },
  trades: { chips: { weight: 6, grades: ["blue", "green"] } },
  business: { sneakers: { weight: 4, grades: ["yellow", "blue", "red"] } },
  seniors: {
    chips: { weight: 3, grades: ["blue", "green"] },
    sneakers: { weight: 1, grades: ["blue", "yellow"] },
  },
  parents: {
    chips: { weight: 5, grades: ["blue", "green"] },
    sneakers: { weight: 2, grades: ["blue", "yellow", "green"] },
  },
  premium: { sneakers: { weight: 3, grades: ["red", "yellow"] } },
  tourists: {
    chips: { weight: 4, grades: ["yellow", "blue", "red"] },
    sneakers: { weight: 1, grades: ["blue", "yellow"] },
  },
};

export function brandPoints(
  state: State,
  group: ProductGroup,
  segment: CustomerGroup,
): number {
  return state.reputation[group][segment] ?? 0;
}

export function acceptsProduct(
  segment: CustomerGroup,
  product: Product,
): boolean {
  const item = CATALOG[product];
  return DEMAND[segment][item.base]?.grades.includes(item.grade) ?? false;
}

// At 100 reputation points interest and willingness to pay rise by 25 percent.
const POINTS_PER_FULL_FACTOR = 400;
export const MAX_BRAND_FACTOR = 1 + 100 / POINTS_PER_FULL_FACTOR;

export function brandFactor(
  state: State,
  group: ProductGroup,
  segment: CustomerGroup,
): number {
  return 1 + brandPoints(state, group, segment) / POINTS_PER_FULL_FACTOR;
}

export function willingnessFor(state: State, customer: Customer): number {
  const factor = customer.segment
    ? brandFactor(state, CATALOG[customer.product].groupId, customer.segment)
    : 1;
  return Math.min(customer.budget, Math.floor(customer.willingness * factor));
}

export function strengthenBrand(state: State, customer: Customer): void {
  if (!customer.segment || !acceptsProduct(customer.segment, customer.product))
    return;
  const item = CATALOG[customer.product];
  const scores = state.reputation[item.groupId];
  scores[customer.segment] = Math.min(
    100,
    brandPoints(state, item.groupId, customer.segment) +
      QUALITY[item.grade].reputation,
  );
}

export function customerDemand(state: State): {
  segment: CustomerGroup;
  product: Product;
} {
  const segment =
    CUSTOMER_GROUPS[Math.floor(random(state) * CUSTOMER_GROUPS.length)];
  const needs = BASE_PRODUCTS.flatMap((base) => {
    const demand = DEMAND[segment][base];
    return demand ? [{ base, ...demand }] : [];
  });
  const total = needs.reduce((sum, item) => sum + item.weight, 0);
  let roll = random(state) * total;
  const need = needs.find((item) => (roll -= item.weight) < 0)!;
  // The acceptable grades are ordered; geometric weights favour the first choice.
  let gradeIndex = Math.floor(-Math.log2(1 - random(state)));
  gradeIndex = Math.min(gradeIndex, need.grades.length - 1);
  const preferred = PRODUCTS.find(
    (sku) =>
      CATALOG[sku].base === need.base &&
      CATALOG[sku].grade === need.grades[gradeIndex],
  )!;
  return { segment, product: preferred };
}

export function alternativeGrade(state: State, customer: Customer): Product {
  const base = CATALOG[customer.product].base;
  if (!customer.segment || shelfUnits(state, customer.product))
    return customer.product;
  const grades = DEMAND[customer.segment][base]?.grades ?? [];
  for (const grade of grades) {
    const match = PRODUCTS.find(
      (id) =>
        CATALOG[id].base === base &&
        CATALOG[id].grade === grade &&
        shelfUnits(state, id) > 0 &&
        state.inventory[id].price <= willingnessFor(state, customer),
    );
    if (match) return match;
  }
  return customer.product;
}
