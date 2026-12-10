import type { Layout, Point, State } from "./model.ts";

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

export function path(
  layout: Layout,
  from: Point,
  to: Point,
  blocked: Point[],
  door = layout.doorRow,
): Point[] | null {
  const key = (p: Point) => p.y * layout.width + p.x;
  const frontier = [{ point: from, steps: [] as Point[] }];
  const best = new Map<number, number>([[key(from), 0]]);
  const forbidden = new Set(blocked.map(key));
  while (frontier.length) {
    frontier.sort(
      (a, b) =>
        a.steps.length +
        distance(a.point, to) -
        b.steps.length -
        distance(b.point, to),
    );
    const current = frontier.shift()!;
    if (same(current.point, to)) return current.steps;
    for (const next of neighbors(layout, current.point)) {
      const cost = current.steps.length + 1;
      if (throughWall(current.point, next, door)) continue;
      if (forbidden.has(key(next)) || cost >= (best.get(key(next)) ?? Infinity))
        continue;
      best.set(key(next), cost);
      frontier.push({ point: next, steps: [...current.steps, next] });
    }
  }
  return null;
}

export function checkoutPositions(
  layout: Layout,
  counter: Point,
  furniture: readonly Point[],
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
  point: Point & { kind?: State["furniture"][number]["kind"] },
): string | undefined {
  const layout = state.layout;
  if (!inBounds(layout, point))
    return "Dieses Feld liegt außerhalb der Filiale.";
  const blocked = [...state.furniture, point];
  const door = storageDoor(layout, state.furniture);
  if (point.x === 0 || (point.x === 1 && point.y === door))
    return "Das Lager und die Lagertür müssen frei bleiben.";
  const counters = state.furniture.filter((item) => item.kind === "checkout");
  const counterPlaces = counters.flatMap((item) => {
    const positions = checkoutPositions(layout, item, state.furniture, door);
    return positions ? [positions.customer, positions.staff] : [];
  });
  if (counterPlaces.some((tile) => same(tile, point)))
    return "Der feste Kassenplatz muss frei bleiben.";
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
    state.furniture.some((item) => same(item, point)) ||
    occupied.some((item) => same(item, point))
  ) {
    return "Dieses Feld ist belegt oder ein fester Zugang.";
  }
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = { x, y };
      if (
        !blocked.some((item) => same(item, tile)) &&
        path(layout, layout.entrance, tile, blocked, door) === null
      ) {
        return "Der Bau würde einen Zugang blockieren.";
      }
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
