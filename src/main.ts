import "./style.css";
import { icon } from "./icons.ts";
import { drawScene, SceneAnimation } from "./scene.ts";
import { actorsAt, type Actors } from "./motion.ts";
import {
  BASE_PRODUCTS,
  CATALOG,
  createState,
  DAY,
  fixtures,
  GRADES,
  PRODUCTS,
  QUALITY,
  workerById,
} from "./model.ts";
import type { Fixture, Role, State } from "./model.ts";
import {
  moveFurniture,
  placeFurniture,
  rotateFurniture,
} from "./construction.ts";
import { setPrice } from "./inventory.ts";
import { fillFromSales, order, orderTotal, setCart } from "./ordering.ts";
import { beginResearch, fillFromForecast } from "./research.ts";
import { editSchedule } from "./schedule.ts";
import { createFootballPlaytest } from "./playtest.ts";
import { advance } from "./simulation.ts";
import { requestRefill, setRole } from "./staff.ts";
import {
  radialDetails,
  radialMarkup,
  workerName,
  type RadialTarget,
} from "./radial.ts";
import { SaveConflict, SavedGame } from "./storage.ts";
import {
  brandView,
  buildingHint,
  buildView,
  calendarView,
  commandDock,
  dayName,
  deliveryPreview,
  financeView,
  money,
  inventoryView,
  movingHint,
  nav,
  overview,
  planningView,
  researchView,
  settingsView,
  stockView,
  teamView,
  time,
} from "./views.ts";
import type { ArticleFilters, FinancialRange, View } from "./views.ts";

const app = document.querySelector<HTMLDivElement>("#app")!;
const footballPlaytest =
  new URLSearchParams(location.search).get("szenario") === "fussball";
const storage = new SavedGame(
  footballPlaytest ? "shop-sim-fussball" : undefined,
);
const createStartingState = footballPlaytest
  ? createFootballPlaytest
  : createState;
let state: State;
let view: View | null = null;
let radialTarget: RadialTarget | null = null;
let radialLauncher: SVGElement | null = null;
let modalLauncher: HTMLElement | null = null;
let build: Fixture | null = null;
let moving: number | null = null;
let speed = 1;
let selectedDay = 0;
let range: FinancialRange = "week";
const articleFilters: ArticleFilters = { article: "all", quality: "all" };
let allowSave = true;
let dirty = false;
let pendingSave: Promise<void> | undefined;
let restarting = false;
let conflicted = false;

const TICK_MS = 240;
// The running game is saved every quarter of a game hour and after each player action.
const SAVE_EVERY_MINUTES = 15;
let progress = 0;
let previousActors: Actors;
let currentActors: Actors;
let sceneAnimation: SceneAnimation | undefined;
let lastFrame: number | undefined;
let lastRefresh = 0;
let refreshedTick = -1;
let sidebarMarkup = "";
let lastModalMarkup = "";
let savedSlot = -1;
let saveQueued = false;

function dialog(): HTMLDialogElement {
  return document.querySelector<HTMLDialogElement>("#management")!;
}

function render(): void {
  renderControls();
  refreshSidebar();
  if (view) renderModal();
}

function renderControls(): void {
  const running = !state.paused;
  document.querySelector("#clock")!.innerHTML =
    `<div class="game-time">${icon("clock", 20)}<div><strong>${time(state.tick)}</strong><small>${dayName(Math.floor(state.tick / DAY))} · Woche ${Math.floor(state.tick / (DAY * 7)) + 1}</small></div></div>
    <div class="playback"><button type="button" class="play" data-action="toggle" aria-keyshortcuts="Space" aria-label="${running ? "Spiel pausieren" : "Spiel fortsetzen"}" title="${running ? "Spiel pausieren" : "Spiel fortsetzen"} (Leertaste)">${icon(running ? "pause" : "play", 20)}</button>
    <button type="button" class="step" data-action="hour" aria-label="Eine Spielstunde vorspulen" title="Eine Spielstunde vorspulen">${icon("step", 19)}</button>
    <label class="sr-only" for="speed">Spielgeschwindigkeit</label><select id="speed" data-speed><option value="1" ${speed === 1 ? "selected" : ""}>1×</option><option value="5" ${speed === 5 ? "selected" : ""}>5×</option><option value="20" ${speed === 20 ? "selected" : ""}>20×</option></select></div>`;
}

function mountScene(): void {
  closeRadial(false);
  const container = document.querySelector<HTMLElement>(".scene")!;
  container.innerHTML = drawScene(state, build, moving);
  sceneAnimation = new SceneAnimation(
    container.querySelector("svg")!,
    state.layout.entrance,
  );
  sceneAnimation.updateStock(state);
  sceneAnimation.draw(previousActors, currentActors, progress, state.tick);
  const hint = document.querySelector<HTMLElement>("#building-hint")!;
  hint.hidden = !build && moving === null;
  hint.innerHTML =
    moving !== null
      ? movingHint(state.furniture[moving].kind)
      : build
        ? buildingHint(build)
        : "";
  document
    .querySelector("#navigation [data-view='build']")!
    .classList.toggle("active", !!build || moving !== null);
}

function refreshSidebar(): void {
  const node = document.querySelector("#sidebar-content")!;
  const rendered = overview(state);
  if (sidebarMarkup !== rendered) {
    node.innerHTML = rendered;
    sidebarMarkup = rendered;
  }
}

function modalMarkup(): string {
  return view
    ? {
        build: () => buildView(),
        brand: () => brandView(state),
        stock: () => stockView(state),
        inventory: () => inventoryView(state),
        planning: () => planningView(state, selectedDay),
        calendar: () => calendarView(state),
        finance: () => financeView(state, range, articleFilters),
        research: () => researchView(state),
        team: () => teamView(state),
        settings: () => settingsView(footballPlaytest),
      }[view]()
    : "";
}

function renderModal(): void {
  if (!view) return;
  const panel = dialog();
  panel.dataset.panel = view;
  panel.querySelector("#modal-icon")!.innerHTML = icon(nav[view].icon, 26);
  lastModalMarkup = modalMarkup();
  panel.querySelector("#modal-body")!.innerHTML = lastModalMarkup;
  const heading = panel.querySelector("h1")!;
  heading.id = "modal-title";
  heading.tabIndex = -1;
}

function clockOnly(): void {
  document.querySelector("#clock strong")!.textContent = time(state.tick);
  document.querySelector("#clock small")!.textContent =
    `${dayName(Math.floor(state.tick / DAY))} · Woche ${Math.floor(state.tick / (DAY * 7)) + 1}`;
}

function refreshDeliveryPreview(): void {
  const preview = document.querySelector<HTMLElement>("#order-arrival");
  const markup = deliveryPreview(state);
  if (preview && preview.innerHTML !== markup) preview.innerHTML = markup;
}

function refreshFinance(): void {
  const template = document.createElement("template");
  template.innerHTML = financeView(state, range, articleFilters);
  for (const updated of template.content.querySelectorAll<HTMLElement>(
    "[data-finance-live]",
  )) {
    const current = dialog().querySelector(
      `[data-finance-live="${updated.dataset.financeLive}"]`,
    )!;
    if (current.isEqualNode(updated)) continue;
    const table = current.querySelector<HTMLElement>(".table-wrap");
    const scroll = table && { top: table.scrollTop, left: table.scrollLeft };
    const updatedTable = updated.querySelector<HTMLElement>(".table-wrap");
    current.replaceWith(updated);
    if (scroll && updatedTable) {
      updatedTable.scrollTop = scroll.top;
      updatedTable.scrollLeft = scroll.left;
    }
  }
}

function refreshPanel(): void {
  refreshSidebar();
  sceneAnimation?.updateStock(state);
  updateRadial();
  if (!view) return;
  if (view === "stock") refreshDeliveryPreview();
  const modalContent = dialog().querySelector("#modal-body")!;
  if (view === "finance") {
    refreshFinance();
  } else if (view !== "build" && view !== "settings") {
    const focus = document.activeElement;
    if (modalContent.contains(focus) && !focus?.matches("h1")) return;
    const markup = modalMarkup();
    if (lastModalMarkup === markup) return;
    renderModal();
    if (focus?.matches("h1"))
      dialog().querySelector("h1")?.focus({ preventScroll: true });
  }
}

function frame(now: number): void {
  const elapsed = lastFrame === undefined ? 0 : Math.min(now - lastFrame, 65);
  lastFrame = now;
  if (!state.paused && !restarting) {
    progress += (elapsed * speed) / TICK_MS;
    while (progress >= 1) {
      progress -= 1;
      previousActors = currentActors;
      advance(state, 1, {
        onPayment: (payment) => sceneAnimation?.showPayment(payment),
      });
      currentActors = actorsAt(state);
      dirty = true;
    }
    if (Math.floor(state.tick / SAVE_EVERY_MINUTES) !== savedSlot) {
      savedSlot = Math.floor(state.tick / SAVE_EVERY_MINUTES);
      void save();
    }
    sceneAnimation?.draw(previousActors, currentActors, progress, state.tick);
    if (state.tick !== refreshedTick && now - lastRefresh >= 180) {
      clockOnly();
      refreshPanel();
      lastRefresh = now;
      refreshedTick = state.tick;
    }
  }
  requestAnimationFrame(frame);
}

function notify(text: string): void {
  const toast = document.querySelector(view ? "#modal-toast" : "#toast")!;
  toast.textContent = text;
  setTimeout(() => {
    if (toast.textContent === text) toast.textContent = "";
  }, 4500);
}

function showError(problem: string | undefined, success: string): void {
  notify(problem ?? success);
  if (!problem) {
    dirty = true;
    render();
    void save();
  }
}

function navigate(target: View, trigger: HTMLElement | null): void {
  if (!view) modalLauncher = trigger;
  if (target === "planning" && view !== target)
    selectedDay = Math.floor(state.tick / DAY);
  view = target;
  renderModal();
  const panel = dialog();
  panel.querySelector("#modal-body")!.scrollTop = 0;
  panel.querySelector("#modal-toast")!.textContent = "";
  if (!panel.open) panel.showModal();
  panel.querySelector("h1")?.focus({ preventScroll: true });
}

function closeModal(): void {
  const panel = dialog();
  if (!panel.open) return;
  view = null;
  panel.close();
  modalLauncher?.focus({ preventScroll: true });
  modalLauncher = null;
}

function closeRadial(restoreFocus: boolean): void {
  if (!radialTarget) return;
  document.querySelector<HTMLElement>("#radial-menu")!.hidden = true;
  radialTarget = null;
  if (restoreFocus && radialLauncher?.isConnected)
    radialLauncher.focus({ preventScroll: true });
  radialLauncher = null;
}

function updateRadial(): void {
  if (!radialTarget) return;
  const details = radialDetails(state, radialTarget);
  if (!details) {
    closeRadial(false);
    return;
  }
  document.querySelector("#radial-title")!.textContent = details.title;
  document.querySelector("#radial-status")!.textContent = details.status;
  document.querySelector("#radial-detail")!.textContent = details.detail;
}

function openRadial(
  target: RadialTarget,
  anchor: SVGElement,
  event: MouseEvent | KeyboardEvent,
): void {
  const panel = document.querySelector<HTMLElement>("#radial-menu")!;
  const bounds = anchor.getBoundingClientRect();
  const mouse = event instanceof MouseEvent && event.detail > 0;
  const x = mouse ? event.clientX : bounds.left + bounds.width / 2;
  const y = mouse ? event.clientY : bounds.top + bounds.height / 2;
  panel.style.left = `${Math.max(145, Math.min(window.innerWidth - 145, x))}px`;
  panel.style.top = `${Math.max(125, Math.min(window.innerHeight - 125, y))}px`;
  radialTarget = target;
  radialLauncher = anchor;
  panel.innerHTML = radialMarkup(state, target);
  panel.hidden = false;
  updateRadial();
  panel
    .querySelector<HTMLElement>(
      "button[data-radial-edit], button.radial-action",
    )
    ?.focus({ preventScroll: true });
}

function radialClick(
  event: MouseEvent | KeyboardEvent,
  element: Element,
): boolean {
  const panel = document.querySelector("#radial-menu")!;
  if (event instanceof MouseEvent && panel.contains(element)) {
    const button = element.closest<HTMLButtonElement>("button");
    if (!radialTarget || !button) return true;
    if (button.hasAttribute("data-radial-close")) {
      closeRadial(true);
      return true;
    }
    if (conflicted || restarting) return true;
    const { radialRole, radialRefill, radialEdit } = button.dataset;
    if ("worker" in radialTarget && radialRole) {
      setRole(state, radialTarget.worker, radialRole as Role);
      closeRadial(true);
      showError(undefined, "Aufgabe geändert.");
    } else if ("fixture" in radialTarget && radialEdit) {
      const index = radialTarget.fixture;
      const paused = state.paused;
      state.paused = true;
      if (radialEdit === "move") {
        moving = index;
        renderControls();
        mountScene();
        document
          .querySelector<SVGElement>("[data-tile]")
          ?.focus({ preventScroll: true });
        if (!paused) {
          dirty = true;
          void save();
        }
      } else {
        const problem = rotateFurniture(state, index);
        if (problem) state.paused = paused;
        else {
          mountScene();
          focusFixture(index);
        }
        showError(problem, "Einrichtung gedreht.");
      }
    } else if (
      "fixture" in radialTarget &&
      radialRefill &&
      workerById(state, radialRefill)
    ) {
      const shelf = state.furniture[radialTarget.fixture];
      if (!shelf) return true;
      const problem = requestRefill(state, radialRefill, shelf);
      if (!problem) closeRadial(true);
      showError(
        problem,
        `Nachfüllen für ${workerName(state, radialRefill)} vorgemerkt.`,
      );
    }
    return true;
  }
  const launcher = element.closest<SVGElement>(
    "[data-worker-target], [data-fixture-target]",
  );
  if (
    launcher &&
    !build &&
    moving === null &&
    !view &&
    !conflicted &&
    !restarting &&
    (event instanceof MouseEvent || event.key === "Enter" || event.key === " ")
  ) {
    if (radialLauncher === launcher && radialTarget) {
      closeRadial(true);
      return true;
    }
    const worker = launcher.dataset.workerTarget;
    const target: RadialTarget =
      worker && workerById(state, worker)
        ? { worker }
        : { fixture: Number(launcher.dataset.fixtureTarget) };
    event.preventDefault();
    openRadial(target, launcher, event);
    return true;
  }
  if (radialTarget && event instanceof MouseEvent) closeRadial(false);
  return false;
}

function click(event: MouseEvent | KeyboardEvent): void {
  if (!(event.target instanceof Element)) return;
  if (radialClick(event, event.target)) return;
  if (event instanceof MouseEvent && event.target === dialog()) {
    closeModal();
    return;
  }
  const control = event.target.closest<HTMLElement | SVGElement>(
    "[data-view], [data-action], [data-day], [data-range], [data-fixture], [data-tile]",
  );
  if (!control || restarting) return;
  if (
    event instanceof KeyboardEvent &&
    (!control.dataset.tile || (event.key !== "Enter" && event.key !== " "))
  )
    return;
  const {
    view: target,
    action,
    day,
    range: period,
    fixture,
    tile,
  } = control.dataset;
  if (
    conflicted &&
    ((action && action !== "close-modal" && action !== "sidebar") ||
      fixture ||
      tile)
  ) {
    notify(
      "Lade den Tab neu, um mit dem aktuellen Spielstand weiterzuspielen.",
    );
    return;
  }
  if (target && Object.hasOwn(nav, target)) {
    navigate(target as View, control instanceof HTMLElement ? control : null);
  } else if (day !== undefined) {
    selectedDay = Number(day);
    renderModal();
    document
      .querySelector<HTMLElement>(`[data-day="${selectedDay}"][aria-pressed]`)
      ?.focus();
  } else if (period === "today" || period === "week" || period === "all") {
    range = period;
    renderModal();
    document.querySelector<HTMLElement>(`[data-range="${range}"]`)?.focus();
  } else if (fixture && fixtures.includes(fixture as Fixture)) {
    moving = null;
    build = fixture as Fixture;
    closeModal();
    state.paused = true;
    dirty = true;
    renderControls();
    mountScene();
    document
      .querySelector<SVGGElement>("[data-tile]")
      ?.focus({ preventScroll: true });
    void save();
  } else if (tile && moving !== null) {
    event.preventDefault();
    const [x, y] = tile.split(",").map(Number);
    const index = moving;
    const problem = moveFurniture(state, index, { x, y });
    if (!problem) {
      moving = null;
      mountScene();
      focusFixture(index);
    }
    showError(problem, "Einrichtung verschoben.");
  } else if (tile && build) {
    event.preventDefault();
    const [x, y] = tile.split(",").map(Number);
    const problem = placeFurniture(state, build, { x, y });
    showError(problem, "Einrichtung platziert.");
    if (!problem) {
      mountScene();
      document
        .querySelector<HTMLElement>("#building-hint [data-view]")
        ?.focus({ preventScroll: true });
    }
  } else if (action) {
    handleAction(action);
  }
}

function focusFixture(index: number): void {
  document
    .querySelector<SVGElement>(`[data-fixture-target="${index}"]`)
    ?.focus({ preventScroll: true });
}

function handleAction(action: string): void {
  if (action === "close-modal") {
    closeModal();
    return;
  }
  if (action === "sidebar") {
    const sidebar = document.querySelector(".sidebar")!;
    const expanded = sidebar.classList.toggle("expanded");
    document
      .querySelector('[data-action="sidebar"]')!
      .setAttribute("aria-expanded", String(expanded));
    return;
  }
  if (action === "restart") {
    void restart();
    return;
  }
  if (action === "research") {
    showError(beginResearch(state), "Forschung gestartet.");
    return;
  }
  const needsScene =
    action === "hour" ||
    action === "build-menu" ||
    (action === "toggle" && (!!build || moving !== null));
  const cancelledMove = action === "build-menu" ? moving : null;
  switch (action) {
    case "toggle":
      build = null;
      moving = null;
      state.paused = !state.paused;
      break;
    case "hour": {
      build = null;
      moving = null;
      const paused = state.paused;
      state.paused = false;
      advance(state, 60);
      state.paused = paused;
      progress = 0;
      previousActors = currentActors = actorsAt(state);
      break;
    }
    case "build-menu":
      build = null;
      moving = null;
      break;
    case "last-sales":
      fillFromSales(state);
      notify("Verkaufte Stückzahlen übernommen.");
      break;
    case "forecast":
      fillFromForecast(state);
      notify("Bestellvorschläge übernommen.");
      break;
    default:
      return;
  }
  dirty = true;
  render();
  if (needsScene) mountScene();
  const focus =
    action === "build-menu"
      ? "#navigation [data-view='build']"
      : `[data-action="${action}"]`;
  if (cancelledMove !== null) focusFixture(cancelledMove);
  else document.querySelector<HTMLElement>(focus)?.focus();
  void save();
}

function parseClock(value: FormDataEntryValue | null): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value));
  if (!match) return NaN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return minutes < 60 && (hours < 24 || (hours === 24 && minutes === 0))
    ? hours * 60 + minutes
    : NaN;
}

app.addEventListener("click", click);
app.addEventListener("keydown", click);
app.addEventListener("change", (event) => {
  const input = event.target;
  if (!(input instanceof HTMLSelectElement)) return;
  if (input.hasAttribute("data-speed")) speed = Number(input.value);
  if (input.hasAttribute("data-finance-article")) {
    articleFilters.article =
      BASE_PRODUCTS.find((article) => article === input.value) ?? "all";
    refreshFinance();
  }
  if (input.hasAttribute("data-finance-quality")) {
    articleFilters.quality =
      GRADES.find((grade) => grade === input.value) ?? "all";
    refreshFinance();
  }
  const worker = input.dataset.role;
  if (conflicted && worker) {
    render();
    return;
  }
  if (worker && workerById(state, worker)) {
    setRole(state, worker, input.value as Role);
    dirty = true;
    void save();
  }
});

app.addEventListener("input", (event) => {
  const input = event.target;
  if (
    !(input instanceof HTMLInputElement) ||
    input.form?.dataset.form !== "order"
  )
    return;
  const product = PRODUCTS.find((id) => id === input.name);
  if (conflicted) return;
  if (product && setCart(state, product, Number(input.value))) {
    document.querySelector("#cart-total")!.textContent = money(
      orderTotal(state),
    );
    refreshDeliveryPreview();
    dirty = true;
    void save();
  }
});

app.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (conflicted || restarting) {
    notify("Der Spielstand ist derzeit schreibgeschützt.");
    return;
  }
  const data = new FormData(form);
  const product = PRODUCTS.find((id) => id === form.dataset.price);
  if (product) {
    const value = String(data.get("price")).trim();
    const cents = /^\d{1,5}([.,]\d{1,2})?$/.test(value)
      ? Math.round(Number(value.replace(",", ".")) * 100)
      : NaN;
    showError(
      setPrice(state, product, cents)
        ? undefined
        : "Bitte einen gültigen Preis zwischen 0,01 € und 10.000 € eingeben.",
      `Verkaufspreis für ${CATALOG[product].name} ${QUALITY[CATALOG[product].grade].label} gespeichert.`,
    );
  } else if (form.dataset.form === "order") {
    showError(
      order(state),
      "Bestellung ausgelöst. Die Ware kommt in 24 Spielstunden.",
    );
  } else if (form.dataset.form === "schedule") {
    const exception =
      event.submitter instanceof HTMLButtonElement &&
      event.submitter.value === "exception";
    const problem = editSchedule(
      state,
      selectedDay,
      {
        open: parseClock(data.get("open")),
        close: parseClock(data.get("close")),
        start: parseClock(data.get("start")),
        end: parseClock(data.get("end")),
      },
      exception,
    );
    showError(
      problem,
      exception
        ? "Abweichung für diese Woche gespeichert."
        : "Vorlage gespeichert.",
    );
  }
});

async function save(): Promise<void> {
  if (!dirty || !allowSave || restarting) return;
  if (pendingSave) {
    // Changes made while a save is running are written right after it.
    saveQueued = true;
    return;
  }
  dirty = false;
  pendingSave = storage.save(state);
  const label = document.querySelector("#save-status")!;
  try {
    await pendingSave;
    label.textContent = "Lokal gespeichert";
  } catch (error) {
    if (error instanceof SaveConflict) reportConflict();
    else {
      dirty = true;
      label.textContent = "Speichern fehlgeschlagen";
    }
  } finally {
    pendingSave = undefined;
    if (saveQueued) {
      saveQueued = false;
      void save();
    }
  }
}

function reportConflict(): void {
  closeRadial(false);
  conflicted = true;
  allowSave = false;
  state.paused = true;
  render();
  document.querySelector("#save-status")!.textContent =
    "Ein anderer Tab hat den Spielstand gespeichert. Lade diesen Tab neu, um den gespeicherten Stand zu öffnen.";
}

async function restart(): Promise<void> {
  const question = footballPlaytest
    ? "Testspielstand auf Donnerstag um 12:00 Uhr zurücksetzen?"
    : "Neues Spiel starten? Der bisherige lokale Spielstand wird dabei ersetzt.";
  if (restarting || !window.confirm(question)) return;
  restarting = true;
  try {
    await pendingSave;
    if (conflicted) return;
    const fresh = createStartingState();
    await storage.save(fresh);
    state = fresh;
    closeModal();
    build = null;
    moving = null;
    articleFilters.article = "all";
    articleFilters.quality = "all";
    progress = 0;
    previousActors = currentActors = actorsAt(state);
    allowSave = true;
    dirty = false;
    render();
    mountScene();
    document.querySelector("#save-status")!.textContent = "Lokal gespeichert";
    notify(
      footballPlaytest
        ? "Testspielstand zurückgesetzt."
        : "Neues Spiel gestartet.",
    );
  } catch (error) {
    if (error instanceof SaveConflict) reportConflict();
    else
      notify(
        "Der neue Spielstand konnte nicht gespeichert werden. Der bisherige Spielstand wurde beibehalten.",
      );
  } finally {
    restarting = false;
  }
}

async function start(): Promise<void> {
  if (footballPlaytest) document.title = "Fußballspiel-Test · Shop Simulator";
  let loadError = false;
  let loaded = false;
  try {
    const snapshot = await storage.load();
    loaded = snapshot !== undefined;
    state = snapshot ?? createStartingState();
  } catch {
    state = createStartingState();
    allowSave = false;
    loadError = true;
  }
  dirty = allowSave && !loaded;
  previousActors = currentActors = actorsAt(state);
  app.innerHTML = `<a href="#workspace" class="skip">Zum Spielinhalt</a>
    <div class="game-shell">
      <main id="workspace" class="playfield" tabindex="-1" aria-label="Verkaufsfläche">
        <div class="scene"></div>
        <header class="top-hud">
          <div class="game-brand"><button type="button" class="game-mark" data-view="brand" aria-haspopup="dialog" aria-label="Marke" title="Marke">${icon("star", 23)}</button><strong>${footballPlaytest ? "Fußballspiel-Test" : "Shop Simulator"}</strong></div>
          <div id="clock"></div>
          <button type="button" class="icon-btn menu-button" data-view="team" aria-haspopup="dialog" aria-label="Personal" title="Personal">${icon("team", 21)}</button>
          <button type="button" class="icon-btn menu-button" data-view="settings" aria-haspopup="dialog" aria-label="Spielmenü" title="Spielmenü">${icon("settings", 22)}</button>
        </header>
        <div class="bottom-hud">
          <div id="building-hint" hidden></div>
          <nav id="navigation" aria-label="Spielaktionen">${commandDock()}</nav>
        </div>
      </main>
      <aside class="sidebar" aria-label="Filialinformationen">
        <div id="sidebar-content"></div>
        <button type="button" class="icon-btn info-button" data-action="sidebar" aria-expanded="false" aria-controls="sidebar-content" aria-label="Filialinfos" title="Filialinfos">${icon("info", 20)}</button>
        <div class="save-hud"><i></i><span id="save-status" role="status">${loadError ? "Spielstand konnte nicht geladen werden. Der Probelauf wird nicht gespeichert." : loaded ? "Lokal gespeichert" : "Lokaler Spielstand"}</span></div>
      </aside>
    </div>
    <dialog id="management" aria-labelledby="modal-title">
      <div class="modal-frame">
        <div class="modal-tools"><span id="modal-icon" class="modal-icon" aria-hidden="true"></span><button type="button" data-action="close-modal" class="icon-btn" aria-label="Schließen" title="Schließen">${icon("close", 22)}</button></div>
        <div id="modal-body"></div><div id="modal-toast" role="status" aria-live="polite"></div>
      </div>
    </dialog>
    <div id="radial-menu" role="dialog" aria-labelledby="radial-title" hidden></div>
    <div id="carton-tooltip" role="tooltip" hidden></div>
    <div id="toast" role="status" aria-live="polite"></div>`;
  dialog().addEventListener("cancel", (event) => {
    event.preventDefault();
    closeModal();
  });
  window.addEventListener("resize", () => closeRadial(false));
  document.addEventListener("keydown", (event) => {
    if (
      event.code === "Space" &&
      !event.defaultPrevented &&
      !view &&
      !radialTarget &&
      !conflicted &&
      !restarting &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !(
        event.target instanceof Element &&
        event.target.closest(
          "button, input, select, textarea, a, [contenteditable], [role='button']",
        )
      )
    ) {
      event.preventDefault();
      if (!event.repeat) handleAction("toggle");
      return;
    }
    if (event.key === "Escape" && radialTarget) {
      event.preventDefault();
      closeRadial(true);
      return;
    }
    if (
      event.key === "Escape" &&
      !view &&
      (build || moving !== null) &&
      !event.defaultPrevented
    )
      handleAction("build-menu");
  });
  render();
  mountScene();
  await save();
  requestAnimationFrame(frame);
  savedSlot = Math.floor(state.tick / SAVE_EVERY_MINUTES);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void save();
  });
  window.addEventListener("pagehide", () => void save());
}

void start();
