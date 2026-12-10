import assert from "node:assert/strict";
import test from "node:test";
import { actorFrame, actorsAt } from "../src/motion.ts";
import { createState, DEFAULT_LAYOUT } from "../src/model.ts";
import { ceo } from "./helpers.ts";

const ENTRANCE = DEFAULT_LAYOUT.entrance;
import type { Actor } from "../src/motion.ts";

test("figures occupy intermediate positions on the current leg, independently of the simulation tick", () => {
  const state = createState();
  const previous = actorsAt(state);
  ceo(state).point = { x: 5, y: 5 };
  const current = actorsAt(state);
  const [pose] = actorFrame(previous, current, 0.25, ENTRANCE);
  assert.deepEqual(pose.point, { x: 5, y: 5.75 });
  assert.equal(pose.moving, true);
  assert.deepEqual(ceo(state).point, { x: 5, y: 5 });
});

test("customers turn at the door when entering and keep walking outside when leaving", () => {
  const inside = { x: ENTRANCE.x - 1, y: ENTRANCE.y };
  const customer: Actor = {
    point: inside,
    color: "#b7834e",
    staff: false,
    carrying: false,
  };
  const incoming = new Map([["customer-1", customer]]);
  const outgoing = new Map([["customer-1", { ...customer, exiting: true }]]);
  const [approach] = actorFrame(new Map(), incoming, 0.25, ENTRANCE);
  const [entry] = actorFrame(new Map(), incoming, 0.75, ENTRANCE);
  const [departure] = actorFrame(outgoing, new Map(), 0.75, ENTRANCE);
  assert.deepEqual(approach.point, { x: ENTRANCE.x, y: ENTRANCE.y + 0.5 });
  assert.deepEqual(entry.point, { x: ENTRANCE.x - 0.5, y: ENTRANCE.y });
  assert.deepEqual(departure.point, approach.point);
});
