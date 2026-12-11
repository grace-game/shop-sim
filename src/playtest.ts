import { createState, DAY } from "./model.ts";
import type { State } from "./model.ts";
import { advance } from "./simulation.ts";

/** Replays the normal opening days with the default seed up to Thursday at noon. */
export function createFootballPlaytest(): State {
  const state = createState();
  const thursdayNoon = 3 * DAY + 12 * 60;
  state.paused = false;
  advance(state, thursdayNoon - state.tick);
  state.paused = true;
  return state;
}
