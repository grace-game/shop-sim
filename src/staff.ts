import { nextWork } from "./jobs.ts";
import {
  checkoutPositions,
  neighbors,
  same,
  storageDoor,
  throughWall,
} from "./layout.ts";
import { record } from "./ledger.ts";
import { CATALOG, isProduct, WAGE_PER_MINUTE, workerById } from "./model.ts";
import type { Point, Role, State, Work, Worker, WorkerId } from "./model.ts";
import { approaches, move, occupiedByPeople } from "./movement.ts";
import {
  deferTask,
  serviceStillValid,
  workOnStep,
  type PaymentListener,
} from "./tasks.ts";

/** Minutes without progress before a worker makes room or asks a colleague to. */
const GIVE_WAY_AFTER = 3;
/** Minutes without progress before a blocked task is deferred. */
const DEFER_AFTER = 8;

const TASK_LABELS = {
  receive: "Lieferung einlagern",
  unpack: "Ware auspacken",
  refill: "Regal nachfüllen",
  checkout: "Kassieren",
  advise: "Beraten",
} satisfies Record<Work["kind"], string>;

/** German status text for the interface. */
export function statusLabel(worker: Worker): string {
  switch (worker.status) {
    case "offDuty":
      return "Außer Dienst";
    case "ready":
      return "Bereit";
    case "waiting":
      return "Wartet auf freien Weg";
    case "deferred":
      return "Auftrag zurückgestellt · Zugang belegt";
    case "working":
      return worker.task ? TASK_LABELS[worker.task.kind] : "Bereit";
  }
}

export function setRole(state: State, id: WorkerId, role: Role): void {
  const worker = workerById(state, id);
  if (worker) worker.role = role;
}

export function requestRefill(
  state: State,
  id: WorkerId,
  point: Point,
): string | undefined {
  const worker = workerById(state, id);
  if (!worker) return "Diese Person ist nicht verfügbar.";
  const shelf = state.furniture.find((item) => same(item, point));
  if (!shelf || !isProduct(shelf.kind))
    return "Dieses Regal ist nicht verfügbar.";
  if (shelf.units >= CATALOG[shelf.kind].shelfUnits)
    return "Das Regal ist bereits voll.";
  if (!state.inventory[shelf.kind].backroom)
    return "Für dieses Regal ist keine Ware im Lager.";
  const taken = state.workers.some(
    (other) =>
      other !== worker &&
      ((other.requestedRefill && same(other.requestedRefill, point)) ||
        (other.task?.kind === "refill" && same(other.task.shelf, point))),
  );
  if (taken)
    return "Für dieses Regal ist bereits eine andere Person eingeteilt.";
  if (
    worker.task?.kind === "refill" &&
    same(worker.task.shelf, point) &&
    worker.task.steps[0].action !== "returnGoods"
  )
    return "Dieses Regal wird bereits von dieser Person aufgefüllt.";
  worker.requestedRefill = { x: shelf.x, y: shelf.y };
}

/** Employees whose shift begins step off a tile that a customer or colleague took meanwhile. */
export function beginShift(state: State, worker: Worker): void {
  if (worker.status !== "offDuty") return;
  const occupied = occupiedByPeople(state);
  if (occupied.some((point) => same(point, worker.point))) {
    const free = approaches(state, worker.point, worker.point, occupied)[0];
    if (free) worker.point = free;
  }
  worker.status = "ready";
}

function onDuty(worker: Worker): boolean {
  return worker.status !== "offDuty";
}

function standsOnCustomerSpot(state: State, worker: Worker): boolean {
  return state.furniture.some((item) => {
    const positions =
      item.kind === "checkout" &&
      checkoutPositions(state.layout, item, state.furniture);
    return positions && same(positions.customer, worker.point);
  });
}

function giveWay(
  state: State,
  worker: Worker,
  target: Point,
  occupied: Point[],
  moved: Set<Worker>,
): void {
  const door = storageDoor(state.layout, state.furniture);
  const colleagues = state.workers.filter(
    (other) => other !== worker && onDuty(other),
  );
  if (!colleagues.length) return;
  const blocker = colleagues.find(
    (other) => !other.task && !moved.has(other) && same(other.point, target),
  );
  if (blocker) {
    // An idle colleague standing on the work tile makes room.
    const free = neighbors(state.layout, blocker.point).find(
      (tile) =>
        !throughWall(blocker.point, tile, door) &&
        ![
          ...state.furniture,
          ...state.customers.map((customer) => customer.point),
          worker.point,
        ].some((blocked) => same(tile, blocked)),
    );
    if (free) {
      blocker.point = free;
      moved.add(blocker);
    }
    return;
  }
  // Otherwise this worker sidesteps to break a deadlock in a narrow aisle.
  const escape = neighbors(state.layout, worker.point).find(
    (tile) =>
      !throughWall(worker.point, tile, door) &&
      ![...state.furniture, ...occupied, target].some((blocked) =>
        same(tile, blocked),
      ),
  );
  if (escape) {
    worker.point = escape;
    moved.add(worker);
  }
}

/**
 * One minute for one worker. `active` means working time (the CEO always, employees on shift).
 * `finishing` lets a worker outside working time serve customers still in the store.
 */
export function workerTurn(
  state: State,
  worker: Worker,
  active: boolean,
  finishing: boolean,
  moved: Set<Worker>,
  onPayment: PaymentListener,
): void {
  if (!worker.task && (active || finishing))
    worker.task = nextWork(state, worker, !active || finishing) ?? null;
  const task = worker.task;
  if (worker.kind === "employee" && (active || task))
    record(state, "wages", WAGE_PER_MINUTE);
  worker.status = task ? "working" : active ? "ready" : "offDuty";
  if (state.tick % worker.speed || moved.has(worker)) return;
  if (!task) {
    if (active && standsOnCustomerSpot(state, worker)) {
      const occupied = occupiedByPeople(state);
      const free = approaches(state, worker.point, worker.point, occupied)[0];
      if (free) {
        worker.point = free;
        moved.add(worker);
      }
    }
    return;
  }
  if (!serviceStillValid(state, task)) {
    worker.task = null;
    return;
  }
  const target = task.steps[0].at;
  if (same(worker.point, target)) {
    worker.impeded = 0;
    workOnStep(state, worker, onPayment);
    return;
  }
  const occupied = [
    ...state.workers
      .filter((other) => other !== worker && onDuty(other))
      .map((other) => other.point),
    ...state.customers.map((customer) => customer.point),
  ];
  const step = move(state, worker.point, target, state.furniture, occupied);
  if (step) {
    worker.point = step;
    moved.add(worker);
    worker.impeded = 0;
    return;
  }
  worker.impeded++;
  worker.status = "waiting";
  if (worker.impeded >= GIVE_WAY_AFTER)
    giveWay(state, worker, target, occupied, moved);
  if (worker.impeded >= DEFER_AFTER) {
    worker.status = "deferred";
    deferTask(state, worker);
    worker.impeded = 0;
  }
}
