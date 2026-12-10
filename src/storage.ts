import { readSnapshot } from "./migrations.ts";
import type { State } from "./model.ts";

const DATABASE = "shop-sim";
const STORE = "snapshots";
const SLOT = "current";
const REVISION = "revision";

export class SaveConflict extends Error {}

export class SavedGame {
  private database?: Promise<IDBDatabase>;
  private revision = 0;

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () =>
        reject(new Error("Der Spielstand ist in einem anderen Tab geöffnet."));
    }).catch((error: unknown) => {
      this.database = undefined;
      throw error;
    });
    return this.database;
  }

  async load(): Promise<State | undefined> {
    const database = await this.open();
    const snapshot = await new Promise<unknown>((resolve, reject) => {
      const transaction = database.transaction(STORE);
      const store = transaction.objectStore(STORE);
      const snapshotRequest = store.get(SLOT);
      const revisionRequest = store.get(REVISION);
      transaction.oncomplete = () => {
        this.revision = revisionRequest.result ?? 0;
        resolve(snapshotRequest.result);
      };
      transaction.onabort = () => reject(transaction.error);
    });
    return snapshot === undefined ? undefined : readSnapshot(snapshot);
  }

  async save(state: State): Promise<void> {
    const snapshot = structuredClone(state);
    const database = await this.open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      const store = transaction.objectStore(STORE);
      const request = store.get(REVISION);
      const next = this.revision + 1;
      let conflict = false;
      request.onsuccess = () => {
        if ((request.result ?? 0) !== this.revision) {
          conflict = true;
          transaction.abort();
          return;
        }
        store.put(snapshot, SLOT);
        store.put(next, REVISION);
      };
      transaction.oncomplete = () => {
        this.revision = next;
        resolve();
      };
      transaction.onabort = () =>
        reject(conflict ? new SaveConflict() : transaction.error);
    });
  }
}
