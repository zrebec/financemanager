import { describe, expect, it } from 'vitest';
import type { AppState, Payment } from '../../src/core/index';
import {
  addItem,
  deleteItem,
  emptyState,
  findItem,
  itemSummary,
  itemsOfMonth,
  monthSummary,
  paymentsOfItem,
  sortedItems,
  undoLastPayment,
} from '../../src/core/index';
import { decemberEmpty, idOf, input, itemByName, makeCtx, must, p3State, pay } from './helpers';

describe('emptyState', () => {
  it('má tvar zo zadania', () => {
    expect(emptyState()).toEqual({ schemaVersion: 1, rev: 0, items: [], payments: [], months: [] });
  });
  it('vracia vždy nový objekt', () => {
    expect(emptyState()).not.toBe(emptyState());
  });
});

describe('findItem, itemsOfMonth, paymentsOfItem', () => {
  it('findItem nevráti zmazanú ani neznámu', () => {
    const ctx = makeCtx();
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    const id = idOf(s, 'A');
    expect(findItem(s, id)?.name).toBe('A');
    expect(findItem(s, 'nie-je')).toBeNull();
    s = deleteItem(s, id, ctx);
    expect(findItem(s, id)).toBeNull();
  });
  it('itemsOfMonth: nezmazané, v poradí vzniku, iba daný mesiac', () => {
    const ctx = makeCtx();
    let s = decemberEmpty(ctx);
    s = addItem(s, '2026-12', input({ name: 'A' }), ctx);
    s = addItem(s, '2026-12', input({ name: 'B' }), ctx);
    s = addItem(s, '2026-12', input({ name: 'C' }), ctx);
    s = deleteItem(s, idOf(s, 'B'), ctx);
    expect(itemsOfMonth(s, '2026-12').map((i) => i.name)).toEqual(['A', 'C']);
    expect(itemsOfMonth(s, '2027-01')).toEqual([]);
  });
  it('paymentsOfItem: nezmazané, v poradí vzniku', () => {
    const ctx = makeCtx();
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 4 }), ctx);
    s = pay(s, 'A', ctx, 3);
    const id = idOf(s, 'A');
    const all = s.payments.map((p) => p.id);
    expect(paymentsOfItem(s, id).map((p) => p.id)).toEqual(all);
    s = undoLastPayment(s, id, ctx);
    expect(paymentsOfItem(s, id).map((p) => p.id)).toEqual(all.slice(0, 2));
    expect(paymentsOfItem(s, 'iné')).toEqual([]);
  });
});

describe('itemSummary', () => {
  it('2.2: Miška 4 x 40 EUR s jedným zaplatením', () => {
    const s = p3State();
    const sum = itemSummary(s, itemByName(s, 'Miška Teoložka'));
    expect(sum).toEqual({ paidCount: 1, paidCents: 4000, remainingCents: 12000, totalCents: 16000, fullyPaid: false });
  });
  it('bez zaplatenia', () => {
    const ctx = makeCtx();
    const s = addItem(decemberEmpty(ctx), '2026-12', input({ amountCents: 2500, frequency: 3 }), ctx);
    expect(itemSummary(s, itemByName(s, 'Položka'))).toEqual({
      paidCount: 0, paidCents: 0, remainingCents: 7500, totalCents: 7500, fullyPaid: false,
    });
  });
  it('zmazané zaplatenia sa nepočítajú', () => {
    const ctx = makeCtx();
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ amountCents: 1000, frequency: 2 }), ctx);
    s = pay(s, 'Položka', ctx, 2);
    s = undoLastPayment(s, idOf(s, 'Položka'), ctx);
    expect(itemSummary(s, itemByName(s, 'Položka'))).toEqual({
      paidCount: 1, paidCents: 1000, remainingCents: 1000, totalCents: 2000, fullyPaid: false,
    });
  });
  it('fullyPaid = paidCount >= frequency', () => {
    const ctx = makeCtx();
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ frequency: 2 }), ctx);
    s = pay(s, 'Položka', ctx, 2);
    const sum = itemSummary(s, itemByName(s, 'Položka'));
    expect(sum.fullyPaid).toBe(true);
    expect(sum.remainingCents).toBe(0);
    expect(sum.totalCents).toBe(sum.paidCents);
  });
  it('viac zaplatení ako frekvencia (ručný stav): remaining 0, fullyPaid', () => {
    const ctx = makeCtx();
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ amountCents: 1000, frequency: 1 }), ctx);
    const item = itemByName(s, 'Položka');
    const extra: Payment = {
      id: 'x1', itemId: item.id, paidOn: '2026-12-02', amountCents: 1000,
      createdAt: 'a', updatedAt: 'a', deletedAt: null,
    };
    const extra2: Payment = { ...extra, id: 'x2' };
    s = { ...s, payments: [extra, extra2] };
    expect(itemSummary(s, item)).toEqual({
      paidCount: 2, paidCents: 2000, remainingCents: 0, totalCents: 2000, fullyPaid: true,
    });
  });
});

describe('monthSummary', () => {
  it('súčet cez nezmazané položky a vždy total = paid + remaining', () => {
    const s = p3State();
    const sum = monthSummary(s, '2026-12');
    expect(sum.paidCents).toBe(4000 + 2200);
    expect(sum.remainingCents).toBe(60000 + 12000);
    expect(sum.totalCents).toBe(sum.paidCents + sum.remainingCents);
  });
  it('zmazaná položka (aj so zaplateniami) sa nepočíta', () => {
    const ctx = makeCtx();
    const base = p3State(ctx);
    const s = deleteItem(base, idOf(base, 'ChatGPT'), ctx);
    expect(monthSummary(s, '2026-12').paidCents).toBe(4000);
  });
  it('mesiac bez položiek je nulový', () => {
    expect(monthSummary(decemberEmpty(), '2026-12')).toEqual({ totalCents: 0, paidCents: 0, remainingCents: 0 });
  });

  describe('draft (2.3)', () => {
    function hypoteka(): AppState {
      const ctx = makeCtx();
      return addItem(decemberEmpty(ctx), '2026-12', input({ name: 'Hypotéka', amountCents: 60000 }), ctx);
    }
    it('P1 krok 1: iba Hypotéka -> 60000', () => {
      expect(monthSummary(hypoteka(), '2026-12').remainingCents).toBe(60000);
    });
    it('P1 krok 2: nová rozpísaná 40 EUR x 1 -> 64000', () => {
      const sum = monthSummary(hypoteka(), '2026-12', { itemId: null, amountCents: 4000, frequency: 1 });
      expect(sum.remainingCents).toBe(64000);
      expect(sum.totalCents).toBe(64000);
      expect(sum.paidCents).toBe(0);
    });
    it('P1 krok 3: frekvencia 4 -> 76000', () => {
      const sum = monthSummary(hypoteka(), '2026-12', { itemId: null, amountCents: 4000, frequency: 4 });
      expect(sum.remainingCents).toBe(76000);
      expect(sum.totalCents).toBe(76000);
    });
    it('nová s neplatnou sumou (null) pridá 0', () => {
      const sum = monthSummary(hypoteka(), '2026-12', { itemId: null, amountCents: null, frequency: 4 });
      expect(sum).toEqual({ totalCents: 60000, paidCents: 0, remainingCents: 60000 });
    });
    it('po zrušení (bez draftu) sa súhrn vráti na uložený stav', () => {
      const s = hypoteka();
      expect(monthSummary(s, '2026-12').remainingCents).toBe(60000);
    });
    it('P5: úprava sumy na 45 EUR po jednom zaplatení -> paid 4000, remaining 13500, total 17500', () => {
      const ctx = makeCtx();
      let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'Miška Teoložka', amountCents: 4000, frequency: 4 }), ctx);
      s = pay(s, 'Miška Teoložka', ctx);
      const sum = monthSummary(s, '2026-12', { itemId: idOf(s, 'Miška Teoložka'), amountCents: 4500, frequency: 4 });
      expect(sum).toEqual({ paidCents: 4000, remainingCents: 13500, totalCents: 17500 });
    });
    it('úprava: zostatok = draftAmount x max(0, draftFrequency - paidCount)', () => {
      const ctx = makeCtx();
      let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'M', amountCents: 4000, frequency: 4 }), ctx);
      s = pay(s, 'M', ctx, 2);
      const id = idOf(s, 'M');
      expect(monthSummary(s, '2026-12', { itemId: id, amountCents: 1000, frequency: 5 }).remainingCents).toBe(3000);
      expect(monthSummary(s, '2026-12', { itemId: id, amountCents: 1000, frequency: 2 }).remainingCents).toBe(0);
      expect(monthSummary(s, '2026-12', { itemId: id, amountCents: 1000, frequency: 1 }).remainingCents).toBe(0);
    });
    it('úprava s neplatnou sumou: zostatok tejto položky je 0, zaplatené ostáva', () => {
      const ctx = makeCtx();
      let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'M', amountCents: 4000, frequency: 4 }), ctx);
      s = pay(s, 'M', ctx);
      const sum = monthSummary(s, '2026-12', { itemId: idOf(s, 'M'), amountCents: null, frequency: 4 });
      expect(sum).toEqual({ paidCents: 4000, remainingCents: 0, totalCents: 4000 });
    });
    it('úprava jednej položky sa nedotkne ostatných', () => {
      const s = p3State();
      const sum = monthSummary(s, '2026-12', { itemId: idOf(s, 'Miška Teoložka'), amountCents: 4500, frequency: 4 });
      expect(sum.remainingCents).toBe(60000 + 13500 + 0);
      expect(sum.paidCents).toBe(6200);
    });
    it('draft s neznámym itemId sa ignoruje', () => {
      const s = p3State();
      expect(monthSummary(s, '2026-12', { itemId: 'neexistuje', amountCents: 9999, frequency: 9 }))
        .toEqual(monthSummary(s, '2026-12'));
    });
    it('draft so zmazanou položkou sa ignoruje', () => {
      const ctx = makeCtx();
      let s = p3State(ctx);
      const id = idOf(s, 'Hypotéka');
      s = deleteItem(s, id, ctx);
      expect(monthSummary(s, '2026-12', { itemId: id, amountCents: 9999, frequency: 9 }))
        .toEqual(monthSummary(s, '2026-12'));
    });
    it('draft položky z iného mesiaca sa ignoruje', () => {
      const s = p3State();
      expect(monthSummary(s, '2027-01', { itemId: idOf(s, 'Hypotéka'), amountCents: 100, frequency: 2 }))
        .toEqual({ totalCents: 0, paidCents: 0, remainingCents: 0 });
    });
  });
});

describe('sortedItems', () => {
  it('najprv nezaplatené, potom zaplatené; v skupinách poradie vzniku', () => {
    const ctx = makeCtx();
    let s = decemberEmpty(ctx);
    for (const n of ['A', 'B', 'C', 'D']) s = addItem(s, '2026-12', input({ name: n }), ctx);
    s = pay(s, 'A', ctx);
    s = pay(s, 'C', ctx);
    expect(sortedItems(s, '2026-12').map((i) => i.name)).toEqual(['B', 'D', 'A', 'C']);
  });
  it('po vrátení platby sa položka vráti medzi nezaplatené', () => {
    const ctx = makeCtx();
    let s = decemberEmpty(ctx);
    for (const n of ['A', 'B']) s = addItem(s, '2026-12', input({ name: n }), ctx);
    s = pay(s, 'A', ctx);
    s = undoLastPayment(s, idOf(s, 'A'), ctx);
    expect(sortedItems(s, '2026-12').map((i) => i.name)).toEqual(['A', 'B']);
  });
  it('zmazané položky sa vynechajú', () => {
    const ctx = makeCtx();
    let s = decemberEmpty(ctx);
    for (const n of ['A', 'B']) s = addItem(s, '2026-12', input({ name: n }), ctx);
    s = deleteItem(s, idOf(s, 'A'), ctx);
    expect(sortedItems(s, '2026-12').map((i) => i.name)).toEqual(['B']);
    expect(must(sortedItems(s, '2026-12')[0]).name).toBe('B');
  });
});
