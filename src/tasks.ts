import { willingnessFor, strengthenBrand } from "./brand.ts";
import { leave, missingStockReason, SERVICE_PATIENCE } from "./customers.ts";
import { pickUp, shelfSpace, unitCost } from "./inventory.ts";
import {
  checkoutPositions,
  distance,
  same,
  storageDoor,
  throughWall,
} from "./layout.ts";
import { record } from "./ledger.ts";
import { CATALOG } from "./model.ts";
import type {
  Delivery,
  Point,
  State,
  StepAction,
  Work,
  Worker,
} from "./model.ts";
import { approaches, nobodyInTheWay, type Occupancy } from "./movement.ts";
import { stockroomUsage } from "./stockroom.ts";

export interface Payment {
  point: Point;
  cents: number;
}
export type PaymentListener = ((sale: Payment) => void) | undefined;

/** `next` continues with the following step, `done` ends the task. */
type Outcome = "next" | "done";

/** Moves as many units into the stockroom as fit and leaves the rest at the dock. */
function fitDelivery(state: State, delivery: Delivery): boolean {
  const capacity =
    stockroomUsage(state, delivery.id).free *
    CATALOG[delivery.product].transportUnits;
  if (!capacity) return false;
  if (delivery.units > capacity) {
    state.deliveries.push({
      ...delivery,
      id: state.nextId++,
      units: delivery.units - capacity,
      stage: "dock",
    });
    delivery.units = capacity;
  }
  return true;
}

function deliveryStep(
  state: State,
  task: Extract<Work, { delivery: number }>,
  action: StepAction,
): Outcome {
  const delivery = state.deliveries.find((item) => item.id === task.delivery);
  if (!delivery) return "done";
  if (action === "unpack") {
    state.inventory[delivery.product].backroom += delivery.units;
    state.deliveries = state.deliveries.filter((item) => item !== delivery);
    return "done";
  }
  if (action === "pickUpCarton") {
    if (delivery.stage !== "dock" || !fitDelivery(state, delivery))
      return "done";
    delivery.stage = "carried";
    return "next";
  }
  // storeCarton: the carton enters the stockroom value only once it is stored.
  if (fitDelivery(state, delivery)) {
    delivery.stage = "packed";
    state.inventory[delivery.product].value += delivery.cost * delivery.units;
  } else {
    delivery.stage = "dock";
  }
  return "done";
}

function returnStep(state: State): Work["steps"][number] {
  return {
    at: { ...state.layout.backroom },
    minutes: 1,
    action: "returnGoods",
  };
}

function refillStep(
  state: State,
  task: Extract<Work, { kind: "refill" }>,
  action: StepAction,
  occupancy: Occupancy,
): Outcome {
  const stock = state.inventory[task.product];
  if (action === "returnGoods") {
    stock.backroom += task.carried;
    task.carried = 0;
    return "done";
  }
  const shelf = state.furniture.find((item) => same(item, task.shelf));
  if (action === "fillShelf") {
    if (!shelf) {
      task.steps.push(returnStep(state));
      return "next";
    }
    shelf.units += task.carried;
    task.carried = 0;
    return "done";
  }
  // takeGoods: carry at most one transport load and no more than fits on the shelf.
  if (!shelf) return "done";
  const amount = Math.min(
    stock.backroom,
    shelfSpace(state, shelf),
    CATALOG[task.product].transportUnits,
  );
  const backroom = state.layout.backroom;
  const target =
    approaches(
      state,
      shelf,
      backroom,
      (point) => !same(point, backroom) && occupancy.has(point),
    )[0] ?? approaches(state, shelf, backroom, nobodyInTheWay)[0];
  if (!amount || !target) return "done";
  stock.backroom -= amount;
  task.carried = amount;
  task.steps.push({ at: target, minutes: 3, action: "fillShelf" });
  return "next";
}

function serviceStep(
  state: State,
  task: Extract<Work, { customer: number }>,
  onPayment: PaymentListener,
): Outcome {
  const customer = state.customers.find((item) => item.id === task.customer);
  if (!customer || customer.stage === "exit") return "done";
  const at = task.steps[0].at;
  if (task.kind === "advise") {
    if (
      customer.stage !== "advice" ||
      !same(task.station, customer.point) ||
      distance(customer.point, at) !== 1 ||
      throughWall(
        customer.point,
        at,
        storageDoor(state.layout, state.furniture),
      )
    )
      return "done";
    customer.stage = "checkout";
    customer.station = undefined;
    customer.deadline = state.tick + SERVICE_PATIENCE;
    return "done";
  }
  const positions = checkoutPositions(
    state.layout,
    task.station,
    state.furniture,
  );
  if (
    !positions ||
    !same(positions.customer, customer.point) ||
    !same(positions.staff, at)
  )
    return "done";
  const stock = state.inventory[customer.product];
  // Legacy customers without a recorded pickup may still collect at checkout.
  if (!customer.pickedFrom) {
    const shelf = state.furniture.find(
      (item) => item.kind === customer.product && item.units > 0,
    );
    if (!shelf) {
      leave(state, customer, missingStockReason(state, customer));
      return "done";
    }
    pickUp(customer, shelf);
  }
  if (stock.price > willingnessFor(state, customer))
    leave(state, customer, "price");
  else {
    // The unpaid unit still counts toward the average cost until the sale.
    const cogs = unitCost(state, customer.product);
    stock.value -= cogs;
    customer.pickedFrom = undefined;
    record(state, "sales", stock.price, customer.product, 1, customer.segment);
    record(state, "cogs", cogs, customer.product, 1, customer.segment);
    strengthenBrand(state, customer);
    leave(state, customer);
    onPayment?.({ point: customer.point, cents: stock.price });
  }
  return "done";
}

/** Works one minute on the current step at its location and performs the step when due. */
export function workOnStep(
  state: State,
  worker: Worker,
  onPayment: PaymentListener,
  occupancy: Occupancy,
): void {
  const task = worker.task!;
  const step = task.steps[0];
  step.minutes = Math.max(0, step.minutes - 1);
  if (step.minutes > 0) return;
  const outcome =
    "delivery" in task
      ? deliveryStep(state, task, step.action)
      : "customer" in task
        ? serviceStep(state, task, onPayment)
        : refillStep(state, task, step.action, occupancy);
  task.steps.shift();
  if (outcome === "done" || !task.steps.length) worker.task = null;
}

/** Gives up a blocked task. Goods in hand are brought back so no unit is lost. */
export function deferTask(state: State, worker: Worker): void {
  const task = worker.task;
  if (!task) return;
  if (task.kind === "receive") {
    const delivery = state.deliveries.find((item) => item.id === task.delivery);
    if (delivery?.stage === "carried") delivery.stage = "dock";
  }
  if (task.kind === "refill" && task.carried) task.steps = [returnStep(state)];
  else worker.task = null;
}

/** Whether a service task still matches its customer and station. */
export function serviceStillValid(state: State, task: Work): boolean {
  if (task.kind !== "checkout" && task.kind !== "advise") return true;
  const at = task.steps[0].at;
  if (task.kind === "checkout") {
    const positions = checkoutPositions(
      state.layout,
      task.station,
      state.furniture,
    );
    if (!positions || !same(positions.staff, at)) return false;
  }
  return state.customers.some((customer) => {
    if (customer.id !== task.customer) return false;
    if (task.kind === "checkout") return customer.stage === "checkout";
    return (
      customer.stage === "advice" &&
      same(task.station, customer.point) &&
      distance(at, customer.point) === 1
    );
  });
}

export function carriesGoods(state: State, task: Work | null): boolean {
  if (task?.kind === "refill") return task.carried > 0;
  if (task?.kind === "receive")
    return state.deliveries.some(
      (delivery) =>
        delivery.id === task.delivery && delivery.stage === "carried",
    );
  return false;
}
