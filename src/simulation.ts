import { generateCustomer, nextCustomerStep } from "./customers.ts";
import { same } from "./layout.ts";
import { DAY } from "./model.ts";
import type { State, Worker } from "./model.ts";
import { occupiedByPeople } from "./movement.ts";
import { trackAvailability } from "./ordering.ts";
import { scheduleFor } from "./schedule.ts";
import { beginShift, workerTurn } from "./staff.ts";
import type { Payment } from "./tasks.ts";

export type { Payment };

export interface AdvanceOptions {
  onPayment?: (sale: Payment) => void;
  customerArrival?: (state: State) => void;
}

/** Advances the shared game clock minute by minute. Nothing happens while paused. */
export function advance(
  state: State,
  minutes: number,
  options: AdvanceOptions = {},
): void {
  if (state.paused || !Number.isSafeInteger(minutes) || minutes < 1) return;
  for (let elapsed = 0; elapsed < minutes; elapsed++) {
    state.tick++;
    for (const delivery of state.deliveries) {
      if (delivery.stage === "ordered" && delivery.arrival <= state.tick)
        delivery.stage = "dock";
    }
    const hours = scheduleFor(state, Math.floor(state.tick / DAY));
    const local = state.tick % DAY;
    const open = local >= hours.open && local < hours.close;
    const onShift = local >= hours.start && local < hours.end;
    if (onShift)
      for (const worker of state.workers)
        if (worker.kind === "employee") beginShift(state, worker);
    if (
      open &&
      !occupiedByPeople(state).some((point) =>
        same(point, state.layout.entrance),
      )
    ) {
      (options.customerArrival ?? generateCustomer)(state);
    }
    for (const customer of state.customers) nextCustomerStep(state, customer);
    state.customers = state.customers.filter(
      (customer) =>
        customer.stage !== "exit" ||
        !same(customer.point, state.layout.entrance),
    );
    // After closing, customers already inside may still finish their purchase.
    const finishingCustomers =
      !open && state.customers.some((customer) => customer.stage !== "exit");
    // Employees stay for them only if their shift reached closing time; that overtime is paid.
    const afterClose =
      finishingCustomers &&
      local >= hours.close &&
      hours.start < hours.end &&
      hours.end >= hours.close;
    const moved = new Set<Worker>();
    for (const worker of state.workers) {
      const ceo = worker.kind === "ceo";
      workerTurn(
        state,
        worker,
        ceo || onShift,
        ceo ? finishingCustomers : afterClose,
        moved,
        options.onPayment,
      );
    }
    if (open) trackAvailability(state);
  }
}
