import { productPicture } from "./product-art.ts";
import {
  cartonCount,
  STOCKROOM_CAPACITY,
  stockroomUsage,
} from "./stockroom.ts";
import { acceptsProduct, brandPoints } from "./brand.ts";
import { icon, type Icon } from "./icons.ts";
import {
  BASE_PRODUCTS,
  CATALOG,
  CUSTOMER_GROUPS,
  GRADES,
  GROUP_LABELS,
  isProduct,
  QUALITY,
  DAY,
  FURNITURE_COST,
  PRODUCTS,
  PRODUCT_GROUPS,
  PRODUCT_GROUP_NAMES,
  RESEARCH_COST,
  RESEARCH_TIME,
  WEEK,
} from "./model.ts";
import type {
  BaseProduct,
  CustomerGroup,
  DemandEvent,
  Fixture,
  Grade,
  LossReason,
  Product,
  ProductGroup,
  Role,
  State,
} from "./model.ts";
import { eventReport, featuredEvent } from "./calendar.ts";
import {
  inCustomerBaskets,
  inRefillTransit,
  shelfCapacity,
  shelfUnits,
  unitCost,
  valuedUnits,
} from "./inventory.ts";
import {
  articleSalesFor,
  entriesBetween,
  latestCashEntries,
  totalsFor,
} from "./ledger.ts";
import {
  expectedArrival,
  orderTotal,
  recentSold,
  soldOutMinutes,
} from "./ordering.ts";
import { forecast, researched } from "./research.ts";
import { eventStaffing, isOpen, scheduleFor } from "./schedule.ts";
import { statusLabel } from "./staff.ts";

export const nav = {
  build: { label: "Bauen", icon: "hammer" },
  stock: { label: "Einkauf", icon: "truck" },
  inventory: { label: "Lager", icon: "stock" },
  planning: { label: "Dienstplan", icon: "team" },
  calendar: { label: "Kalender", icon: "calendar" },
  finance: { label: "Finanzen", icon: "chart" },
  research: { label: "Forschung", icon: "research" },
  team: { label: "Personal", icon: "team" },
  brand: { label: "Marke", icon: "star" },
  settings: { label: "Spielmenü", icon: "settings" },
} satisfies Record<string, { label: string; icon: Icon }>;
export type View = keyof typeof nav;

function fixtureName(fixture: Fixture): string {
  if (!isProduct(fixture))
    return fixture === "checkout" ? "Kasse" : "Beratungsplatz";
  return CATALOG[fixture].base === "chips" ? "Snackregal" : "Schuhregal";
}

function qualityBadge(grade: Grade, showColor = false): string {
  const quality = QUALITY[grade];
  return `<span class="quality-badge"><i style="--quality:${quality.color}"></i>${quality.label}${showColor ? ` · ${quality.colorName}` : ""}</span>`;
}

function productLabel(product: Product): string {
  const item = CATALOG[product];
  return `<span class="product-label">${productPicture(item.base, 21)} ${item.name} ${qualityBadge(item.grade)}</span>`;
}

const roles: Record<Role, string> = {
  auto: "Automatisch",
  checkout: "Kasse",
  advice: "Beratung",
  stock: "Lager und Nachfüllen",
};
const losses: Record<LossReason, string> = {
  assortment: "Artikel fehlt im Sortiment",
  quality: "Passende Qualität fehlt",
  soldOut: "Ausverkauft",
  backroom: "Nur im Lager",
  price: "Preis zu hoch",
  advice: "Beratung zu spät",
  checkout: "Kasse zu spät",
};
const stages = {
  ordered: "Bestellt",
  dock: "Im Lieferbereich",
  carried: "Wird eingelagert",
  packed: "Im Lager · verpackt",
};
const bookingTypes = {
  purchase: "Wareneinkauf",
  sales: "Verkauf",
  wages: "Lohn",
  build: "Ladenbau",
  research: "Forschung",
};

const currency = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
});
export const money = (cents: number) => currency.format(cents / 100);
const dayNames = [
  "Montag",
  "Dienstag",
  "Mittwoch",
  "Donnerstag",
  "Freitag",
  "Samstag",
  "Sonntag",
];
export const dayName = (day: number) => dayNames[day % 7];
const d2 = (n: number) => String(n).padStart(2, "0");
export const clock = (minute: number) =>
  `${d2(Math.floor(minute / 60))}:${d2(minute % 60)}`;
export const time = (tick: number) => clock(tick % DAY);
const date = (tick: number) =>
  `${dayName(Math.floor(tick / DAY))}, ${time(tick)}`;
const duration = (minutes: number) =>
  `${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.`;
function safe(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function commandDock(): string {
  const commands = [
    "build",
    "stock",
    "inventory",
    "planning",
    "calendar",
    "finance",
    "research",
  ] as const;
  return commands
    .map((id) => {
      const { icon: symbol, label } = nav[id];
      return `<button type="button" class="command" data-view="${id}" aria-haspopup="dialog">
      <span class="command-icon">${icon(symbol, 25)}</span><span>${label}</span>
    </button>`;
    })
    .join("");
}

function metric(
  title: string,
  value: string | number,
  symbol: Icon,
  detail?: string,
): string {
  return `<article class="metric"><div class="metric-icon">${icon(symbol, 19)}</div><div><div class="metric-label">${title}</div><strong>${value}</strong>${detail ? `<small>${detail}</small>` : ""}</div></article>`;
}

function sectionHeader(title: string, description?: string): string {
  return `<div class="section-title"><h1>${title}</h1>${description ? `<p>${description}</p>` : ""}</div>`;
}

function eventProducts(event: DemandEvent): string {
  return event.products.map((base) => CATALOG[base].name).join(" und ");
}

function eventDays(state: State, day: number): DemandEvent[] {
  return state.events.filter(
    (event) =>
      Math.floor(event.start / DAY) <= day &&
      day <= Math.floor((event.end - 1) / DAY),
  );
}

function eventCard(state: State): string {
  const featured = featuredEvent(state);
  if (!featured)
    return `<article class="event-card"><div class="eyebrow">KALENDER</div><p>Keine Ereignisse geplant.</p></article>`;
  const { event, phase } = featured;
  return `<article class="event-card"><div class="eyebrow">${phase === "ended" ? "LETZTES EREIGNIS" : phase === "running" ? "LÄUFT GERADE" : "NÄCHSTES EREIGNIS"}</div>
    <div class="event-heading"><div class="event-icon">${icon("ball", 21)}</div><div><h3>${safe(event.name)}</h3><p>${dayName(Math.floor(event.start / DAY))}, ${time(event.start)}–${time(event.end)} Uhr</p></div></div>
    <p>Rund um das Ereignis steigt die Nachfrage nach ${eventProducts(event)}.</p></article>`;
}

function teamCard(state: State): string {
  return `<article class="panel team-card"><div class="card-title"><h3>Personal</h3>${icon("team", 17)}</div>
    ${state.workers
      .map((worker) => {
        const id = safe(worker.id);
        const kind = worker.kind === "ceo" ? "ceo" : "staff";
        return `<div class="worker"><div class="avatar ${kind}">${safe(worker.name.slice(0, 1))}</div><div class="person-detail"><strong>${safe(worker.name)}</strong>
      <span>${safe(statusLabel(worker))}</span></div></div><label class="sr-only" for="role-${id}">Aufgabe für ${safe(worker.name)}</label><select id="role-${id}" data-role="${id}">
      ${Object.entries(roles)
        .map(
          ([key, label]) =>
            `<option value="${key}" ${worker.role === key ? "selected" : ""}>${label}</option>`,
        )
        .join("")}</select>`;
      })
      .join("")}
  </article>`;
}

export function overview(state: State): string {
  const start = Math.floor(state.tick / DAY) * DAY;
  const totals = totalsFor(state, start, start + DAY);
  const items = entriesBetween(state, start, Infinity)
    .filter((entry) => entry.kind === "sales")
    .reduce((sum, entry) => sum + (entry.units ?? 0), 0);
  const featured = featuredEvent(state);
  const open = isOpen(state);
  const stockroom = stockroomUsage(state);
  return `<div class="sidebar-head">
      <div class="location">${icon("shop", 16)} <span>Filiale 01</span></div>
      <h1>Dein Stadtladen</h1>
      <span class="hours ${open ? "open" : ""}"><i></i>${open ? "Geöffnet" : "Geschlossen"}</span>
    </div>
    <div class="balance"><span class="balance-icon">${icon("coin", 23)}</span><div><span>Kontostand</span><strong>${money(state.funds)}</strong></div></div>
    <div class="sidebar-detail">
      <section class="hud-section" aria-label="Heutige Kennzahlen"><h2>Heute</h2>
        <dl><div><dt>Umsatz</dt><dd>${money(totals.sales)}</dd></div>
        <div><dt>Verkauft</dt><dd>${items} Stück</dd></div>
        <div><dt><i class="legend customer"></i>Kunden im Laden</dt><dd>${state.customers.filter((c) => c.stage !== "exit").length}</dd></div></dl>
      </section>
      <section class="hud-section"><h2>${icon("shelf", 16)} Waren im Regal</h2>
        ${BASE_PRODUCTS.map((base) => {
          const variants = PRODUCTS.filter((id) => CATALOG[id].base === base);
          const units = variants.reduce(
            (sum, id) => sum + shelfUnits(state, id),
            0,
          );
          const capacity = variants.reduce(
            (sum, id) => sum + shelfCapacity(state, id),
            0,
          );
          const backroom = variants.reduce(
            (sum, id) => sum + state.inventory[id].backroom,
            0,
          );
          return `<div class="stock-line"><span>${CATALOG[base].name}</span><strong>${units} / ${capacity}</strong>
          <meter min="0" max="${Math.max(1, capacity)}" value="${units}" aria-label="Regalbestand ${CATALOG[base].name}">${units}</meter>
          <small>${backroom} Stück zum Nachfüllen im Lager</small></div>`;
        }).join("")}
      </section>
      <section class="hud-section"><h2>${icon("stock", 16)} Lager</h2>
        <div class="stock-line"><span>Kartons</span><strong data-stockroom-usage>${stockroom.stored} / ${STOCKROOM_CAPACITY}</strong>
          <meter min="0" max="${STOCKROOM_CAPACITY}" value="${Math.min(stockroom.stored, STOCKROOM_CAPACITY)}" aria-label="Lagerbelegung in Kartons">${stockroom.stored}</meter></div>
        ${stockroom.reserved ? `<small>${stockroom.reserved} Plätze reserviert</small>` : ""}
      </section>
      <section class="hud-section"><h2>${icon("team", 16)} Personal</h2>
        ${state.workers.map((worker) => `<div class="worker"><i class="legend ${worker.kind === "ceo" ? "ceo" : "staff"}"></i><div class="person-detail"><strong>${safe(worker.name)}</strong><span>${safe(statusLabel(worker))}</span></div></div>`).join("")}
      </section>
      ${
        !featured
          ? ""
          : `<section class="event-card hud-event">
        <span class="event-icon">${icon("ball", 20)}</span><div>
        <span class="event-label">${featured.phase === "ended" ? "Beendet" : featured.phase === "running" ? "Läuft gerade" : "Nächstes Ereignis"}</span>
        <h2>${safe(featured.event.name)}</h2><p>${dayName(Math.floor(featured.event.start / DAY)).slice(0, 2)}, ${time(featured.event.start)}–${time(featured.event.end)} · mehr Nachfrage nach ${eventProducts(featured.event)}</p>
        ${featured.phase === "ended" ? `<button class="text-btn" data-view="calendar">Zur Auswertung ${icon("arrow", 15)}</button>` : ""}</div></section>`
      }
    </div>`;
}

export function buildView(): string {
  function option(id: Fixture, symbol: Icon) {
    return `<button type="button" class="build-option" data-fixture="${id}">
      <span class="command-icon">${isProduct(id) ? productPicture(CATALOG[id].base, 32) : icon(symbol, 25)}</span><strong>${fixtureName(id)}</strong>
      ${isProduct(id) ? qualityBadge(CATALOG[id].grade) : ""}
      <span>${money(FURNITURE_COST[id])}</span>
    </button>`;
  }
  return `${sectionHeader("Bauen", "Wähle eine Einrichtung und platziere sie auf einem freien Feld.")}
      ${BASE_PRODUCTS.map(
        (base) =>
          `<section class="build-group"><h2>${CATALOG[base].group}</h2><div class="build-catalog">${PRODUCTS.filter(
            (id) => CATALOG[id].base === base,
          )
            .map((id) => option(id, "shelf"))
            .join("")}</div></section>`,
      ).join("")}
      <section class="build-group"><h2>Service</h2><div class="build-catalog">${option("checkout", "coin")}</div></section>`;
}

export function buildingHint(build: Fixture): string {
  return `<span class="build-target">${icon("hammer", 20)} <span><strong>${fixtureName(build)} ${isProduct(build) ? qualityBadge(CATALOG[build].grade) : ""}</strong><small>Freies Feld auswählen · ${money(FURNITURE_COST[build])}</small></span></span>
    <button class="secondary" data-view="build" aria-haspopup="dialog">Auswahl</button>
    <button class="icon-btn" data-action="build-menu" aria-label="Bauen beenden" title="Bauen beenden">${icon("close", 19)}</button>`;
}

export function movingHint(item: Fixture): string {
  return `<span class="build-target">${icon("move", 20)} <span><strong>${fixtureName(item)} verschieben</strong><small>Zielfeld auswählen</small></span></span>
    <button class="icon-btn" data-action="build-menu" aria-label="Verschieben abbrechen" title="Verschieben abbrechen">${icon("close", 19)}</button>`;
}

export function teamView(state: State): string {
  return (
    sectionHeader(
      "Personal",
      "Weise dem CEO und den Mitarbeitenden eine Aufgabe zu.",
    ) + teamCard(state)
  );
}

export function settingsView(footballPlaytest: boolean): string {
  const heading = sectionHeader("Spielmenü");
  if (footballPlaytest)
    return `${heading}
      <article class="panel padded"><h2>Fußballspiel-Test</h2><p>Beginne am Donnerstag um 12:00 Uhr. Dieser Test hat einen eigenen lokalen Spielstand.</p>
      <div class="action-row"><button type="button" class="secondary" data-action="restart">Testspielstand zurücksetzen</button><a class="text-btn" href="?">Zum normalen Spiel ${icon("arrow", 15)}</a></div></article>`;
  return `${heading}
    <article class="panel padded"><h2>Spielstand</h2><p>Dein Fortschritt wird in diesem Browser gespeichert.</p>
    <div class="action-row"><button type="button" class="secondary" data-action="restart">Neues Spiel</button></div></article>
    <article class="panel padded"><h2>Fußballspiel-Test</h2><p>Bereite dich ab Donnerstag um 12:00 Uhr auf das Fußballspiel am Samstag vor. Der Test öffnet in einem neuen Tab mit einem eigenen lokalen Spielstand.</p>
    <a class="text-btn" href="?szenario=fussball" target="_blank" rel="noopener">Fußballspiel-Test öffnen ${icon("arrow", 15)}</a></article>`;
}

export function inventoryView(state: State): string {
  const stockroom = stockroomUsage(state);
  const items = PRODUCTS.map((product) => ({
    product,
    total: valuedUnits(state, product),
  })).filter(({ total }) => total > 0);
  return `${sectionHeader("Lager und Verkaufspreise")}
    <article class="panel padded"><div class="card-title"><h2>Sortiment</h2></div>
    <p>Lagerbelegung ${stockroom.stored} / ${STOCKROOM_CAPACITY} Kartons${stockroom.reserved ? ` · ${stockroom.reserved} reserviert` : ""}</p>
    ${
      items.length
        ? `<div class="table-wrap"><table><thead><tr>
    <th>Artikel</th><th>Regal</th><th>Lager (lose)</th><th>Lager (verpackt)</th><th>Zum Regal unterwegs</th><th>Im Kundenkorb</th><th>Verkauft (24 Std.)</th><th>Marktpreis</th><th>Ø Einstand</th><th>Rohertrag / Stück</th><th>Verkaufspreis</th></tr></thead><tbody>
    ${items
      .map(({ product: p, total }) => {
        const stock = state.inventory[p];
        const cost = unitCost(state, p);
        const shelf = shelfUnits(state, p);
        const transit = inRefillTransit(state, p);
        const baskets = inCustomerBaskets(state, p);
        return `<tr><th scope="row">${productLabel(p)}</th><td>${shelf}</td><td>${stock.backroom}</td><td>${total - shelf - stock.backroom - transit - baskets}</td><td>${transit}</td><td>${baskets}</td><td>${recentSold(state, p)}</td>
      <td>${money(CATALOG[p].market)}</td><td>${money(cost)}</td><td>${money(stock.price - cost)}</td>
      <td><form class="inline-form" data-price="${p}"><input type="text" inputmode="decimal" name="price" aria-label="Verkaufspreis ${CATALOG[p].name} ${QUALITY[CATALOG[p].grade].label} in Euro" value="${safe((stock.price / 100).toFixed(2).replace(".", ","))}" required><button class="secondary" type="submit">Setzen</button></form></td></tr>`;
      })
      .join("")}</tbody></table></div>`
        : "<p>Derzeit ist keine Ware im Bestand.</p>"
    }</article>`;
}

export function deliveryPreview(state: State): string {
  const arrival = expectedArrival(state);
  const week = Math.floor(arrival / WEEK);
  const arrivalDate = `${date(arrival)}${week === Math.floor(state.tick / WEEK) ? "" : ` · Woche ${week + 1}`}`;
  const selected = PRODUCTS.filter((product) => state.cart[product] > 0);
  const upcoming = state.events
    .filter(
      (event) =>
        event.end > state.tick &&
        (!selected.length ||
          selected.some((product) =>
            event.products.includes(CATALOG[product].base),
          )),
    )
    .sort((a, b) => a.start - b.start);
  const event = upcoming[0];
  const timing =
    event &&
    (arrival < event.start
      ? "vor Beginn"
      : arrival === event.start
        ? "zum Beginn"
        : arrival < event.end
          ? "während des Ereignisses"
          : "nach Ende");
  return `<strong>Voraussichtliche Ankunft: ${arrivalDate}</strong>${event ? `<small>${safe(event.name)} · Ankunft ${timing}</small>` : ""}`;
}

export function stockView(state: State): string {
  const stockroom = stockroomUsage(state);
  return `${sectionHeader("Einkauf", "Bestellungen und offene Lieferungen für deinen Stadtladen.")}
    <div class="two-columns"><article class="panel padded"><div class="card-title"><h2>Bestellung</h2>${icon("truck")}</div><p>Bestellung in ganzen Kartons. Lieferung in 24 Spielstunden.</p>
    <div class="action-row"><button class="secondary" data-action="last-sales">Verkäufe der letzten 24 Spielstunden in Kartons übernehmen</button>
    ${researched(state) ? '<button class="secondary" data-action="forecast">Bestellvorschläge übernehmen</button>' : ""}</div>
    <form data-form="order">${PRODUCTS.map((p) => {
      const hint = forecast(state, p);
      return `<div class="cart-row"><label for="cartons-${p}"><strong>${productLabel(p)}</strong><small>${CATALOG[p].transportUnits} Stück je Karton · ${money(CATALOG[p].cost * CATALOG[p].transportUnits)} pro Karton</small>
      <small>${recentSold(state, p)} Stück verkauft · ${duration(soldOutMinutes(state, p))} Ausverkauf in den letzten 24 Std.</small>
      ${hint ? `<small>${hint.sample ? `Vorschlag: ${cartonCount(p, hint.quantity)} Kartons · Bedarf: ${hint.expected} Stück · berücksichtigte Eingänge: ${hint.incoming} Stück${hint.eventMinutes ? " · Ereignisse berücksichtigt" : ""}` : "Zu wenig Verkaufsdaten für einen Vorschlag."}</small>` : ""}</label>
      <span class="cart-quantity"><input id="cartons-${p}" name="${p}" aria-label="Kartons ${CATALOG[p].name} ${QUALITY[CATALOG[p].grade].label}" type="number" inputmode="numeric" min="0" max="999" step="1" value="${state.cart[p]}" required><span>Kartons</span></span></div>`;
    }).join(
      "",
    )}<div id="order-arrival">${deliveryPreview(state)}</div><div class="cart-footer"><strong id="cart-total">${money(orderTotal(state))}</strong><button class="primary" type="submit">Bestellung auslösen</button></div></form></article>
    <article class="panel padded"><div class="card-title"><h2>Offene Lieferungen</h2></div>${
      state.deliveries.length
        ? state.deliveries
            .map(
              (d) =>
                `<div class="delivery"><strong>${cartonCount(d.product, d.units)} × Karton · ${productLabel(d.product)}</strong><span>${d.units} Stück · ${d.stage === "dock" && !stockroom.free ? "Wartet auf Lagerplatz" : stages[d.stage]} · ${date(d.arrival)}</span></div>`,
            )
            .join("")
        : "<p>Aktuell keine offenen Lieferungen.</p>"
    }</article></div>`;
}

const scheduleFields = {
  open: "Öffnung",
  close: "Schließung",
  start: "Schichtbeginn",
  end: "Schichtende",
} as const;

function eventStaffingNote(
  state: State,
  day: number,
  event: DemandEvent,
): string {
  const start = day * DAY;
  const from = Math.max(0, event.start - start);
  const to = Math.min(DAY, event.end - start);
  const staffing = eventStaffing(state, day, event);
  const coverage = !staffing
    ? "Keine Ladenöffnung während des Ereignisses."
    : staffing.gaps.length
      ? `Kein Personal eingeplant: ${staffing.gaps.map(({ from, to }) => `${clock(from)}–${clock(to)}`).join(", ")}.`
      : "Während der Öffnung ist Personal eingeplant.";
  return `<p class="form-help"><strong>${safe(event.name)} · ${clock(from)}–${clock(to)}</strong> · ${coverage}</p>`;
}

export function planningView(state: State, day: number): string {
  const dayNow = Math.floor(state.tick / DAY);
  const week = Math.floor(day / 7);
  const hours = scheduleFor(state, day);
  return `${sectionHeader("Dienstplan", "Plane Öffnungszeiten und Schichten für deine Filiale.")}
    <article class="panel padded"><div class="card-title"><h2>Woche ${week + 1}</h2><div class="action-row">
    <button class="secondary" data-day="${Math.max(0, day - 7)}" ${week === 0 ? "disabled" : ""}>Vorherige Woche</button>
    <button class="secondary" data-day="${day + 7}">Nächste Woche</button></div></div>
    <div class="week">${dayNames
      .map((name, i) => {
        const key = week * 7 + i;
        const schedule = scheduleFor(state, key);
        const events = eventDays(state, key)
          .map((event) => `<small>${safe(event.name)}</small>`)
          .join("");
        return `<button class="day ${key === day ? "selected" : ""}" data-day="${key}" aria-pressed="${key === day}"><strong>${name.slice(0, 2)}</strong>
      <span>${schedule.open === schedule.close ? "Geschlossen" : `${clock(schedule.open)}–${clock(schedule.close)}`}</span>${events}</button>`;
      })
      .join("")}</div>
    <form data-form="schedule"><h3>${dayName(day)} ${state.exceptions[day] ? "· Wochenausnahme" : ""}</h3>
    ${eventDays(state, day)
      .map((event) => eventStaffingNote(state, day, event))
      .join("")}
    ${day < dayNow ? "<p>Dieser Tag ist schreibgeschützt.</p>" : ""}
    <div class="time-fields">${Object.entries(scheduleFields)
      .map(
        ([key, label]) =>
          `<label>${label}<input type="text" inputmode="numeric" name="${key}" value="${clock(hours[key as keyof typeof hours])}" placeholder="HH:MM" ${day < dayNow ? "disabled" : "required"}></label>`,
      )
      .join(
        "",
      )}</div><p class="form-help">Gleiche Zeiten schließen die Filiale oder lassen die Schicht entfallen. 24:00 ist als Tagesende möglich.</p>
    ${day < dayNow ? "" : '<div class="action-row"><button class="primary" name="mode" value="template" type="submit">Wiederkehrende Vorlage speichern</button><button class="secondary" name="mode" value="exception" type="submit">Nur für diese Woche speichern</button></div>'}
    </form></article>`;
}

function eventResults(state: State): string {
  const completed = state.events
    .filter(({ end }) => end <= state.tick)
    .sort((a, b) => b.end - a.end);
  if (!completed.length) return "";
  return `<section class="panel padded" aria-labelledby="event-results"><h2 id="event-results">Ereignisauswertung</h2>
    ${completed
      .map((event) => {
        const firstDay = Math.floor(event.start / DAY);
        const endDay = Math.floor(event.end / DAY);
        const end = firstDay === endDay ? time(event.end) : date(event.end);
        return `<article class="event-result"><h3>${safe(event.name)}</h3><p>Woche ${Math.floor(event.start / WEEK) + 1} · ${date(event.start)} bis ${end}</p>
        ${eventReport(state, event)
          .map(
            ({
              product,
              sold,
              gross,
              losses: reasons,
            }) => `<div class="event-result-product">
          <h4>${CATALOG[product].name}</h4>
          <div class="loss-row"><span>Verkauft</span><strong>${sold} Stück</strong></div>
          <div class="loss-row"><span>Rohertrag</span><strong>${money(gross)}</strong></div>
          <h5>Entgangene Verkäufe</h5>
          ${
            reasons.size
              ? Object.entries(losses)
                  .filter(([reason]) => reasons.has(reason as LossReason))
                  .map(
                    ([reason, name]) =>
                      `<div class="loss-row"><span>${name}</span><strong>${reasons.get(reason as LossReason)}</strong></div>`,
                  )
                  .join("")
              : "<p>Keine entgangenen Verkäufe.</p>"
          }
        </div>`,
          )
          .join("")}</article>`;
      })
      .join("")}</section>`;
}

export function calendarView(state: State): string {
  const weekStart = Math.floor(state.tick / WEEK) * 7;
  return `${sectionHeader("Kalender", "Termine, Nachfrage und Ergebnisse von Ereignissen.")}
    <article class="panel padded"><div class="card-title"><h2>Woche ${Math.floor(state.tick / WEEK) + 1}</h2></div>
    <div class="week calendar-week">${dayNames
      .map(
        (
          name,
          i,
        ) => `<div class="day ${Math.floor(state.tick / DAY) === weekStart + i ? "selected" : ""}"><strong>${name}</strong>
    ${eventDays(state, weekStart + i)
      .map(
        (event) => `<small>${time(event.start)} · ${safe(event.name)}</small>`,
      )
      .join("")}</div>`,
      )
      .join("")}</div></article>
    ${eventResults(state)}
    <div class="calendar-details">${eventCard(state)}<article class="panel padded"><h2>Nachfrageeffekt</h2>${
      state.events.length
        ? state.events
            .map(
              (event) =>
                `<p>${safe(event.name)}: ${eventProducts(event)} werden mit ${event.demandPercent} % der üblichen Nachfrage gesucht.</p>`,
            )
            .join("")
        : "<p>Keine Ereignisse geplant.</p>"
    }<p>Überschneiden sich Ereignisse, gilt der stärkste Effekt. Preise, verfügbare Ware und Wartezeiten bestimmen weiterhin die tatsächlichen Käufe.</p></article></div>`;
}

export type FinancialRange = "today" | "week" | "all";
export interface ArticleFilters {
  article: BaseProduct | "all";
  quality: Grade | "all";
}

function financeArticles(
  state: State,
  from: number,
  filters: ArticleFilters,
): string {
  const totals = articleSalesFor(state, from, state.tick + 1);
  const rows = PRODUCTS.flatMap((product) => {
    const { base, grade } = CATALOG[product];
    const total = totals.get(product);
    return total &&
      (filters.article === "all" || filters.article === base) &&
      (filters.quality === "all" || filters.quality === grade)
      ? [{ product, ...total }]
      : [];
  });
  if (!rows.length)
    return "<p>Keine Verkäufe für diese Auswahl im gewählten Zeitraum.</p>";

  return `<div class="table-wrap"><table aria-labelledby="finance-articles"><thead><tr>
    <th scope="col">Artikel</th><th scope="col">Verkauft</th><th scope="col">Umsatz</th><th scope="col">Rohertrag</th></tr></thead>
    <tbody>${rows
      .map(
        ({ product, units, revenue, cost }) =>
          `<tr><th scope="row">${productLabel(product)}</th><td>${units} Stück</td><td>${money(revenue)}</td><td>${money(revenue - cost)}</td></tr>`,
      )
      .join("")}</tbody></table></div>`;
}

export function financeView(
  state: State,
  range: FinancialRange,
  filters: ArticleFilters = { article: "all", quality: "all" },
): string {
  const from =
    range === "all"
      ? 0
      : range === "week"
        ? Math.floor(state.tick / WEEK) * WEEK
        : Math.floor(state.tick / DAY) * DAY;
  const totals = totalsFor(state, from, state.tick + 1);
  const entries = latestCashEntries(state, from, state.tick + 1, 80);
  return `${sectionHeader("Finanzen", "Verfolge Geldfluss, Betriebsergebnis und Gründe für entgangene Verkäufe.")}
    <div class="range action-row">${Object.entries({
      today: "Heute",
      week: "Diese Woche",
      all: "Gesamt",
    })
      .map(
        ([key, label]) =>
          `<button class="secondary ${range === key ? "active" : ""}" data-range="${key}" aria-pressed="${range === key}">${label}</button>`,
      )
      .join(
        "",
      )}<button class="secondary" data-view="brand">Markenübersicht</button></div>
    <div class="finance-live metrics" data-finance-live="summary">${metric("Kontostand", money(state.funds), "coin")}${metric("Umsatz", money(totals.sales), "chart")}${metric("Geldfluss", money(totals.cash), "truck")}${metric("Betriebsergebnis", money(totals.result), "shop")}</div>
    <section class="panel padded" aria-labelledby="finance-articles">
      <h2 id="finance-articles">Absatz und Gewinn je Artikel</h2>
      <p>Der Rohertrag ist der Umsatz abzüglich der Einstandskosten der verkauften Ware.</p>
      <div class="action-row finance-filters">
        <div><label for="finance-article">Artikel</label><select id="finance-article" data-finance-article><option value="all">Alle Artikel</option>
          ${BASE_PRODUCTS.map((base) => `<option value="${base}"${filters.article === base ? " selected" : ""}>${CATALOG[base].name}</option>`).join("")}</select></div>
        <div><label for="finance-quality">Qualität</label><select id="finance-quality" data-finance-quality><option value="all">Alle Qualitätsstufen</option>
          ${GRADES.map((grade) => `<option value="${grade}"${filters.quality === grade ? " selected" : ""}>${QUALITY[grade].label}</option>`).join("")}</select></div>
      </div>
      <div data-finance-live="articles">${financeArticles(state, from, filters)}</div>
    </section>
    <div class="two-columns" data-finance-live="history"><article class="panel padded"><h2>Buchungen</h2>${
      entries.length
        ? `<div class="table-wrap ledger"><table><thead><tr><th>Zeit</th><th>Vorgang</th><th>Betrag</th></tr></thead><tbody>${entries
            .map(
              (entry) =>
                `<tr><td>${date(entry.tick)}</td><td>${bookingTypes[entry.kind]}${entry.product ? ` · ${productLabel(entry.product)}` : ""}</td><td>${money(entry.kind === "sales" ? entry.cents : -entry.cents)}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : "<p>Für diesen Zeitraum liegen noch keine Buchungen vor.</p>"
    }</article>
      <article class="panel padded"><h2>Entgangene Verkäufe</h2>${BASE_PRODUCTS.map(
        (base) =>
          `<h3>${CATALOG[base].name}</h3>${Object.entries(losses)
            .map(
              ([reason, name]) =>
                `<div class="loss-row"><span>${name}</span><strong>${state.loss.filter((loss) => loss.tick >= from && CATALOG[loss.product].base === base && loss.reason === reason).length}</strong></div>`,
            )
            .join("")}`,
      ).join("")}</article></div>`;
}

export function researchView(state: State): string {
  const complete = researched(state);
  return `${sectionHeader("Forschung")}
    <article class="panel padded research"><div class="event-icon">${icon("research", 25)}</div><h2>Intelligente Bestellvorschläge</h2>
    <p>Schätzt zukünftigen Bedarf anhand von Verkäufen, Öffnungszeiten, offenen Lieferungen und angekündigten Ereignissen. Ausverkaufszeiten fließen nicht als nachfrageschwache Zeiten ein.</p>
    ${
      complete
        ? '<span class="hours open"><i></i>Freigeschaltet</span> <button class="primary" data-view="stock">Zum Einkauf</button>'
        : state.researchUntil === null
          ? `<div class="research-terms"><strong>${money(RESEARCH_COST)}</strong><span>${RESEARCH_TIME / 60} Spielstunden</span></div><button class="primary" data-action="research">Forschung starten</button>`
          : `<p>Abschluss: ${date(state.researchUntil)}</p><progress max="${RESEARCH_TIME}" value="${RESEARCH_TIME - (state.researchUntil - state.tick)}">Forschung läuft</progress>`
    }
    </article>`;
}

export function brandView(state: State): string {
  function rows(group: ProductGroup) {
    const totals = new Map<CustomerGroup, { sales: number; gross: number }>();
    for (const entry of state.ledger) {
      if (
        !entry.segment ||
        !entry.product ||
        CATALOG[entry.product].groupId !== group ||
        (entry.kind !== "sales" && entry.kind !== "cogs")
      )
        continue;
      const row = totals.get(entry.segment) ?? { sales: 0, gross: 0 };
      if (entry.kind === "sales") {
        row.sales += entry.units ?? 0;
        row.gross += entry.cents;
      } else row.gross -= entry.cents;
      totals.set(entry.segment, row);
    }
    const variants = PRODUCTS.filter((id) => CATALOG[id].groupId === group);
    return CUSTOMER_GROUPS.filter(
      (segment) =>
        totals.has(segment) ||
        variants.some((id) => acceptsProduct(segment, id)),
    )
      .map((segment) => {
        const row = totals.get(segment);
        const points = brandPoints(state, group, segment);
        return `<tr><th scope="row">${GROUP_LABELS[segment]}</th><td>${variants
          .filter((id) => acceptsProduct(segment, id))
          .map((id) => qualityBadge(CATALOG[id].grade))
          .join(" ")}</td>
        <td>${row?.sales ?? 0}</td><td>${money(row?.gross ?? 0)}</td><td>${points} / 100</td></tr>`;
      })
      .join("");
  }
  const qualityTotals = new Map<Grade, { units: number; gross: number }>();
  for (const entry of state.ledger) {
    if (!entry.product || (entry.kind !== "sales" && entry.kind !== "cogs"))
      continue;
    const grade = CATALOG[entry.product].grade;
    const total = qualityTotals.get(grade) ?? { units: 0, gross: 0 };
    if (entry.kind === "sales") {
      total.units += entry.units ?? 0;
      total.gross += entry.cents;
    } else total.gross -= entry.cents;
    qualityTotals.set(grade, total);
  }
  return `${sectionHeader("Marke", "Absatz, Rohertrag und Ruf deiner Filiale seit Spielbeginn. Hoher Ruf steigert das Kaufinteresse und die Preisbereitschaft der jeweiligen Kundengruppe.")}
    <div class="quality-legend">${GRADES.map((grade) => {
      const total = qualityTotals.get(grade);
      return `<div class="panel quality-total">${qualityBadge(grade, true)}<span>${total?.units ?? 0} verkauft · ${money(total?.gross ?? 0)} Rohertrag</span></div>`;
    }).join("")}</div>
    ${PRODUCT_GROUPS.map(
      (
        group,
      ) => `<article class="panel padded brand-panel"><h2>${PRODUCT_GROUP_NAMES[group]}</h2><div class="table-wrap">
      <table><thead><tr><th>Kundengruppe</th><th>Akzeptierte Qualitäten</th><th>Absatz</th><th>Rohertrag</th><th>Markenruf</th></tr></thead><tbody>${rows(group)}</tbody></table>
      </div></article>`,
    ).join("")}`;
}
