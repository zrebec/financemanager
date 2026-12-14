import { emptyState, validateState } from '../core/index';
import type { AppState } from '../core/index';

export interface KeyValueBackend {
  readonly name: string;
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

export type BackendStatus = 'ok' | 'missing' | 'corrupt' | 'error';

export interface LoadResult {
  state: AppState;
  found: boolean;
  statuses: BackendStatus[];
  corruptTexts: Array<{ backend: string; text: string }>;
  healed: boolean;
}

export interface SaveResult {
  ok: boolean;
  failed: string[];
}

export interface Persistence {
  load(): Promise<LoadResult>;
  save(state: AppState): Promise<SaveResult>;
}

// Kľúč stavu v localStorage. Appka podľa neho spozná zmenu z iného okna (9.4).
export const STATE_KEY = 'fm.state.v1';

export function createLocalStorageBackend(storage: Storage, key = STATE_KEY): KeyValueBackend {
  return {
    name: 'localStorage',
    read: async () => storage.getItem(key),
    write: async (text) => {
      storage.setItem(key, text);
    },
  };
}

const IDB_STORE = 'kv';
const IDB_KEY = 'state';

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB: požiadavka zlyhala'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(transaction.error ?? new Error('IndexedDB: transakcia zlyhala'));
    transaction.oncomplete = () => resolve();
    transaction.onerror = fail;
    transaction.onabort = fail;
  });
}

function openDatabase(factory: IDBFactory, dbName: string): Promise<IDBDatabase> {
  const request = factory.open(dbName, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(IDB_STORE);
  };
  return requestResult(request);
}

// Spojenie sa otvára pre každú operáciu: Safari vie dlho otvorené spojenie na pozadí stratiť.
async function withDatabase<T>(
  factory: IDBFactory,
  dbName: string,
  work: (db: IDBDatabase) => Promise<T>,
): Promise<T> {
  const db = await openDatabase(factory, dbName);
  try {
    return await work(db);
  } finally {
    db.close();
  }
}

export function createIndexedDbBackend(factory: IDBFactory, dbName = 'financemanager'): KeyValueBackend {
  return {
    name: 'indexedDB',
    read: () =>
      withDatabase(factory, dbName, async (db) => {
        const store = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE);
        const value: unknown = await requestResult(store.get(IDB_KEY));
        if (value === undefined) return null;
        if (typeof value !== 'string') throw new Error('IndexedDB: uložená hodnota nie je text');
        return value;
      }),
    write: (text) =>
      withDatabase(factory, dbName, async (db) => {
        // 'strict': zápis je hotový až vtedy, keď je naozaj na disku.
        const transaction = db.transaction(IDB_STORE, 'readwrite', { durability: 'strict' });
        transaction.objectStore(IDB_STORE).put(text, IDB_KEY);
        await transactionDone(transaction);
      }),
  };
}

const DEFAULT_TIMEOUT_MS = 4000;

// Výsledok jednej operácie backendu. Výnimka, zamietnutie aj prekročený limit sú chyba.
type Attempt<T> = { ok: true; value: T } | { ok: false };

// Operácia sa spustí hneď, nie až v ďalšom kroku: synchrónny zápis do localStorage
// je tak hotový ešte počas volania save.
function attempt<T>(operation: () => Promise<T>, timeoutMs: number): Promise<Attempt<T>> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false }), timeoutMs);
    const finish = (result: Attempt<T>): void => {
      clearTimeout(timer);
      resolve(result);
    };
    try {
      operation().then(
        (value) => finish({ ok: true, value }),
        () => finish({ ok: false }),
      );
    } catch {
      finish({ ok: false });
    }
  });
}

// Fronta jedného backendu: operácie idú po jednej a na zápis čaká iba najnovší text.
interface Lane {
  readonly name: string;
  read(): Promise<Attempt<string | null>>;
  // true = prešiel zápis tohto textu alebo novšieho, ktorý ho nahradil.
  write(text: string): Promise<boolean>;
}

interface WaitingWrite {
  text: string;
  readonly done: Promise<boolean>;
}

function createLane(backend: KeyValueBackend, timeoutMs: number): Lane {
  const jobs: Array<() => Promise<void>> = [];
  let busy = false;
  let waiting: WaitingWrite | null = null;

  function enqueue<T>(operation: () => Promise<T>): Promise<Attempt<T>> {
    return new Promise((resolve) => {
      jobs.push(() => attempt(operation, timeoutMs).then(resolve));
    });
  }

  function pump(): void {
    if (busy) return;
    const job = jobs.shift();
    if (job === undefined) return;
    busy = true;
    void job().then(() => {
      busy = false;
      pump();
    });
  }

  function read(): Promise<Attempt<string | null>> {
    const result = enqueue(() => backend.read());
    pump();
    return result;
  }

  function write(text: string): Promise<boolean> {
    if (waiting !== null) {
      // Starší čakajúci text sa nezapíše; jeho volajúci dostane výsledok novšieho.
      waiting.text = text;
      return waiting.done;
    }
    const entry: WaitingWrite = {
      text,
      done: enqueue(() => {
        waiting = null;
        return backend.write(entry.text);
      }).then((result) => result.ok),
    };
    waiting = entry;
    pump();
    return entry.done;
  }

  return { name: backend.name, read, write };
}

type ReadOutcome =
  | { status: 'ok'; state: AppState }
  | { status: 'corrupt'; text: string }
  | { status: 'missing' | 'error' };

interface LaneRead {
  lane: Lane;
  outcome: ReadOutcome;
}

function parseState(text: string): AppState | null {
  try {
    return validateState(JSON.parse(text));
  } catch {
    return null;
  }
}

function toOutcome(result: Attempt<string | null>): ReadOutcome {
  if (!result.ok) return { status: 'error' };
  if (result.value === null) return { status: 'missing' };
  const state = parseState(result.value);
  return state === null ? { status: 'corrupt', text: result.value } : { status: 'ok', state };
}

async function readLane(lane: Lane): Promise<LaneRead> {
  return { lane, outcome: toOutcome(await lane.read()) };
}

function pickState(outcomes: ReadOutcome[]): AppState | null {
  let best: AppState | null = null;
  for (const outcome of outcomes) {
    if (outcome.status === 'ok' && (best === null || outcome.state.rev > best.rev)) best = outcome.state;
  }
  return best;
}

function needsHeal(outcome: ReadOutcome, state: AppState): boolean {
  switch (outcome.status) {
    case 'ok':
      return outcome.state.rev !== state.rev;
    // Backend, ktorý zlyhal alebo mlčal, sa neopravuje: load by čakal ďalší limit. Doplní ho najbližší save.
    case 'error':
      return false;
    case 'missing':
    case 'corrupt':
      return true;
  }
}

// Poškodená kópia sa prepíše iba vtedy, keď existuje dobrá; jej text ostáva v corruptTexts.
async function heal(reads: LaneRead[], state: AppState): Promise<boolean> {
  const text = JSON.stringify(state);
  const stale = reads.filter(({ outcome }) => needsHeal(outcome, state));
  const results = await Promise.all(stale.map(({ lane }) => lane.write(text)));
  return results.includes(true);
}

async function finishLoad(reads: LaneRead[], mayHeal: () => boolean): Promise<LoadResult> {
  const statuses = reads.map(({ outcome }) => outcome.status);
  const corruptTexts = reads.flatMap(({ lane, outcome }) =>
    outcome.status === 'corrupt' ? [{ backend: lane.name, text: outcome.text }] : []);
  const state = pickState(reads.map(({ outcome }) => outcome));
  if (state === null) return { state: emptyState(), found: false, statuses, corruptTexts, healed: false };
  const healed = mayHeal() && (await heal(reads, state));
  return { state, found: true, statuses, corruptTexts, healed };
}

async function saveTo(lanes: Lane[], text: string): Promise<SaveResult> {
  const results = await Promise.all(lanes.map(async (lane) => ((await lane.write(text)) ? null : lane.name)));
  const failed = results.filter((name) => name !== null);
  return { ok: failed.length < lanes.length, failed };
}

export function createPersistence(
  backends: KeyValueBackend[],
  options: { timeoutMs?: number } = {},
): Persistence {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const lanes = backends.map((backend) => createLane(backend, timeoutMs));
  // Počet volaní save. Ak niektoré prišlo počas load, oprava by prepísala novší stav starším.
  let saves = 0;
  return {
    async load() {
      const savesAtStart = saves;
      const reads = await Promise.all(lanes.map(readLane));
      return finishLoad(reads, () => saves === savesAtStart);
    },
    save(state) {
      saves += 1;
      return saveTo(lanes, JSON.stringify(state));
    },
  };
}
