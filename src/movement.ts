import {
  distance,
  distanceField,
  neighbors,
  path,
  same,
  storageDoor,
  throughWall,
  tileKey,
  type Blocked,
} from "./layout.ts";
import type { Point, State } from "./model.ts";

export type { Blocked };
export const nobodyInTheWay: Blocked = () => false;

/**
 * Tiles taken by customers and by workers on duty. Built once per minute and updated
 * whenever someone moves, enters, leaves or starts or ends a shift.
 */
export class Occupancy {
  private readonly counts = new Map<number, number>();
  private readonly positions = new Map<object, number>();
  private readonly width: number;

  constructor(width: number) {
    this.width = width;
  }

  static of(state: State): Occupancy {
    const occupancy = new Occupancy(state.layout.width);
    for (const customer of state.customers) occupancy.place(customer);
    for (const worker of state.workers)
      occupancy.place(worker, worker.status !== "offDuty");
    return occupancy;
  }

  private key(point: Point): number {
    return point.y * this.width + point.x;
  }

  /** Records the actor at its current point, or removes it when it is not present. */
  place(actor: { point: Point }, present = true): void {
    const before = this.positions.get(actor);
    if (before !== undefined) {
      const left = (this.counts.get(before) ?? 1) - 1;
      if (left) this.counts.set(before, left);
      else this.counts.delete(before);
      this.positions.delete(actor);
    }
    if (!present) return;
    const key = this.key(actor.point);
    this.positions.set(actor, key);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }

  /** Adds customers that entered since the occupancy was built. */
  addNewcomers(state: State): void {
    for (const customer of state.customers)
      if (!this.positions.has(customer)) this.place(customer);
  }

  /** Whether someone other than `except` stands on the tile. */
  has(point: Point, except?: object): boolean {
    const key = this.key(point);
    const own = except && this.positions.get(except) === key ? 1 : 0;
    return (this.counts.get(key) ?? 0) - own > 0;
  }

  /** The obstacle test as seen by `actor`. */
  for(actor?: object): Blocked {
    return (point) => this.has(point, actor);
  }
}

/** Moves the actor and keeps the occupancy in step. */
export function relocate(
  occupancy: Occupancy,
  actor: { point: Point },
  point: Point,
): void {
  actor.point = point;
  occupancy.place(actor);
}

// Distance fields only depend on the layout and the furniture, so they are reused until
// something is built. The cache keeps the fields of one floor plan at a time.
let cachedPlan = "";
let cachedFields = new Map<number, Int32Array>();

function floorPlan(state: State, door: number): string {
  const { width, height } = state.layout;
  return `${width}x${height}:${door}:${state.furniture.map((item) => `${item.x},${item.y}`).join(";")}`;
}

function fieldTo(state: State, target: Point, door: number): Int32Array {
  const plan = floorPlan(state, door);
  if (plan !== cachedPlan) {
    cachedPlan = plan;
    cachedFields = new Map();
  }
  const key = tileKey(state.layout, target);
  let field = cachedFields.get(key);
  if (!field) {
    field = distanceField(state.layout, target, state.furniture, door);
    cachedFields.set(key, field);
  }
  return field;
}

/**
 * The next step towards `target`: the current tile when already there, or undefined when
 * the target is taken or cannot be reached. Figures follow the cached distance field
 * downhill. Only when a person stands on that shortest route do they search a detour.
 */
export function move(
  state: State,
  from: Point,
  target: Point,
  blocked: Blocked,
): Point | undefined {
  if (same(from, target)) return from;
  if (blocked(target)) return;
  const layout = state.layout;
  const door = storageDoor(layout, state.furniture);
  const field = fieldTo(state, target, door);
  if (field[tileKey(layout, from)] < 0) return;
  const downhill = (point: Point): Point => {
    const here = field[tileKey(layout, point)];
    return neighbors(layout, point).find(
      (next) =>
        field[tileKey(layout, next)] === here - 1 &&
        !throughWall(point, next, door),
    )!;
  };
  const first = downhill(from);
  let tile = first;
  while (!blocked(tile)) {
    if (same(tile, target)) return first;
    tile = downhill(tile);
  }
  return path(layout, from, target, state.furniture, door, blocked)?.[0];
}

/** Free tiles next to `station` that are reachable through no wall, nearest to `from` first. */
export function approaches(
  state: State,
  station: Point,
  from: Point,
  blocked: Blocked,
): Point[] {
  const door = storageDoor(state.layout, state.furniture);
  return neighbors(state.layout, station)
    .filter(
      (point) =>
        !throughWall(station, point, door) &&
        !state.furniture.some((item) => same(point, item)) &&
        !blocked(point),
    )
    .sort((a, b) => distance(a, from) - distance(b, from));
}
