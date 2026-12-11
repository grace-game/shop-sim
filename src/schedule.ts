import { CLOSED, DAY, DEFAULT_HOURS } from "./model.ts";
import type { DemandEvent, Schedule, State } from "./model.ts";

// Week numbers with a template, newest first. `editSchedule` replaces `state.weeks` instead of
// changing it, so the sorted keys can be cached per weeks object.
const sortedWeeks = new WeakMap<State["weeks"], number[]>();

function templateWeeks(state: State): number[] {
  let weeks = sortedWeeks.get(state.weeks);
  if (!weeks) {
    weeks = Object.keys(state.weeks)
      .map(Number)
      .sort((a, b) => b - a);
    sortedWeeks.set(state.weeks, weeks);
  }
  return weeks;
}

/** The recurring weekly template for a day, without one-off exceptions. */
export function templateFor(state: State, day: number): Schedule {
  const weekday = day % 7;
  const current = Math.floor(day / 7);
  const week = templateWeeks(state).find(
    (key) => key <= current && state.weeks[key][weekday],
  );
  if (week !== undefined) return state.weeks[week][weekday];
  return weekday === 6 ? CLOSED : DEFAULT_HOURS;
}

export function scheduleFor(state: State, day: number): Schedule {
  return state.exceptions[day] ?? templateFor(state, day);
}

export function editSchedule(
  state: State,
  day: number,
  proposed: Schedule,
  exception: boolean,
): string | undefined {
  const values = [proposed.open, proposed.close, proposed.start, proposed.end];
  if (
    !values.every((n) => Number.isInteger(n) && n >= 0 && n <= DAY) ||
    proposed.open > proposed.close ||
    proposed.start > proposed.end
  ) {
    return "Bitte gültige Zeiten mit Start vor Ende eingeben.";
  }
  const today = Math.floor(state.tick / DAY);
  const local = state.tick % DAY;
  if (!Number.isSafeInteger(day) || day < today)
    return "Vergangene Tage sind schreibgeschützt.";
  if (day === today) {
    const underlying = exception
      ? scheduleFor(state, day)
      : templateFor(state, day);
    if (
      (underlying.open !== proposed.open ||
        underlying.close !== proposed.close) &&
      ((underlying.open !== underlying.close && local >= underlying.open) ||
        (proposed.open !== proposed.close && local >= proposed.open))
    ) {
      return "Begonnene oder vergangene Öffnungszeiten lassen sich nicht ändern.";
    }
    if (
      (underlying.start !== proposed.start ||
        underlying.end !== proposed.end) &&
      ((underlying.start !== underlying.end && local >= underlying.start) ||
        (proposed.start !== proposed.end && local >= proposed.start))
    ) {
      return "Begonnene oder vergangene Schichten lassen sich nicht ändern.";
    }
  }
  if (exception) {
    state.exceptions[day] = proposed;
  } else {
    const week = Math.floor(day / 7);
    state.weeks = {
      ...state.weeks,
      [week]: { ...state.weeks[week], [day % 7]: proposed },
    };
  }
}

export function isOpen(state: State): boolean {
  const hours = scheduleFor(state, Math.floor(state.tick / DAY));
  const local = state.tick % DAY;
  return local >= hours.open && local < hours.close;
}

/** Event hours that overlap opening and the portions without scheduled employees. */
export function eventStaffing(state: State, day: number, event: DemandEvent) {
  const hours = scheduleFor(state, day);
  const dayStart = day * DAY;
  const from = Math.max(hours.open, event.start - dayStart);
  const to = Math.min(hours.close, event.end - dayStart);
  if (from >= to) return;

  if (
    hours.start === hours.end ||
    !state.workers.some(({ kind }) => kind === "employee")
  )
    return { gaps: [{ from, to }] };
  return {
    gaps: [
      { from, to: Math.min(to, hours.start) },
      { from: Math.max(from, hours.end), to },
    ].filter((gap) => gap.from < gap.to),
  };
}
