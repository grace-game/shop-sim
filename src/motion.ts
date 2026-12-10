import { same } from "./layout.ts";
import type { Point, State } from "./model.ts";
import { carriesGoods } from "./tasks.ts";

export interface Actor {
  point: Point;
  color: string;
  staff: boolean;
  /** Accessible name of a selectable team member. */
  label?: string;
  carrying: boolean;
  checkingOut?: boolean;
  askingAdvice?: boolean;
  exiting?: boolean;
}

export type Actors = Map<string, Actor>;

export function actorsAt(state: State): Actors {
  const actors: Actors = new Map(
    state.customers.map((customer) => [
      `customer-${customer.id}`,
      {
        point: customer.point,
        color: "var(--customer-color)",
        staff: false,
        carrying: false,
        exiting: customer.stage === "exit",
        askingAdvice: customer.stage === "advice",
      },
    ]),
  );
  for (const worker of state.workers) {
    if (worker.status === "offDuty") continue;
    const task = worker.task;
    actors.set(worker.id, {
      point: worker.point,
      color: "var(--team-color)",
      staff: true,
      label: worker.name,
      checkingOut:
        task?.kind === "checkout" && same(worker.point, task.steps[0].at),
      carrying: carriesGoods(state, task),
    });
  }
  return actors;
}

export function actorFrame(
  previous: Actors,
  current: Actors,
  progress: number,
  entrance: Point,
) {
  const outside: Point = { x: entrance.x, y: entrance.y + 1 };
  return [...new Set([...previous.keys(), ...current.keys()])].map((id) => {
    const before = previous.get(id);
    const after = current.get(id);
    const actor = (after ?? before)!;
    let from = before?.point ?? actor.point;
    let to = after?.point ?? from;
    let segmentProgress = progress;
    if (!before && !actor.staff) {
      // Walk from the pavement through the door before taking the first step inside.
      from = progress < 0.5 ? outside : entrance;
      to = progress < 0.5 ? entrance : actor.point;
      segmentProgress = progress < 0.5 ? progress * 2 : (progress - 0.5) * 2;
    } else if (!after && actor.exiting) {
      from = progress < 0.5 ? actor.point : entrance;
      to = progress < 0.5 ? entrance : outside;
      segmentProgress = progress < 0.5 ? progress * 2 : (progress - 0.5) * 2;
    }
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    return {
      ...actor,
      id,
      point: {
        x: from.x + dx * segmentProgress,
        y: from.y + dy * segmentProgress,
      },
      dx,
      dy,
      moving: !same(from, to),
      opacity: !after
        ? actor.exiting
          ? Math.min(1, (1 - progress) * 4)
          : 1 - progress
        : !before && actor.staff
          ? progress
          : 1,
    };
  });
}
