import { mountApp } from '../../src/app/mount';
import type { AppHandle } from '../../src/app/mount';
import { addItem, emptyState, ensureMonth } from '../../src/core/index';
import type { AppState, Ctx, ItemInput } from '../../src/core/index';
import { createPersistence } from '../../src/storage/index';
import type { KeyValueBackend, Persistence } from '../../src/storage/index';
import { input, makeCtx, must } from '../core/helpers';

export interface MemoryBackend extends KeyValueBackend {
  text: string | null;
}

export function memoryBackend(initial: AppState | null): MemoryBackend {
  const backend: MemoryBackend = {
    name: 'memory',
    text: initial === null ? null : JSON.stringify(initial),
    read: () => Promise.resolve(backend.text),
    write: (text) => {
      backend.text = text;
      return Promise.resolve();
    },
  };
  return backend;
}

/** Prázdny december 2026 s danými položkami (bez zaplatení). */
export function decemberWith(items: Array<Partial<ItemInput>>, ctx: Ctx = makeCtx()): AppState {
  let s = ensureMonth(emptyState(), '2026-12', ctx);
  for (const item of items) s = addItem(s, '2026-12', input(item), ctx);
  return s;
}

/** P1: Hypotéka 600 € (1×) a Miška Teoložka 40 € (4×, nedeľa), nič nezaplatené. */
export function p1State(): AppState {
  return decemberWith([
    { name: 'Hypotéka', amountCents: 60000, frequency: 1, isTemplate: true },
    { name: 'Miška Teoložka', amountCents: 4000, frequency: 4, weekday: 7, isTemplate: true },
  ]);
}

export interface Harness {
  root: HTMLElement;
  handle: AppHandle;
  backend: MemoryBackend;
  persistence: Persistence;
  setNow(date: Date): void;
  q(testId: string, within?: ParentNode): HTMLElement;
  qa(testId: string, within?: ParentNode): HTMLElement[];
  maybe(testId: string, within?: ParentNode): HTMLElement | null;
  row(name: string): HTMLElement;
  rowNames(): string[];
  idOf(name: string): string;
  click(testId: string, within?: ParentNode): Promise<void>;
  clickIn(row: HTMLElement, testId: string): Promise<void>;
  remount(): Promise<void>;
  destroy(): void;
}

export interface HarnessOptions {
  now?: Date;
  toastMs?: number;
  backend?: MemoryBackend;
}

export async function mountHarness(state: AppState | null, options: HarnessOptions = {}): Promise<Harness> {
  let now = options.now ?? new Date(2026, 11, 14, 10, 0);
  let n = 0;
  const backend = options.backend ?? memoryBackend(state);
  const persistence = createPersistence([backend]);
  const root = document.createElement('div');
  document.body.append(root);

  const deps = () => ({
    now: () => now,
    newId: () => `app-${++n}`,
    persistence,
    localStorage: window.localStorage,
    toastMs: options.toastMs ?? 60000,
  });
  const harness = {
    root,
    backend,
    persistence,
    setNow: (d: Date) => {
      now = d;
    },
  } as unknown as Harness;
  harness.handle = await mountApp(root, deps());

  const find = (id: string, within: ParentNode = root): HTMLElement | null =>
    within.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  harness.maybe = find;
  harness.q = (id, within) => must(find(id, within));
  harness.qa = (id, within = root) => [...within.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
  harness.rowNames = () => harness.qa('item').map((r) => harness.q('item-name', r).textContent ?? '');
  harness.row = (name) =>
    must(harness.qa('item').find((r) => harness.q('item-name', r).textContent === name));
  harness.idOf = (name) => must(harness.row(name).dataset.itemId);
  harness.click = async (id, within) => {
    harness.q(id, within).click();
    await harness.handle.whenIdle();
  };
  harness.clickIn = async (row, id) => {
    harness.q(id, row).click();
    await harness.handle.whenIdle();
  };
  harness.remount = async () => {
    harness.handle.destroy();
    harness.handle = await mountApp(root, deps());
  };
  harness.destroy = () => {
    harness.handle.destroy();
    root.remove();
  };
  return harness;
}
