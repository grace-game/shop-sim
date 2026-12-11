import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { after, before, test } from "node:test";
import { chromium, firefox, webkit } from "playwright";

const directory = new URL("..", import.meta.url);
let server;
let url;

before(async () => {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  url = `http://127.0.0.1:${port}/`;
  server = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    { cwd: directory, stdio: ["ignore", "pipe", "pipe"] },
  );
  for (let attempt = 0; attempt < 50; attempt++) {
    if (server.exitCode !== null)
      throw new Error("Vite preview stopped before serving the app.");
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error("The browser test server did not start.");
});

after(async () => {
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
});

const browsers = { chromium, firefox, webkit };
const selected =
  process.env.SHOP_SIM_TEST_BROWSERS?.split(",") ?? Object.keys(browsers);
for (const name of selected) {
  test(`${name}: playable start, construction, ordering and reloading the saved game`, async () => {
    const browser = await browsers[name].launch();
    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(url);
      await page.getByRole("heading", { name: "Dein Stadtladen" }).waitFor();
      assert.equal(await page.locator("#clock strong").textContent(), "09:00");
      await page.mouse.click(100, 155);
      assert.equal(
        await page
          .locator(".scene-svg")
          .evaluate((node) => getComputedStyle(node).outlineStyle),
        "none",
      );
      if (process.env.SHOP_SIM_SCREENSHOT && name === "chromium") {
        await page.screenshot({
          path: process.env.SHOP_SIM_SCREENSHOT,
          fullPage: true,
        });
      }
      await page.getByRole("button", { name: "Bauen", exact: true }).click();
      const buildModal = page.getByRole("dialog", { name: "Bauen" });
      await buildModal
        .getByRole("button", { name: /Snackregal Standard/ })
        .click();
      await buildModal.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Baufeld 5, 5" }).click();
      await page
        .getByRole("status")
        .filter({ hasText: "Einrichtung platziert." })
        .waitFor();
      assert.equal(await page.locator("#clock strong").textContent(), "09:00");

      await page.getByRole("button", { name: "Marke", exact: true }).click();
      const brand = page.getByRole("dialog", { name: "Marke" });
      await brand.getByText("Premium · Rot", { exact: true }).waitFor();
      await brand.getByText("Premiumkundschaft").waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Bauen beenden" }).click();
      const worker = page.getByRole("button", { name: "CEO auswählen" });
      await worker.focus();
      await page.keyboard.press("Enter");
      const radial = page.locator("#radial-menu");
      await radial.getByRole("button", { name: "Kasse", exact: true }).click();
      await worker.click();
      assert.equal(
        await radial
          .getByRole("button", { name: "Kasse", exact: true })
          .getAttribute("aria-pressed"),
        "true",
      );
      await radial
        .getByRole("button", { name: "Automatisch", exact: true })
        .click();
      const shelf = page
        .getByRole("button", { name: "Regal Chips Standard auswählen" })
        .and(page.locator('[data-shelf-target="0"]'));
      await shelf.focus();
      await page.keyboard.press("Enter");
      await radial.getByText("24 / 30 im Regal").waitFor();
      const originalArt = await shelf.innerHTML();
      await radial.getByRole("button", { name: "Drehen", exact: true }).click();
      await page.getByText("Einrichtung gedreht.").waitFor();
      assert.notEqual(await shelf.innerHTML(), originalArt);
      await page.keyboard.press("Enter");
      await radial.getByRole("button", { name: "Verschieben" }).click();
      await page.getByRole("button", { name: "Zielfeld 4, 4" }).click();
      await page.getByText("Einrichtung verschoben.").waitFor();
      assert.equal(await shelf.getAttribute("data-depth"), "7.15");
      assert.equal(await shelf.getAttribute("data-units"), "24");
      assert.equal(await page.locator("#clock strong").textContent(), "09:00");
      const baseScene = await page.locator(".scene-svg").elementHandle();
      const stockCommand = page.getByRole("button", {
        name: "Einkauf",
        exact: true,
      });
      await stockCommand.click();
      await page.getByRole("dialog", { name: "Einkauf" }).waitFor();
      assert.equal(
        await page.getByRole("heading", { name: "Sortiment" }).count(),
        0,
      );
      await page.getByLabel("Kartons Sneaker Premium").waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Lager", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Lager und Verkaufspreise" })
        .waitFor();
      await page.getByLabel("Verkaufspreis Chips Standard in Euro").waitFor();
      assert.equal(
        await page.getByLabel("Verkaufspreis Sneaker Premium in Euro").count(),
        0,
      );
      assert.equal(
        await page.getByRole("button", { name: "Bestellung auslösen" }).count(),
        0,
      );
      await page.keyboard.press("Escape");
      await stockCommand.click();
      assert.equal(await baseScene.evaluate((node) => node.isConnected), true);
      await page.locator("#cartons-chips").fill("1");
      assert.match(await page.locator("#cart-total").textContent(), /14,00/);
      await page.getByRole("button", { name: "Bestellung auslösen" }).click();
      await page
        .locator(".delivery")
        .filter({ hasText: /1 × Karton.*Chips.*20 Stück/s })
        .waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      assert.equal(
        await stockCommand.evaluate((node) => node === document.activeElement),
        true,
      );
      await page
        .getByRole("button", { name: "Eine Spielstunde vorspulen" })
        .click();
      assert.equal(await page.locator("#clock strong").textContent(), "10:00");

      // Wait until IndexedDB contains this revision, then reload without routing around the UI.
      let saved = false;
      for (let attempt = 0; attempt < 30 && !saved; attempt++) {
        saved = await page.evaluate(
          () =>
            new Promise((resolve) => {
              const open = indexedDB.open("shop-sim", 2);
              open.onerror = () => resolve(false);
              open.onsuccess = () => {
                const db = open.result;
                const request = db
                  .transaction("snapshots")
                  .objectStore("snapshots")
                  .get("current");
                request.onsuccess = () => {
                  const save = request.result;
                  db.close();
                  // The ledger lives in its own store; the snapshot only counts it.
                  resolve(
                    save?.tick === 600 &&
                      save?.deliveries[0]?.units === 20 &&
                      !("ledger" in save) &&
                      save.ledgerLength > 0,
                  );
                };
                request.onerror = () => {
                  db.close();
                  resolve(false);
                };
              };
            }),
        );
        if (!saved) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(saved, true);
      await page.reload();
      await page.getByRole("heading", { name: "Dein Stadtladen" }).waitFor();
      assert.equal(await page.locator("#clock strong").textContent(), "10:00");
      assert.equal(await shelf.getAttribute("data-depth"), "7.15");
      assert.equal(await shelf.getAttribute("data-units"), "24");
      assert.match(
        await page.getByText("Kontostand").locator("..").textContent(),
        /1\.961,00/,
      );
      await page.getByRole("button", { name: "Einkauf", exact: true }).click();
      await page
        .locator(".delivery")
        .filter({ hasText: /1 × Karton.*Chips.*20 Stück/s })
        .waitFor();
      await page
        .getByRole("button", { name: "Schließen", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Dienstplan", exact: true })
        .click();
      await page.getByRole("button", { name: /Sa .*Fußballspiel/ }).click();
      await page.getByLabel("Schichtende").fill("18:00");
      await page
        .getByRole("button", { name: "Nur für diese Woche speichern" })
        .click();
      await page
        .getByRole("heading", { name: "Samstag · Wochenausnahme" })
        .waitFor();
      await page
        .getByRole("button", { name: "Schließen", exact: true })
        .click();
      await page.getByRole("button", { name: "Finanzen", exact: true }).click();
      await page.getByText("Wareneinkauf · Chips").waitFor();
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 390, height: 844 });
      const menu = page.getByRole("button", { name: "Spielmenü" });
      const menuBounds = await menu.boundingBox();
      assert.ok(menuBounds && menuBounds.x + menuBounds.width <= 390);
      const info = page.getByRole("button", { name: "Filialinfos" });
      await info.click();
      await page.getByRole("heading", { name: "Waren im Regal" }).waitFor();
      await info.click();
      await page
        .getByRole("heading", { name: "Waren im Regal" })
        .waitFor({ state: "hidden" });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      );
      await page.getByLabel("Spielgeschwindigkeit").selectOption("5");
      await page.getByRole("button", { name: "Spiel fortsetzen" }).click();
      const customer = page.locator('[data-actor^="customer-"]').first();
      await customer.waitFor();
      const actorId = await customer.getAttribute("data-actor");
      const actor = page.locator(`[data-actor="${actorId}"]`);
      await page.waitForFunction((id) => {
        const element = document.querySelector(`[data-actor="${id}"]`);
        const x = element?.transform.baseVal.getItem(0).matrix.e;
        return (
          x !== undefined &&
          Math.abs((x - 450.98) / 34 - Math.round((x - 450.98) / 34)) > 0.05
        );
      }, actorId);
      const element = await actor.elementHandle();
      await page.getByRole("button", { name: "Spiel pausieren" }).click();
      const pausedPosition = await actor.getAttribute("transform");
      await page.evaluate(
        () =>
          new Promise((resolve) => {
            let count = 0;
            function next() {
              if (++count >= 8) resolve();
              else requestAnimationFrame(next);
            }
            requestAnimationFrame(next);
          }),
      );
      assert.equal(await actor.getAttribute("transform"), pausedPosition);
      assert.equal(await element.evaluate((node) => node.isConnected), true);
      await page.getByRole("button", { name: "Spiel fortsetzen" }).click();
      await page.waitForFunction(
        ({ id, position }) => {
          const current = document
            .querySelector(`[data-actor="${id}"]`)
            ?.getAttribute("transform");
          return current && current !== position;
        },
        { id: actorId, position: pausedPosition },
      );
      await page.getByRole("button", { name: "Finanzen", exact: true }).click();
      const today = page.getByRole("button", { name: "Heute", exact: true });
      await today.click();
      const previousFunds = await page
        .locator(".finance-live .metric strong")
        .first()
        .textContent();
      await page.waitForFunction(
        (previous) =>
          document.querySelector(".finance-live .metric strong").textContent !==
          previous,
        previousFunds,
      );
      assert.equal(
        await today.evaluate((node) => node === document.activeElement),
        true,
      );
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Spiel pausieren" }).click();

      const second = await context.newPage();
      await second.goto(url);
      await second.getByRole("heading", { name: "Dein Stadtladen" }).waitFor();
      await page.getByRole("button", { name: "Lager", exact: true }).click();
      await page
        .getByLabel("Verkaufspreis Chips Standard in Euro")
        .fill("2,00");
      await page
        .locator('form[data-price="chips"]')
        .getByRole("button", { name: "Setzen" })
        .click();
      await page
        .getByText("Verkaufspreis für Chips Standard gespeichert.")
        .waitFor();
      const priceSaved = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const deadline = performance.now() + 4000;
            const open = indexedDB.open("shop-sim", 2);
            open.onerror = () => resolve(false);
            open.onsuccess = () => {
              const db = open.result;
              function check() {
                const read = db
                  .transaction("snapshots")
                  .objectStore("snapshots")
                  .get("current");
                read.onsuccess = () => {
                  if (read.result?.inventory.chips.price === 200) {
                    db.close();
                    resolve(true);
                  } else if (performance.now() < deadline)
                    setTimeout(check, 25);
                  else {
                    db.close();
                    resolve(false);
                  }
                };
              }
              check();
            };
          }),
      );
      assert.equal(priceSaved, true);
      await second
        .getByRole("button", { name: "Einkauf", exact: true })
        .click();
      await second.locator("#cartons-chips").fill("3");
      await second.getByRole("button", { name: "Bestellung auslösen" }).click();
      await second
        .getByText("Ein anderer Tab hat den Spielstand gespeichert.", {
          exact: false,
        })
        .waitFor();
      await second.reload();
      await second.getByRole("button", { name: "Lager", exact: true }).click();
      assert.equal(
        await second
          .getByLabel("Verkaufspreis Chips Standard in Euro")
          .inputValue(),
        "2,00",
      );
      await second.keyboard.press("Escape");
      await second
        .getByRole("button", { name: "Einkauf", exact: true })
        .click();
      assert.equal(
        await second
          .locator(".delivery")
          .filter({ hasText: /3 × Karton.*Chips/s })
          .count(),
        0,
      );

      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Spielmenü" }).click();
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "Neues Spiel" }).click();
      await page.getByText("Neues Spiel gestartet.").waitFor();
      assert.equal(await page.locator("#clock strong").textContent(), "09:00");
      await second.reload();
      await second.getByRole("heading", { name: "Dein Stadtladen" }).waitFor();
      assert.equal(
        await second.locator("#clock strong").textContent(),
        "09:00",
      );
      await second.getByRole("button", { name: "Bauen", exact: true }).click();
      await second.getByRole("button", { name: /Schuhregal Premium/ }).click();
      await second.getByRole("button", { name: "Baufeld 5, 5" }).click();
      await second.getByText("Einrichtung platziert.").waitFor();
      await second
        .getByRole("button", { name: "Einkauf", exact: true })
        .click();
      await second.locator("#cartons-sneakers-red").fill("2");
      assert.match(await second.locator("#cart-total").textContent(), /756,80/);
      await second.getByRole("button", { name: "Bestellung auslösen" }).click();
      await second
        .locator(".delivery")
        .filter({ hasText: /2 × Karton.*Sneaker.*Premium.*16 Stück/s })
        .waitFor();
      await second.keyboard.press("Escape");
      await second.locator("[data-storage-door]").waitFor();
      await second.locator('[data-checkout-spot="customer"]').waitFor();
      await second.locator('[data-checkout-spot="team"]').waitFor();
      const teamFill = await second
        .locator('[data-checkout-spot="team"] polygon')
        .evaluate((node) => getComputedStyle(node).fill);
      const ceoFill = await second
        .locator('[data-actor="ceo"] [data-body] path[fill]')
        .first()
        .evaluate((node) => getComputedStyle(node).fill);
      assert.equal(teamFill, ceoFill);
      assert.equal(
        await second
          .locator(".scene-svg")
          .getByText("KUNDE", { exact: true })
          .count(),
        0,
      );
      assert.equal(
        await second
          .locator(".scene-svg")
          .getByText("TEAM", { exact: true })
          .count(),
        0,
      );
      assert.equal(
        await second.locator("[data-stockroom-cargo] [data-carton]").count(),
        0,
      );
      assert.equal(
        await second.locator("[data-stockroom-usage]").textContent(),
        "0 / 16",
      );
      await page.close();
      await second.bringToFront();
      // Put one customer at the marked position. Let the real simulation assign the task and book the payment.
      await second.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open("shop-sim", 2);
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const transaction = db.transaction("snapshots", "readwrite");
              const store = transaction.objectStore("snapshots");
              const request = store.get("current");
              request.onsuccess = () => {
                const state = request.result;
                state.inventory.chips.backroom = 3;
                state.inventory.chips.value += 210;
                state.tick = 630;
                state.paused = true;
                state.workers.find((worker) => worker.id === "ceo").point = {
                  x: 5,
                  y: 5,
                };
                state.customers = [
                  {
                    id: state.nextId++,
                    point: { x: 7, y: 5 },
                    product: "chips",
                    budget: 200,
                    willingness: 200,
                    needsAdvice: false,
                    stage: "checkout",
                    deadline: 675,
                  },
                  {
                    id: state.nextId++,
                    point: { x: 5, y: 3 },
                    product: "sneakers",
                    budget: 6500,
                    willingness: 5500,
                    needsAdvice: true,
                    stage: "advice",
                    deadline: 675,
                  },
                ];
                store.put(state, "current");
              };
              transaction.oncomplete = () => {
                db.close();
                resolve();
              };
              transaction.onabort = () => {
                db.close();
                reject(transaction.error);
              };
            };
          }),
      );
      await second.reload();
      const lastShelf = second.getByRole("button", {
        name: "Regal Chips Standard auswählen",
      });
      await lastShelf.focus();
      await second.keyboard.press("Enter");
      const shelfMenu = second.getByRole("dialog", {
        name: "Chips · Standard",
      });
      assert.equal(
        await second.locator("[data-stockroom-cargo] [data-carton]").count(),
        1,
      );
      assert.equal(
        await second.locator("[data-stockroom-usage]").textContent(),
        "1 / 16",
      );
      const carton = second.locator("[data-stockroom-cargo] [data-carton]");
      await carton.hover();
      await second.getByRole("tooltip").waitFor();
      assert.equal(
        await second.getByRole("tooltip").textContent(),
        "Chips · Standard · 3 / 20 Packungen",
      );
      await second.mouse.move(8, 8);
      await second.getByRole("tooltip").waitFor({ state: "hidden" });
      const customerFill = await second
        .locator('[data-checkout-spot="customer"] polygon')
        .evaluate((node) => getComputedStyle(node).fill);
      const shirtFill = await second
        .locator('[data-actor^="customer-"] [data-body] path[fill]')
        .first()
        .evaluate((node) => getComputedStyle(node).fill);
      assert.equal(customerFill, shirtFill);
      await shelfMenu.getByText("3 im Lager").waitFor();
      await shelfMenu
        .getByRole("button", { name: "Mitarbeitende zum Nachfüllen einteilen" })
        .click();
      await second
        .getByText("Nachfüllen für Mitarbeitende vorgemerkt.")
        .waitFor();
      await second
        .locator('[data-advice-icon][visibility="visible"]')
        .waitFor();
      await second.mouse.click(100, 155);
      await second.keyboard.press("Space");
      await second.getByRole("button", { name: "Spiel pausieren" }).waitFor();
      await second
        .locator('[data-checkout-icon][visibility="visible"]')
        .first()
        .waitFor({ timeout: 5000 });
      const payment = second.locator("[data-payment-amount='150']");
      await payment.waitFor({ timeout: 5000 });
      assert.match(await payment.textContent(), /1,50\s*€/);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
}

for (const name of selected) {
  test(`${name}: compare two football test runs without replacing the regular save`, async () => {
    const browser = await browsers[name].launch();
    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      const game = await context.newPage();
      await game.goto(url);
      await game
        .getByRole("button", { name: "Eine Spielstunde vorspulen" })
        .click();
      await game.getByRole("button", { name: "Spielmenü" }).click();
      const testTab = context.waitForEvent("page");
      await game
        .getByRole("link", { name: "Fußballspiel-Test öffnen" })
        .click();
      const playtest = await testTab;
      const clock = playtest.locator("#clock");
      await clock.getByText("Donnerstag · Woche 1").waitFor();
      assert.equal(await clock.locator("strong").textContent(), "12:00");
      await playtest
        .getByRole("button", { name: "Spiel fortsetzen" })
        .waitFor();

      async function completeEvent() {
        // Use the ordinary one-hour control to advance the paused game to Saturday at 18:00.
        await playtest.evaluate(() => {
          for (let hour = 0; hour < 54; hour++) {
            document.querySelector('[data-action="hour"]').click();
          }
        });
        await clock.getByText("Samstag · Woche 1").waitFor();
        assert.equal(await clock.locator("strong").textContent(), "18:00");
        await playtest
          .getByRole("button", { name: "Kalender", exact: true })
          .click();
        const results = playtest.getByRole("region", {
          name: "Ereignisauswertung",
        });
        await results.getByRole("heading", { name: "Fußballspiel" }).waitFor();
        return results;
      }

      const control = await completeEvent();
      await control.getByText("1 Stück", { exact: true }).waitFor();
      assert.equal(
        await control
          .getByText("Ausverkauft")
          .locator("..")
          .locator("strong")
          .textContent(),
        "10",
      );
      await playtest.keyboard.press("Escape");

      await playtest.getByRole("button", { name: "Spielmenü" }).click();
      playtest.once("dialog", (dialog) => dialog.accept());
      await playtest
        .getByRole("button", { name: "Testspielstand zurücksetzen" })
        .click();
      await playtest.getByText("Testspielstand zurückgesetzt.").waitFor();
      await playtest.reload();
      await clock.getByText("Donnerstag · Woche 1").waitFor();
      assert.equal(await clock.locator("strong").textContent(), "12:00");

      await playtest
        .getByRole("button", { name: "Lager", exact: true })
        .click();
      const assortment = playtest.getByRole("dialog", {
        name: "Lager und Verkaufspreise",
      });
      await assortment
        .getByRole("columnheader", { name: "Verkauft (24 Std.)" })
        .waitFor();
      await playtest.keyboard.press("Escape");

      await playtest
        .getByRole("button", { name: "Einkauf", exact: true })
        .click();
      const preview = playtest.locator("#order-arrival");
      await preview
        .getByText("Voraussichtliche Ankunft: Freitag, 12:00")
        .waitFor();
      await playtest.getByLabel("Kartons Chips Standard").fill("1");
      await preview.getByText("Fußballspiel · Ankunft vor Beginn").waitFor();
      await playtest
        .getByRole("button", { name: "Bestellung auslösen" })
        .click();
      await playtest
        .locator(".delivery")
        .getByText(/Freitag, 12:00/)
        .waitFor();
      await playtest.keyboard.press("Escape");

      await playtest.getByRole("button", { name: "Dienstplan" }).click();
      await playtest.getByRole("button", { name: /Sa .*Fußballspiel/ }).click();
      await playtest
        .getByText(/Kein Personal eingeplant: 14:00–18:00/)
        .waitFor();
      await playtest.getByLabel("Schichtende").fill("18:00");
      await playtest
        .getByRole("button", { name: "Nur für diese Woche speichern" })
        .click();
      await playtest
        .getByText(/Während der Öffnung ist Personal eingeplant/)
        .waitFor();
      await playtest.keyboard.press("Escape");

      const prepared = await completeEvent();
      await prepared.getByText("6 Stück", { exact: true }).waitFor();
      await prepared.getByText(/4,80\s*€/).waitFor();
      assert.equal(
        await prepared.getByText("Ausverkauft", { exact: true }).count(),
        0,
      );

      await game.reload();
      await game.locator("#clock").getByText("Montag · Woche 1").waitFor();
      assert.equal(await game.locator("#clock strong").textContent(), "10:00");
    } finally {
      await browser.close();
    }
  });
}

for (const name of selected) {
  test(`${name}: a picked item moves from the shelf display to the customer basket`, async () => {
    const browser = await browsers[name].launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
      });
      await page.goto(url);
      await page.getByText("Lokal gespeichert", { exact: true }).waitFor();
      await page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open("shop-sim", 2);
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const transaction = db.transaction("snapshots", "readwrite");
              const store = transaction.objectStore("snapshots");
              const snapshot = store.get("current");
              snapshot.onsuccess = () => {
                const state = snapshot.result;
                state.furniture.find(
                  (fixture) => fixture.kind === "chips",
                ).units = 1;
                state.inventory.chips.value = 70;
                state.workers.find((worker) => worker.id === "ceo").role =
                  "stock";
                state.customers.push({
                  id: state.nextId++,
                  point: { x: 2, y: 3 },
                  product: "chips",
                  budget: 200,
                  willingness: 200,
                  needsAdvice: false,
                  stage: "shopping",
                  deadline: 1000,
                });
                state.exceptions[0] = { open: 0, close: 0, start: 0, end: 0 };
                store.put(state, "current");
              };
              transaction.oncomplete = () => {
                db.close();
                resolve();
              };
              transaction.onabort = () => {
                db.close();
                reject(transaction.error);
              };
            };
          }),
      );
      await page.reload();
      const shelf = page.getByRole("button", {
        name: "Regal Chips Standard auswählen",
      });
      await shelf.waitFor();
      assert.equal(await shelf.getAttribute("data-units"), "1");
      await page
        .getByRole("button", { name: "Eine Spielstunde vorspulen" })
        .click();
      assert.equal(await shelf.getAttribute("data-units"), "0");

      await page.getByRole("button", { name: "Lager", exact: true }).click();
      const assortment = page.getByRole("dialog", {
        name: "Lager und Verkaufspreise",
      });
      const column = await assortment
        .getByRole("columnheader", { name: "Im Kundenkorb" })
        .evaluate((node) => node.cellIndex);
      const chips = assortment.getByRole("row", { name: /Chips Standard/ });
      await chips.waitFor();
      assert.equal(
        await chips.locator("td, th").nth(column).textContent(),
        "1",
      );
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Personal", exact: true }).click();
      const team = page.getByRole("dialog", { name: "Personal" });
      await team.getByLabel("Aufgabe für CEO").selectOption("checkout");
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Eine Spielstunde vorspulen" })
        .click();
      assert.equal(await shelf.getAttribute("data-units"), "0");
      await page.getByRole("button", { name: "Lager", exact: true }).click();
      assert.equal(await chips.count(), 0);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Finanzen", exact: true }).click();
      await page.getByText("Verkauf · Chips").waitFor();
      const transactions = page.locator(".ledger");
      assert.equal(await transactions.getByText("Wareneinsatz").count(), 0);
      const report = page.getByRole("table", {
        name: "Absatz und Gewinn je Artikel",
      });
      const chipsSales = report.getByRole("row", { name: /Chips Standard/ });
      await chipsSales.getByText("1 Stück", { exact: true }).waitFor();
      await chipsSales.getByText(/0,80\s*€/).waitFor();
      const article = page.getByLabel("Artikel", { exact: true });
      const quality = page.getByLabel("Qualität", { exact: true });
      await article.selectOption("chips");
      await quality.selectOption("red");
      await page.getByText(/Keine Verkäufe für diese Auswahl/).waitFor();
      await transactions.getByText("Verkauf · Chips").waitFor();
      await quality.selectOption("blue");
      await chipsSales.waitFor();
      await page.getByRole("button", { name: "Heute", exact: true }).click();
      assert.equal(await article.inputValue(), "chips");
      assert.equal(await quality.inputValue(), "blue");
      await chipsSales.waitFor();
    } finally {
      await browser.close();
    }
  });
}
