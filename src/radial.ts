import { icon, type Icon } from "./icons.ts";
import {
  CATALOG,
  isProduct,
  QUALITY,
  workerById,
  type Role,
  type State,
  type WorkerId,
} from "./model.ts";
import { statusLabel } from "./staff.ts";

export type RadialTarget = { worker: WorkerId } | { fixture: number };

const roles: { role: Role; label: string; icon: Icon }[] = [
  { role: "auto", label: "Automatisch", icon: "settings" },
  { role: "checkout", label: "Kasse", icon: "coin" },
  { role: "advice", label: "Beratung", icon: "team" },
  { role: "stock", label: "Lager", icon: "stock" },
];

export const workerName = (state: State, id: WorkerId) =>
  workerById(state, id)?.name ?? id;

export function radialDetails(state: State, target: RadialTarget) {
  if ("worker" in target) {
    const worker = workerById(state, target.worker);
    if (!worker) return;
    return {
      title: worker.name,
      status: statusLabel(worker),
      detail: worker.requestedRefill ? "Nachfüllen vorgemerkt" : "",
    };
  }
  const shelf = state.furniture[target.fixture];
  if (!shelf) return;
  if (!isProduct(shelf.kind))
    return {
      title: shelf.kind === "checkout" ? "Kasse" : "Beratungsplatz",
      status: "",
      detail: "",
    };
  const item = CATALOG[shelf.kind];
  return {
    title: `${item.name} · ${QUALITY[item.grade].label}`,
    status: `${shelf.units} / ${item.shelfUnits} im Regal`,
    detail: `${state.inventory[shelf.kind].backroom} im Lager`,
  };
}

export function radialMarkup(state: State, target: RadialTarget): string {
  const action = (
    position: string,
    label: string,
    symbol: Icon,
    command: string,
    pressed?: boolean,
  ) =>
    `<button type="button" class="radial-action radial-${position}" ${command}${pressed === undefined ? "" : ` aria-pressed="${pressed}"`}>${icon(symbol, 21)}<span>${label}</span></button>`;
  const actions =
    "worker" in target
      ? roles
          .map((item, index) =>
            action(
              ["north", "east", "south", "west"][index],
              item.label,
              item.icon,
              `data-radial-role="${item.role}"`,
              workerById(state, target.worker)?.role === item.role,
            ),
          )
          .join("")
      : isProduct(state.furniture[target.fixture].kind)
        ? state.workers
            .map((worker, index) =>
              action(
                ["west", "east", "north", "south"][index % 4],
                worker.kind === "ceo" ? "CEO" : worker.name,
                worker.kind === "ceo" ? "shelf" : "stock",
                `data-radial-refill="${safeAttribute(worker.id)}" aria-label="${safeAttribute(worker.name)} zum Nachfüllen einteilen"`,
              ),
            )
            .join("")
        : "";
  return `<div class="radial-hub">
    <strong id="radial-title"></strong><span id="radial-status"></span><small id="radial-detail"></small>
    <div class="radial-tools">${
      "fixture" in target
        ? `
      <button type="button" class="radial-close" data-radial-edit="move" aria-label="Verschieben" title="Verschieben">${icon("move", 15)}</button>
      <button type="button" class="radial-close" data-radial-edit="rotate" aria-label="Drehen" title="Drehen">${icon("rotate", 15)}</button>`
        : ""
    }
      <button type="button" class="radial-close" data-radial-close aria-label="Rundmenü schließen">${icon("close", 16)}</button></div>
  </div>${actions}`;
}

function safeAttribute(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
