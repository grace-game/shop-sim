import { productPicture } from "./product-art.ts";
import {
  visibleCartons,
  type CartonContents,
  STOCKROOM_CAPACITY,
} from "./stockroom.ts";
import { CATALOG, isProduct, QUALITY } from "./model.ts";
import { checkoutPositions, same, storageDoor } from "./layout.ts";
import type {
  Fixture,
  Furniture,
  Layout,
  Point,
  Product,
  State,
} from "./model.ts";
import { actorFrame, type Actors } from "./motion.ts";
import type { Payment } from "./simulation.ts";

const X = 34;
const Y = 17;
const project = (x: number, y: number, z = 0): number[] => [
  418 + (x - y) * X,
  91 + (x + y) * Y - z,
];

function polygon(
  points: [number, number, number][],
  color: string,
  line = "",
): string {
  const shape = points.map(([x, y, z]) => project(x, y, z).join(",")).join(" ");
  return `<polygon points="${shape}" fill="${color}" ${line ? `stroke="${line}" stroke-width="0.9"` : ""}/>`;
}

function tile(
  x: number,
  y: number,
  color: string,
  line = "",
  z = 0,
  w = 1,
  h = 1,
): string {
  return polygon(
    [
      [x, y, z],
      [x + w, y, z],
      [x + w, y + h, z],
      [x, y + h, z],
    ],
    color,
    line,
  );
}

function box(
  x: number,
  y: number,
  w: number,
  h: number,
  z: number,
  base: number,
  colors: readonly [string, string, string],
): string {
  return (
    polygon(
      [
        [x, y + h, z],
        [x + w, y + h, z],
        [x + w, y + h, base],
        [x, y + h, base],
      ],
      colors[1],
    ) +
    polygon(
      [
        [x + w, y, z],
        [x + w, y + h, z],
        [x + w, y + h, base],
        [x + w, y, base],
      ],
      colors[2],
    ) +
    tile(x, y, colors[0], "", z, w, h)
  );
}

const wood = ["#d3a875", "#b58551", "#936e4a"] as const;
const carton = ["#eac48b", "#ce9e62", "#ae7e4c"] as const;
const merchandise = {
  green: ["#9dd49b", "#6ea77a", "#4b7757"],
  blue: ["#a6cdf0", "#70a1ce", "#527ca2"],
  yellow: ["#ffe299", "#dfb856", "#a8863b"],
  red: ["#f3a5a2", "#d36f6b", "#a24a4f"],
} as const;

function shelfSign(x: number, y: number, product: Product): string {
  const item = CATALOG[product];
  const [left, baseline] = project(x, y, 42);
  const color = QUALITY[item.grade].color;
  return `<g transform="translate(${left} ${baseline})">
    <path d="M-9 -5v7m18-7v7" stroke="#73563e" stroke-width="2.1"/>
    <rect x="-15" y="-25" width="30" height="22" rx="3.5" fill="#283e43" stroke="${color}" stroke-width="1.35"/>
    <g transform="translate(-12 -26)">${productPicture(item.base, 24)}</g>
  </g>`;
}

function fixture(
  item: Furniture,
  available: number,
  places?: ReturnType<typeof checkoutPositions>,
): string {
  if (item.kind === "checkout") {
    const staff = places?.staff;
    const acrossX = staff ? staff.x !== item.x : true;
    const direction = staff
      ? acrossX
        ? staff.x - item.x
        : staff.y - item.y
      : -1;
    const piece = (
      along: number,
      across: number,
      length: number,
      width: number,
      height: number,
      base: number,
      colors: readonly [string, string, string],
    ) =>
      acrossX
        ? box(
            item.x + along,
            item.y + across,
            length,
            width,
            height,
            base,
            colors,
          )
        : box(
            item.x + across,
            item.y + along,
            width,
            length,
            height,
            base,
            colors,
          );
    const rear = direction < 0 ? 0.11 : 0.64;
    const front = direction < 0 ? 0.43 : 0.13;
    return (
      piece(0.06, 0.07, 0.88, 0.86, 20, 0, ["#91aeb2", "#42666e", "#304f5a"]) +
      piece(front, 0.12, 0.43, 0.7, 21, 20, ["#394b50", "#2d4149", "#2a3948"]) +
      piece(rear, 0.16, 0.23, 0.3, 25, 20, ["#758c91", "#3f555f", "#30474e"]) +
      piece(rear + 0.03, 0.19, 0.14, 0.23, 32, 25, [
        "#b6e4d8",
        "#25444f",
        "#203541",
      ])
    );
  }
  const x = 0.06;
  const y = 0.12;
  const turn = (left: number, top: number, width: number, depth: number) => {
    switch (item.facing) {
      case "west":
        return [1 - top - depth, left, depth, width];
      case "north":
        return [1 - left - width, 1 - top - depth, width, depth];
      case "east":
        return [top, 1 - left - width, depth, width];
      default:
        return [left, top, width, depth];
    }
  };
  const piece = (
    left: number,
    top: number,
    width: number,
    depth: number,
    height: number,
    base: number,
    colors: readonly [string, string, string],
  ) => {
    const [tx, ty, w, h] = turn(left, top, width, depth);
    return box(item.x + tx, item.y + ty, w, h, height, base, colors);
  };
  const [signX, signY] = turn(x + 0.46, y + 0.29, 0, 0);
  if (item.kind === "advice")
    return (
      piece(x, y, 0.8, 0.7, 12, 0, wood) +
      piece(x + 0.04, y + 0.05, 0.72, 0.55, 17, 12, [
        "#c5a18e",
        "#a88573",
        "#856c60",
      ])
    );
  const itemType = CATALOG[item.kind];
  const levels = [2, 15, 29];
  const back = piece(x, y, 0.89, 0.15, 42, 0, wood);
  const facesAway = item.facing === "west" || item.facing === "north";
  return (
    (facesAway ? "" : back) +
    levels
      .map((level, index) => {
        const shelf = piece(x, y, 0.89, 0.72, level + 2, level - 1, wood);
        const products = Array.from(
          { length: Math.max(0, Math.min(3, available - index * 3)) },
          (_, i) =>
            piece(
              x + 0.07 + i * 0.27,
              y + 0.32,
              0.18,
              0.31,
              level + (itemType.base === "chips" ? 10 : 8),
              level + 2,
              merchandise[itemType.grade],
            ),
        );
        return shelf + products.join("");
      })
      .join("") +
    (facesAway ? back : "") +
    piece(x, y, 0.89, 0.72, 43, 41, [
      QUALITY[itemType.grade].color,
      wood[1],
      wood[2],
    ]) +
    shelfSign(item.x + signX, item.y + signY, item.kind)
  );
}

function person(color: string, staff: boolean): string {
  return `${staff ? '<rect x="-12" y="-29" width="24" height="34" fill="transparent" pointer-events="all"/>' : ""}<ellipse rx="9" ry="3.5" fill="#293d30" opacity=".19"/>
    ${staff ? '<ellipse rx="11" ry="5" fill="none" stroke="#fdf9e6" stroke-width="1.4"/>' : ""}
    <g data-body>
      <path data-leg="back" stroke="#2d4137" stroke-width="3" stroke-linecap="round"/>
      <path data-leg="front" stroke="#486054" stroke-width="3" stroke-linecap="round"/>
      <path d="M-5 -16q5-4 10 0l1 7q-6 5-12 0z" fill="${color}"/>
      <path data-arm fill="none" stroke="#af7b5b" stroke-width="2.3" stroke-linecap="round"/>
      <circle cy="-20" r="5" fill="#dca783"/>
      <path data-hair fill="#504237"/>
      <path data-crate d="m-4-12 10-2 2 6-10 2z" fill="#d3a875" stroke="#936e4a" stroke-width=".55"/>
    </g>
    ${staff ? '<g data-checkout-icon visibility="hidden" transform="translate(9 -30)"><rect x="-1" y="-9" width="17" height="15" rx="4" fill="#192c3b" stroke="var(--team-color)" stroke-width="1"/><path d="M4 -5h8v4H4zM2 0h12v3H2zM6 1.5h4" fill="none" stroke="var(--team-color)" stroke-width="1" stroke-linejoin="round"/></g>' : '<g data-advice-icon visibility="hidden" transform="translate(7 -36)"><rect x="-2" y="-6" width="14" height="13" rx="4" fill="#263741" stroke="var(--customer-color)" stroke-width="1"/><path d="M4.6 7l-4 3 .6-3M2.6-2a2.3 2.3 0 1 1 4.1 1.5C5.7.5 5 1 5 2m0 2v.1" fill="none" stroke="var(--customer-color)" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/></g>'}`;
}

function orderLayers(layer: SVGGElement): void {
  // Sort by the projected floor contact so actors can pass behind and in front of fixtures.
  const sorted = Array.from(layer.children).sort(
    (a, b) =>
      Number(a.getAttribute("data-depth")) -
      Number(b.getAttribute("data-depth")),
  );
  let next = layer.firstElementChild;
  for (const element of sorted) {
    if (element === next) next = next.nextElementSibling;
    else layer.insertBefore(element, next);
  }
}

export class SceneAnimation {
  private people = new Map<string, SVGGElement>();
  private headings = new Map<string, { side: number; away: boolean }>();
  private readonly layer: SVGGElement;
  private readonly tooltip =
    document.querySelector<HTMLElement>("#carton-tooltip")!;
  private hoverCarton?: SVGElement;

  constructor(
    private readonly svg: SVGSVGElement,
    private readonly entrance: Point,
  ) {
    this.layer = svg.querySelector<SVGGElement>("[data-scene-depth]")!;
    this.tooltip.hidden = true;
    svg.addEventListener("pointermove", (event) => {
      const carton = (event.target as Element).closest<SVGElement>(
        "[data-carton]",
      );
      if (carton) this.showCarton(carton, event.clientX, event.clientY);
      else this.hideCarton();
    });
    svg.addEventListener("pointerleave", () => this.hideCarton());
    svg.addEventListener("focusin", (event) => {
      const carton = (event.target as Element).closest<SVGElement>(
        "[data-carton]",
      );
      if (!carton) return;
      const bounds = carton.getBoundingClientRect();
      this.showCarton(carton, bounds.right, bounds.top);
    });
    svg.addEventListener("focusout", () => this.hideCarton());
  }

  updateStock(state: State): void {
    this.layer
      .querySelectorAll<SVGGElement>("[data-fixture-index]")
      .forEach((element) => {
        const item = state.furniture[Number(element.dataset.fixtureIndex)];
        if (!isProduct(item.kind)) return;
        const units = item.units;
        if (element.dataset.units === String(units)) return;
        element.dataset.units = String(units);
        element.innerHTML = fixture(item, units);
      });
    for (const [area, selector, limit] of [
      ["storage", "[data-stockroom-cargo]", STOCKROOM_CAPACITY],
      ["dock", "[data-dock-cargo]", 4],
    ] as const) {
      const group = this.svg.querySelector<SVGGElement>(selector)!;
      const contents = visibleCartons(state, area, limit);
      const signature = contents
        .map(({ product, units }) => `${product}:${units}`)
        .join(",");
      if (group.dataset.contents === signature) continue;
      if (this.hoverCarton && group.contains(this.hoverCarton))
        this.hideCarton();
      group.dataset.contents = signature;
      group.innerHTML =
        area === "storage" ? warehouseRacks(contents) : dockCartons(contents);
    }
  }

  private showCarton(carton: SVGElement, x: number, y: number): void {
    this.hoverCarton = carton;
    this.tooltip.textContent = carton.dataset.cartonLabel ?? "";
    this.tooltip.hidden = false;
    const rect = this.tooltip.getBoundingClientRect();
    this.tooltip.style.left = `${Math.max(6, Math.min(x + 13, window.innerWidth - rect.width - 6))}px`;
    const top =
      y + rect.height + 15 > window.innerHeight ? y - rect.height - 12 : y + 13;
    this.tooltip.style.top = `${Math.max(6, top)}px`;
  }

  private hideCarton(): void {
    this.hoverCarton = undefined;
    this.tooltip.hidden = true;
  }

  showPayment(payment: Payment): void {
    const [x, y] = project(payment.point.x + 0.5, payment.point.y + 0.5, 28);
    const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
    const amount = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "text",
    );
    group.setAttribute("transform", `translate(${x} ${y})`);
    amount.setAttribute("class", "payment-amount");
    amount.setAttribute("text-anchor", "middle");
    amount.dataset.paymentAmount = String(payment.cents);
    amount.textContent = new Intl.NumberFormat("de-DE", {
      style: "currency",
      currency: "EUR",
    }).format(payment.cents / 100);
    group.append(amount);
    this.svg.querySelector("[data-payments]")!.append(group);
    amount.addEventListener("animationend", () => group.remove(), {
      once: true,
    });
  }

  draw(
    previous: Actors,
    current: Actors,
    progress: number,
    tick: number,
  ): void {
    for (const [id, element] of this.people) {
      if (previous.has(id) || current.has(id)) continue;
      element.remove();
      this.people.delete(id);
      this.headings.delete(id);
    }
    for (const actor of actorFrame(
      previous,
      current,
      progress,
      this.entrance,
    )) {
      let element = this.people.get(actor.id);
      if (!element) {
        element = document.createElementNS("http://www.w3.org/2000/svg", "g");
        element.dataset.actor = actor.id;
        if (actor.staff && !this.svg.hasAttribute("data-build-mode")) {
          element.dataset.workerTarget = actor.id;
          element.setAttribute("role", "button");
          element.setAttribute("tabindex", "0");
          element.setAttribute(
            "aria-label",
            `${actor.label ?? actor.id} auswählen`,
          );
          element.setAttribute("aria-haspopup", "dialog");
        }
        element.innerHTML = person(actor.color, actor.staff);
        this.layer.append(element);
        this.people.set(actor.id, element);
      }
      const { x, y } = actor.point;
      const position = project(x + 0.5, y + 0.53);
      element.setAttribute("transform", `translate(${position.join(" ")})`);
      element.dataset.depth = String(x + y + 1.03);
      element.setAttribute("opacity", String(actor.opacity));
      element
        .querySelector("[data-advice-icon]")
        ?.setAttribute(
          "visibility",
          actor.askingAdvice && (!actor.moving || progress > 0.88)
            ? "visible"
            : "hidden",
        );
      element
        .querySelector("[data-checkout-icon]")
        ?.setAttribute(
          "visibility",
          actor.checkingOut && (!actor.moving || progress > 0.88)
            ? "visible"
            : "hidden",
        );
      if (actor.moving) {
        this.headings.set(actor.id, {
          side: Math.sign(actor.dx - actor.dy),
          away: actor.dx + actor.dy < 0,
        });
      }
      const heading = this.headings.get(actor.id) ?? { side: 1, away: false };
      const stride = actor.moving
        ? Math.sin((tick + progress) * Math.PI) * 4.3 * heading.side
        : 0;
      const lift = -Math.abs(stride) * 0.15;
      element
        .querySelector("[data-body]")!
        .setAttribute("transform", `translate(0 ${lift})`);
      element
        .querySelector('[data-leg="back"]')!
        .setAttribute("d", `M-2.5 -9L${-2.5 - stride} -1`);
      element
        .querySelector('[data-leg="front"]')!
        .setAttribute("d", `M2.5 -9L${2.5 + stride} -1`);
      element
        .querySelector("[data-arm]")!
        .setAttribute(
          "d",
          `M${heading.side * 4} -15l${actor.carrying ? heading.side * 2 : -stride * 0.68} 5`,
        );
      element
        .querySelector("[data-hair]")!
        .setAttribute(
          "d",
          heading.away
            ? "M-5 -21q0-7 7-4l3 4v3q-5 3-10 0z"
            : "M-5 -21q0-7 7-4l3 4q-3-2-10 0",
        );
      element
        .querySelector("[data-crate]")!
        .setAttribute("visibility", actor.carrying ? "visible" : "hidden");
    }
    orderLayers(this.layer);
  }
}

function floorMarker(point: Point, type: "team" | "customer"): string {
  return `<g data-checkout-spot="${type}">${tile(point.x + 0.08, point.y + 0.08, `var(--${type}-color)`, "#667a70", 0.35, 0.84, 0.84)}</g>`;
}

const rackRows = [0, 1, 5, 6];
const rackFrame = ["#9aafb0", "#64767a", "#485d65"] as const;
const rackDeck = ["#bba181", "#8d755a", "#6f604d"] as const;

function drawCarton(
  { product, units }: CartonContents,
  x: number,
  y: number,
  base: number,
): string {
  const item = CATALOG[product];
  const unitLabel = item.base === "sneakers" ? "Paar" : "Packungen";
  const label = `${item.name} · ${QUALITY[item.grade].label} · ${units} / ${item.transportUnits} ${unitLabel}`;
  return `<g data-carton data-carton-label="${label}" tabindex="0" role="img" aria-label="${label}">
    ${box(x, y, 0.39, 0.32, base + 11, base, carton)}
    ${tile(x + 0.15, y, QUALITY[item.grade].color, "", base + 11.2, 0.07, 0.32)}
  </g>`;
}

function warehouseRacks(contents: CartonContents[]): string {
  return rackRows
    .map((row, rackIndex) => {
      const slots = contents.slice(rackIndex * 4, rackIndex * 4 + 4);
      const rear =
        box(0.055, row + 0.045, 0.07, 0.07, 49, 0, rackFrame) +
        box(0.055, row + 0.84, 0.07, 0.07, 49, 0, rackFrame);
      const tiers = [12, 37]
        .map((height, tier) => {
          const board = box(
            0.095,
            row + 0.06,
            0.64,
            0.85,
            height,
            height - 2,
            rackDeck,
          );
          const boxes = slots
            .slice(tier * 2, tier * 2 + 2)
            .map((contents, position) =>
              drawCarton(contents, 0.28, row + 0.122 + position * 0.37, height),
            )
            .join("");
          return board + boxes;
        })
        .join("");
      const front =
        box(0.69, row + 0.045, 0.06, 0.06, 48, 0, rackFrame) +
        box(0.69, row + 0.84, 0.06, 0.06, 48, 0, rackFrame);
      return `<g data-stockroom-rack>${rear}${tiers}${front}</g>`;
    })
    .join("");
}

function dockCartons(contents: CartonContents[]): string {
  return contents
    .map((carton, index) =>
      drawCarton(
        carton,
        0.06 + (index % 2) * 0.43,
        2.08 + Math.floor(index / 2) * 0.4,
        0,
      ),
    )
    .join("");
}

function storagePartition(layout: Layout, door: number): string {
  const material = ["#dce4ca", "#adbda1", "#8ba48d"] as const;
  const frame = ["#eac88a", "#b9925b", "#886d4d"] as const;
  return Array.from({ length: layout.height }, (_, y) => {
    if (y === door) {
      return `<g data-storage-door data-depth="${y + 1.5}">${box(0.93, y, 0.14, 0.08, 20, 0, frame)}
        ${box(0.93, y + 0.92, 0.14, 0.08, 20, 0, frame)}</g>`;
    }
    return `<g data-depth="${y + 1.5}">${box(0.94, y, 0.12, 1, 18, 0, material)}</g>`;
  }).join("");
}

export function drawScene(
  state: State,
  build: Fixture | null,
  moving: number | null = null,
): string {
  const selectingTile = build !== null || moving !== null;
  const layout = state.layout;
  const { width, height, entrance, dock, backroom } = layout;
  const door = storageDoor(layout, state.furniture);
  const counters = state.furniture.map((item) =>
    item.kind === "checkout"
      ? checkoutPositions(layout, item, state.furniture, door)
      : undefined,
  );
  let deck = "";
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x === dock.x && y === dock.y) {
        deck += `<g data-floor-area="delivery" role="img" aria-label="Wareneingang">
          ${tile(x, y, "#cf987f", "#9d6854")}
          ${tile(x + 0.06, y + 0.06, "#dba68d", "#9d6854", 0.2, 0.88, 0.88)}
        </g>`;
      } else if (x === 0) {
        deck += `<g data-floor-area="storage">${tile(x, y, y % 2 ? "#9db391" : "#a8bd9b", "#869e80")}</g>`;
      } else {
        deck += tile(x, y, (x + y) % 2 ? "#eadcc0" : "#eee2ca", "#dccdb0");
      }
    }
  }
  const furniture = state.furniture
    .map((item, index) => {
      const units = item.units;
      const label = isProduct(item.kind)
        ? `Regal ${CATALOG[item.kind].name} ${QUALITY[CATALOG[item.kind].grade].label}`
        : item.kind === "checkout"
          ? "Kasse"
          : "Beratungsplatz";
      const shelf = isProduct(item.kind) ? `data-shelf-target="${index}"` : "";
      const target = selectingTile
        ? ""
        : `${shelf} data-fixture-target="${index}" role="button" tabindex="0" aria-haspopup="dialog" aria-label="${label} auswählen"`;
      return `<g ${target} data-fixture-index="${index}" data-units="${units}" data-depth="${item.x + item.y + 1.15}">${fixture(item, units, counters[index])}</g>`;
    })
    .join("");
  const [entranceX, entranceY] = project(entrance.x + 0.5, entrance.y + 1.65);
  const entranceMarker = tile(
    entrance.x + 0.06,
    entrance.y + 0.06,
    "#aabfa3",
    "",
    0.4,
    0.88,
    0.88,
  );
  const checkoutMarkers = counters
    .map((places) =>
      places
        ? floorMarker(places.customer, "customer") +
          floorMarker(places.staff, "team")
        : "",
    )
    .join("");
  const threshold = tile(0.87, door + 0.08, "#c8a572", "", 0.3, 0.26, 0.84);
  let hitbox = "";
  if (selectingTile) {
    const blocked = [
      ...state.furniture.filter((_, index) => index !== moving),
      ...counters.flatMap((places, index) =>
        places && index !== moving ? [places.customer, places.staff] : [],
      ),
      dock,
      backroom,
      entrance,
    ];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (
          x === 0 ||
          (x === 1 && y === door) ||
          blocked.some((point) => same(point, { x, y }))
        )
          continue;
        const points = [
          [x, y],
          [x + 1, y],
          [x + 1, y + 1],
          [x, y + 1],
        ]
          .map(([tx, ty]) => project(tx, ty).join(","))
          .join(" ");
        hitbox += `<polygon points="${points}" class="build-tile" role="button" tabindex="0" data-tile="${x},${y}" aria-label="${moving === null ? "Baufeld" : "Zielfeld"} ${x + 1}, ${y + 1}"/>`;
      }
  }
  return `<svg viewBox="119 14 669 416" class="scene-svg" role="group" ${selectingTile ? "data-build-mode" : ""} aria-label="Isometrische Ansicht der Filiale">
    <defs>
      <filter id="floor-shadow" x="0%" y="-30%" width="110%" height="160%"><feDropShadow dx="0" dy="13" stdDeviation="11" flood-color="#090e17" flood-opacity=".54"/></filter>
    </defs>
    ${tile(-0.15, -0.15, "#223b3b", "#4b5c55", -15, width + 0.3, height + 0.3)}
    ${tile(width - 0.02, 0, "#50665e", "", -13, 0.18, height)}
    ${tile(0, height - 0.02, "#526b62", "", -13, width, 0.18)}
    ${tile(entrance.x - 1, height, "#779085", "#a4ad97", -10, 3, 1.04)}
    <g filter="url(#floor-shadow)">${box(0, 0, width, height, 0, -13, ["#eadfc7", "#ae9a77", "#867554"])}</g>
    ${deck}${entranceMarker}${threshold}${checkoutMarkers}
    ${polygon(
      [
        [0, 0, 0],
        [width, 0, 0],
        [width, 0, 43],
        [0, 0, 43],
      ],
      "#c6d3b8",
      "#b3c5a8",
    )}
    ${polygon(
      [
        [0, 0, 0],
        [0, height, 0],
        [0, height, 43],
        [0, 0, 43],
      ],
      "#d9e3cb",
      "#b9c9af",
    )}
    ${polygon(
      [
        [0, 0, 43],
        [width, 0, 43],
        [width, 0.15, 43],
        [0, 0.15, 43],
      ],
      "#f3f4df",
    )}
    ${polygon(
      [
        [0, 0, 43],
        [0, height, 43],
        [0.15, height, 43],
        [0.15, 0, 43],
      ],
      "#f1f3df",
    )}
    ${[2.2, 4.2, 6.2, 8.2]
      .map((x) =>
        polygon(
          [
            [x, 0.018, 13],
            [x + 1.2, 0.018, 13],
            [x + 1.2, 0.018, 34],
            [x, 0.018, 34],
          ],
          "#e6f1dc",
          "#9eb69c",
        ),
      )
      .join("")}
    <g data-stockroom-cargo></g>
    <g data-dock-cargo></g>
    <g data-scene-depth>${storagePartition(layout, door)}${furniture}</g>
    ${tile(entrance.x - 0.5, entrance.y + 0.72, "#61836c", "", 0.5, 1.8, 0.22)}
    <text x="${entranceX}" y="${entranceY}" text-anchor="middle" fill="#edf0d8" stroke="#40574e" stroke-width="1.2" paint-order="stroke" font-size="9" font-weight="700" letter-spacing="1.25">EINGANG</text>
    ${hitbox}<g data-payments pointer-events="none"></g>
  </svg>`;
}
