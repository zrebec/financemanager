import { deleteItem, ensureMonth } from '../../src/core/index';
import type { AppState } from '../../src/core/index';
import type { KeyValueBackend } from '../../src/storage/index';
import { makeCtx, must, p3State } from '../core/helpers';

/** Platný stav s daným rev. */
export function stateWithRev(rev: number): AppState {
  const ctx = makeCtx();
  let s = p3State(ctx);
  s = ensureMonth(s, '2027-01', ctx);
  s = deleteItem(s, must(s.items.find((i) => i.name === 'ChatGPT')).id, ctx);
  return { ...s, rev };
}

export interface FakeBackend extends KeyValueBackend {
  data: string | null;
  writes: string[];
}

export interface FakeOptions {
  initial?: string | null;
  readError?: boolean;
  readThrowsSync?: boolean;
  writeError?: boolean;
  writeThrowsSync?: boolean;
  /** Oneskorenie zápisu v ms pre n-tý zápis (0-based); predvolene 0. */
  writeDelay?: (callIndex: number) => number;
}

export function fakeBackend(name: string, options: FakeOptions = {}): FakeBackend {
  let calls = 0;
  const backend: FakeBackend = {
    name,
    data: options.initial ?? null,
    writes: [],
    read(): Promise<string | null> {
      if (options.readThrowsSync) throw new Error('sync read');
      if (options.readError) return Promise.reject(new Error('read failed'));
      return Promise.resolve(backend.data);
    },
    write(text: string): Promise<void> {
      const index = calls;
      calls += 1;
      if (options.writeThrowsSync) throw new Error('sync write');
      const delay = options.writeDelay?.(index) ?? 0;
      return new Promise((resolve, reject) => {
        setTimeout(() => {
          if (options.writeError) {
            reject(new Error('write failed'));
            return;
          }
          backend.data = text;
          backend.writes.push(text);
          resolve();
        }, delay);
      });
    },
  };
  return backend;
}
