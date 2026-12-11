import { readSnapshot } from "./migrations.ts";
import type { Entry, State } from "./model.ts";

const DATABASE = "shop-sim";
// Version 2 keeps the ledger in its own store so a save only writes new bookings.
const DATABASE_VERSION = 2;
const STORE = "snapshots";
const LEDGER = "ledger";
const SLOT = "current";
const REVISION = "revision";

export class SaveConflict extends Error {}

function request<T>(target: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    target.onsuccess = () => resolve(target.result);
    target.onerror = () => reject(target.error);
  });
}

/**
 * The game state is stored as a snapshot without its ledger plus the ledger entries keyed by
 * their position. Snapshot, ledger and revision are written in one transaction.
 */
export class SavedGame {
  private database?: Promise<IDBDatabase>;
  private revision = 0;
  /** The ledger array written last and how many of its entries the database holds. */
  private savedLedger?: Entry[];
  private savedLength = 0;

  constructor(private readonly databaseName = DATABASE) {}

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(this.databaseName, DATABASE_VERSION);
      opening.onupgradeneeded = () => {
        const database = opening.result;
        if (!database.objectStoreNames.contains(STORE))
          database.createObjectStore(STORE);
        if (!database.objectStoreNames.contains(LEDGER))
          database.createObjectStore(LEDGER);
      };
      opening.onsuccess = () => {
        const database = opening.result;
        database.onversionchange = () => {
          database.close();
          this.database = undefined;
        };
        resolve(database);
      };
      opening.onerror = () => reject(opening.error);
      opening.onblocked = () =>
        reject(new Error("Der Spielstand ist in einem anderen Tab geöffnet."));
    }).catch((error: unknown) => {
      this.database = undefined;
      throw error;
    });
    return this.database;
  }

  async load(): Promise<State | undefined> {
    const database = await this.open();
    const transaction = database.transaction([STORE, LEDGER]);
    const store = transaction.objectStore(STORE);
    const [snapshot, revision, entries] = await Promise.all([
      request<unknown>(store.get(SLOT)),
      request<unknown>(store.get(REVISION)),
      request<unknown[]>(transaction.objectStore(LEDGER).getAll()),
    ]);
    this.revision = typeof revision === "number" ? revision : 0;
    if (snapshot === undefined) return undefined;
    if (
      typeof snapshot === "object" &&
      snapshot !== null &&
      "ledger" in snapshot
    ) {
      // Saves from database version 1 still contain their ledger; the next save moves it.
      const state = readSnapshot(snapshot);
      this.savedLedger = undefined;
      this.savedLength = 0;
      return state;
    }
    const { ledgerLength, ...rest } = snapshot as { ledgerLength?: unknown };
    const length =
      typeof ledgerLength === "number" ? ledgerLength : entries.length;
    const state = readSnapshot({ ...rest, ledger: entries.slice(0, length) });
    this.savedLedger = state.ledger;
    this.savedLength = state.ledger.length;
    return state;
  }

  async save(state: State): Promise<void> {
    const { ledger, ...rest } = state;
    const length = ledger.length;
    const rewrite = ledger !== this.savedLedger || length < this.savedLength;
    // The last saved entry may be the running wage entry, which can still have grown.
    const from = rewrite ? 0 : Math.max(0, this.savedLength - 1);
    // Copy now: the simulation keeps running until the transaction writes.
    const snapshot = structuredClone({ ...rest, ledgerLength: length });
    const entries = ledger.slice(from).map((entry) => ({ ...entry }));
    const database = await this.open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction([STORE, LEDGER], "readwrite");
      const store = transaction.objectStore(STORE);
      const bookings = transaction.objectStore(LEDGER);
      const current = store.get(REVISION);
      const next = this.revision + 1;
      let conflict = false;
      current.onsuccess = () => {
        if ((current.result ?? 0) !== this.revision) {
          conflict = true;
          transaction.abort();
          return;
        }
        if (rewrite) bookings.clear();
        entries.forEach((entry, index) => bookings.put(entry, from + index));
        store.put(snapshot, SLOT);
        store.put(next, REVISION);
      };
      transaction.oncomplete = () => {
        this.revision = next;
        this.savedLedger = ledger;
        this.savedLength = length;
        resolve();
      };
      transaction.onabort = () =>
        reject(conflict ? new SaveConflict() : transaction.error);
    });
  }
}
