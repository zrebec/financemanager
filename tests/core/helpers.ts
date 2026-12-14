import {
  addItem,
  DomainError,
  emptyState,
  ensureMonth,
  findItem,
  payItem,
} from '../../src/core/index';
import type { AppState, Ctx, DomainErrorCode, Item, ItemInput, Weekday } from '../../src/core/index';

export const NBSP = ' ';

export function makeCtx(now: Date = new Date(2026, 11, 14, 10, 0)): Ctx & { ids: string[] } {
  let n = 0;
  const ids: string[] = [];
  return {
    now,
    ids,
    newId: () => {
      n += 1;
      const id = `id-${n}`;
      ids.push(id);
      return id;
    },
  };
}

export function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('očakávaná hodnota chýba');
  return value;
}

export function codeOf(fn: () => unknown): DomainErrorCode | null {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return null;
}

export function input(overrides: Partial<ItemInput> = {}): ItemInput {
  return { name: 'Položka', amountCents: 1000, frequency: 1, weekday: null, isTemplate: false, ...overrides };
}

export function badWeekday(value: number): Weekday {
  return value as unknown as Weekday;
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

export function itemByName(state: AppState, name: string): Item {
  return must(state.items.find((i) => i.name === name));
}

export function idOf(state: AppState, name: string): string {
  return itemByName(state, name).id;
}

/** Prázdny stav s mesiacom 2026-12. */
export function decemberEmpty(ctx: Ctx = makeCtx()): AppState {
  return ensureMonth(emptyState(), '2026-12', ctx);
}

export function pay(state: AppState, name: string, ctx: Ctx, times = 1): AppState {
  let s = state;
  for (let i = 0; i < times; i++) s = payItem(s, idOf(s, name), ctx);
  return s;
}

/** Stav z príkladu P3: december s Hypotékou, Miškou (1 zaplatenie) a ChatGPT (zaplatené). */
export function p3State(ctx: Ctx = makeCtx()): AppState {
  let s = decemberEmpty(ctx);
  s = addItem(s, '2026-12', input({ name: 'Hypotéka', amountCents: 60000, frequency: 1, isTemplate: true }), ctx);
  s = addItem(s, '2026-12', input({ name: 'Miška Teoložka', amountCents: 4000, frequency: 4, weekday: 7, isTemplate: true }), ctx);
  s = addItem(s, '2026-12', input({ name: 'ChatGPT', amountCents: 2200, frequency: 1, isTemplate: false }), ctx);
  s = pay(s, 'Miška Teoložka', ctx);
  s = pay(s, 'ChatGPT', ctx);
  return s;
}

export { findItem };
