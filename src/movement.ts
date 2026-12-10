import {
  neighbors,
  path,
  same,
  storageDoor,
  throughWall,
  distance,
} from "./layout.ts";
import type { Customer, Point, State } from "./model.ts";

/** The next step towards `target`, the current tile when already there, or undefined. */
export function move(
  state: State,
  from: Point,
  target: Point,
  walls: Point[],
  occupied: Point[],
): Point | undefined {
  return (
    path(
      state.layout,
      from,
      target,
      [...walls, ...occupied],
      storageDoor(state.layout, state.furniture),
    )?.[0] ?? (same(from, target) ? from : undefined)
  );
}

/** Tiles taken by customers and by workers who are on duty. */
export function occupiedByPeople(
  state: State,
  excludedCustomer?: Customer,
): Point[] {
  return [
    ...state.customers
      .filter((customer) => customer !== excludedCustomer)
      .map((customer) => customer.point),
    ...state.workers
      .filter((worker) => worker.status !== "offDuty")
      .map((worker) => worker.point),
  ];
}

/** Free tiles next to `station` that are reachable through no wall, nearest to `from` first. */
export function approaches(
  state: State,
  station: Point,
  from: Point,
  reserved: Point[],
): Point[] {
  const door = storageDoor(state.layout, state.furniture);
  return neighbors(state.layout, station)
    .filter(
      (point) =>
        !throughWall(station, point, door) &&
        ![...state.furniture, ...reserved].some((blocked) =>
          same(point, blocked),
        ),
    )
    .sort((a, b) => distance(a, from) - distance(b, from));
}
