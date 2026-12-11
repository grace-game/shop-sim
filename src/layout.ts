import { directions } from "./model.ts";
import type { Direction, Furniture, Layout, Point, State } from "./model.ts";

// The stockroom fills column 0. A wall separates it from the sales floor except at the doorway.
export function storageDoor(
  layout: Layout,
  furniture: readonly Point[],
): number {
  // Existing layouts may already occupy the preferred doorway.
  const below = Array.from(
    { length: Math.max(0, layout.height - layout.doorRow - 1) },
    (_, index) => layout.doorRow + 1 + index,
  );
  const above = Array.from(
    { length: Math.max(0, layout.doorRow - 1) },
    (_, index) => index + 1,
  );
  const rows = [layout.doorRow, ...below, ...above, 0];
  return (
    rows.find((y) => !furniture.some((item) => item.x < 2 && item.y === y)) ??
    layout.doorRow
  );
}

export function throughWall(from: Point, to: Point, door: number): boolean {
  return (
    Math.min(from.x, to.x) === 0 &&
    Math.max(from.x, to.x) === 1 &&
    from.y !== door
  );
}

export function same(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

export function inBounds(layout: Layout, p: Point): boolean {
  return (
    Number.isInteger(p.x) &&
    Number.isInteger(p.y) &&
    p.x >= 0 &&
    p.y >= 0 &&
    p.x < layout.width &&
    p.y < layout.height
  );
}

export function neighbors(layout: Layout, p: Point): Point[] {
  return [
    { x: p.x + 1, y: p.y },
    { x: p.x, y: p.y + 1 },
    { x: p.x - 1, y: p.y },
    { x: p.x, y: p.y - 1 },
  ].filter((next) => inBounds(layout, next));
}

export function distance(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function tileKey(layout: Layout, p: Point): number {
  return p.y * layout.width + p.x;
}

/** Extra obstacles that change from minute to minute, such as people. */
export type Blocked = (point: Point) => boolean;
const nothingBlocked: Blocked = () => false;

/**
 * Breadth-first search over walkable tiles, starting at `from`. Every step costs the same,
 * so the first visit of a tile is on a shortest route. Returns the predecessor of each
 * reached tile (-1 for the start, -2 for unreached tiles) and its walking distance.
 */
function search(
  layout: Layout,
  from: Point,
  blocked: readonly Point[],
  door: number,
  extra: Blocked,
  stopAt?: Point,
): { previous: Int32Array; distance: Int32Array } {
  const size = layout.width * layout.height;
  const forbidden = new Uint8Array(size);
  for (const p of blocked)
    if (inBounds(layout, p)) forbidden[tileKey(layout, p)] = 1;
  const previous = new Int32Array(size).fill(-2);
  const distance = new Int32Array(size).fill(-1);
  const start = tileKey(layout, from);
  previous[start] = -1;
  distance[start] = 0;
  const queue = [from];
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index];
    if (stopAt && same(current, stopAt)) break;
    for (const next of neighbors(layout, current)) {
      const key = tileKey(layout, next);
      if (
        previous[key] !== -2 ||
        forbidden[key] ||
        throughWall(current, next, door) ||
        extra(next)
      )
        continue;
      const here = tileKey(layout, current);
      previous[key] = here;
      distance[key] = distance[here] + 1;
      queue.push(next);
    }
  }
  return { previous, distance };
}

/** Shortest route without the start tile, or null when `to` cannot be reached. */
export function path(
  layout: Layout,
  from: Point,
  to: Point,
  blocked: readonly Point[],
  door = layout.doorRow,
  extra: Blocked = nothingBlocked,
): Point[] | null {
  if (same(from, to)) return [];
  const { previous } = search(layout, from, blocked, door, extra, to);
  let key = tileKey(layout, to);
  if (previous[key] === -2) return null;
  const route: Point[] = [];
  while (previous[key] !== -1) {
    route.push({ x: key % layout.width, y: Math.floor(key / layout.width) });
    key = previous[key];
  }
  return route.reverse();
}

/** Which tiles can be reached from `from`: one flood fill instead of a search per tile. */
export function reachable(
  layout: Layout,
  from: Point,
  blocked: readonly Point[],
  door = layout.doorRow,
): (point: Point) => boolean {
  const { distance } = search(layout, from, blocked, door, nothingBlocked);
  return (point) => distance[tileKey(layout, point)] >= 0;
}

/**
 * Walking distance of every tile to `target` (-1 where unreachable). Moves are symmetric,
 * so a search started at the target yields the distance from every tile to it.
 */
export function distanceField(
  layout: Layout,
  target: Point,
  blocked: readonly Point[],
  door = layout.doorRow,
): Int32Array {
  if (blocked.some((p) => same(p, target)))
    return new Int32Array(layout.width * layout.height).fill(-1);
  return search(layout, target, blocked, door, nothingBlocked).distance;
}

export function checkoutPositions(
  layout: Layout,
  counter: Point & { facing?: Direction },
  furniture: readonly (Point & { facing?: Direction })[],
  door = storageDoor(layout, furniture),
): { customer: Point; staff: Point } | undefined {
  const east = { x: counter.x + 1, y: counter.y };
  const west = { x: counter.x - 1, y: counter.y };
  const south = { x: counter.x, y: counter.y + 1 };
  const north = { x: counter.x, y: counter.y - 1 };
  const available = (point: Point) =>
    inBounds(layout, point) &&
    !throughWall(counter, point, door) &&
    !furniture.some((item) => same(item, point)) &&
    ![layout.entrance, layout.dock, layout.backroom].some((item) =>
      same(item, point),
    );
  const facing =
    counter.facing ?? furniture.find((item) => same(item, counter))?.facing;
  if (facing) {
    const sides = [east, south, west, north];
    const index = directions.indexOf(facing);
    const customer = sides[index];
    const staff = sides[(index + 2) % sides.length];
    if (available(customer) && available(staff)) return { customer, staff };
    return;
  }
  if (available(east) && available(west))
    return { customer: east, staff: west };
  if (available(south) && available(north))
    return { customer: south, staff: north };
  // Older saves can have a counter in a corner. Its two accessible sides still have fixed roles.
  const [customer, staff] = [east, south, west, north].filter(available);
  if (customer && staff) return { customer, staff };
}

export function buildError(
  state: State,
  point: Point & Partial<Pick<Furniture, "kind" | "facing">>,
  replacing?: Furniture,
): string | undefined {
  const layout = state.layout;
  if (!inBounds(layout, point))
    return "Dieses Feld liegt außerhalb der Filiale.";
  const remaining = state.furniture.filter((item) => item !== replacing);
  const blocked = [...remaining, point];
  const door = storageDoor(layout, blocked);
  if (
    point.x === 0 ||
    (point.x === 1 && point.y === storageDoor(layout, state.furniture))
  )
    return "Das Lager und die Lagertür müssen frei bleiben.";
  const counterPlaces: Point[] = [];
  for (const counter of remaining) {
    if (counter.kind !== "checkout") continue;
    const before = checkoutPositions(layout, counter, state.furniture);
    if (!before) continue;
    const after = checkoutPositions(layout, counter, blocked, door);
    if (
      !after ||
      !same(before.customer, after.customer) ||
      !same(before.staff, after.staff)
    )
      return "Der feste Kassenplatz muss frei bleiben.";
    counterPlaces.push(after.customer, after.staff);
  }
  if (point.kind === "checkout") {
    const positions = checkoutPositions(layout, point, blocked, door);
    if (
      !positions ||
      distance(positions.customer, positions.staff) !== 2 ||
      (positions.customer.x !== positions.staff.x &&
        positions.customer.y !== positions.staff.y) ||
      counterPlaces.some(
        (tile) => same(tile, positions.customer) || same(tile, positions.staff),
      )
    )
      return "Eine Kasse braucht gegenüberliegende, freie Plätze für Kunde und Personal.";
  }
  const occupied = [
    layout.entrance,
    layout.dock,
    layout.backroom,
    ...state.customers.map((c) => c.point),
    ...state.workers.flatMap((worker) => [
      worker.point,
      ...(worker.task ? [worker.task.steps[0].at] : []),
    ]),
  ];
  if (
    remaining.some((item) => same(item, point)) ||
    occupied.some((item) => same(item, point))
  ) {
    return "Dieses Feld ist belegt oder ein fester Zugang.";
  }
  const connected = reachable(layout, layout.entrance, blocked, door);
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = { x, y };
      if (!blocked.some((item) => same(item, tile)) && !connected(tile))
        return "Der Bau würde einen Zugang blockieren.";
    }
  }
  for (const item of blocked) {
    const free = neighbors(layout, item).filter(
      (tile) =>
        !throughWall(item, tile, door) &&
        !blocked.some((other) => same(tile, other)),
    );
    if (!free.length) return "Jede Einrichtung braucht einen freien Zugang.";
    if (
      item.kind === "advice" &&
      free.length === 1 &&
      (same(item, point) ||
        neighbors(layout, item).some((tile) => same(tile, point)))
    ) {
      return "Die Beratung braucht zwei freie Zugänge.";
    }
  }
}
