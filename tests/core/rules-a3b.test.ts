import { describe, expect, it } from 'vitest';
import type { AppState, Weekday } from '../../src/core/index';
import {
  addItem,
  countWeekdayInMonth,
  deleteItem,
  dismissLeftover,
  ensureMonth,
  findItem,
  payItem,
  restoreItem,
  setPaymentDate,
  setTemplate,
  undoLastPayment,
  updateItem,
  validateState,
  ValidationError,
  weekdayCount,
  weekdayEvery,
  weekdayShort,
  MAX_AMOUNT_CENTS,
} from '../../src/core/index';
import { badWeekday, codeOf, decemberEmpty, idOf, input, makeCtx, must, p3State, pay } from './helpers';

const EARLY = new Date(2026, 11, 1, 8, 0);
const LATER = new Date(2026, 11, 14, 10, 0);
const LATER_ISO = LATER.toISOString();
const EARLY_ISO = EARLY.toISOString();

// ---------------------------------------------------------------- 4.3 dátumy

describe('4.3 INVALID_WEEKDAY pri funkciách s dňom v týždni', () => {
  const bad = [0, 8, -1, 1.5, Number.NaN];
  it.each(bad)('countWeekdayInMonth(%j) -> INVALID_WEEKDAY', (v) => {
    expect(codeOf(() => countWeekdayInMonth('2026-12', badWeekday(v)))).toBe('INVALID_WEEKDAY');
  });
  it.each(bad)('weekdayShort(%j) -> INVALID_WEEKDAY', (v) => {
    expect(codeOf(() => weekdayShort(badWeekday(v)))).toBe('INVALID_WEEKDAY');
  });
  it.each(bad)('weekdayEvery(%j) -> INVALID_WEEKDAY', (v) => {
    expect(codeOf(() => weekdayEvery(badWeekday(v)))).toBe('INVALID_WEEKDAY');
  });
  it.each(bad)('weekdayCount(%j, 4) -> INVALID_WEEKDAY', (v) => {
    expect(codeOf(() => weekdayCount(badWeekday(v), 4))).toBe('INVALID_WEEKDAY');
  });
});

describe('4.3 weekdayCount pre počet 0 používa tvar „pre 5 a viac“', () => {
  const zero: Array<[Weekday, string]> = [
    [1, '0 pondelkov'],
    [2, '0 utorkov'],
    [3, '0 stried'],
    [4, '0 štvrtkov'],
    [5, '0 piatkov'],
    [6, '0 sobôt'],
    [7, '0 nedieľ'],
  ];
  it.each(zero)('deň %j, počet 0 -> %s', (d, expected) => {
    expect(weekdayCount(d, 0)).toBe(expected);
  });
  it('0 nedieľ (príklad zo zadania)', () => {
    expect(weekdayCount(7, 0)).toBe('0 nedieľ');
  });
});

// ---------------------------------------------------------------- 4.5 poradie kontrol

describe('4.5 poradie kontrol: existencia, vstup, stav', () => {
  const badInput = input({ name: '', amountCents: 0, frequency: 0, weekday: badWeekday(9) });

  it('addItem: neznámy mesiac a neplatný vstup -> MONTH_NOT_FOUND', () => {
    const ctx = makeCtx(LATER);
    expect(codeOf(() => addItem(decemberEmpty(ctx), '2027-05', badInput, ctx))).toBe('MONTH_NOT_FOUND');
  });

  it('updateItem: neznáma položka a neplatný vstup -> ITEM_NOT_FOUND', () => {
    const ctx = makeCtx(LATER);
    expect(codeOf(() => updateItem(decemberEmpty(ctx), 'nie', badInput, ctx))).toBe('ITEM_NOT_FOUND');
  });

  it('updateItem: zmazaná položka a neplatný vstup -> ITEM_NOT_FOUND', () => {
    const ctx = makeCtx(LATER);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    const id = idOf(s, 'A');
    s = deleteItem(s, id, ctx);
    expect(codeOf(() => updateItem(s, id, badInput, ctx))).toBe('ITEM_NOT_FOUND');
  });

  it('updateItem: neplatný vstup má prednosť pred FREQUENCY_BELOW_PAID', () => {
    const ctx = makeCtx(LATER);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 4 }), ctx);
    s = pay(s, 'A', ctx, 3);
    const id = idOf(s, 'A');
    // frekvencia 0 je aj pod paidCount, aj neplatná: platí vstup
    expect(codeOf(() => updateItem(s, id, input({ name: 'A', frequency: 0 }), ctx))).toBe('INVALID_FREQUENCY');
    // neplatná suma pri frekvencii pod paidCount
    expect(codeOf(() => updateItem(s, id, input({ name: 'A', amountCents: 0, frequency: 2 }), ctx))).toBe('INVALID_AMOUNT');
    expect(codeOf(() => updateItem(s, id, input({ name: ' ', frequency: 2 }), ctx))).toBe('INVALID_NAME');
    expect(codeOf(() => updateItem(s, id, input({ name: 'A', frequency: 2, weekday: badWeekday(0) }), ctx))).toBe(
      'INVALID_WEEKDAY',
    );
    // platný vstup s frekvenciou pod paidCount -> pravidlo stavu
    expect(codeOf(() => updateItem(s, id, input({ name: 'A', frequency: 2 }), ctx))).toBe('FREQUENCY_BELOW_PAID');
  });

  it('payItem: neznáma položka a neplatný dátum -> ITEM_NOT_FOUND', () => {
    const ctx = makeCtx(LATER);
    expect(codeOf(() => payItem(decemberEmpty(ctx), 'nie', ctx, '2026-02-30'))).toBe('ITEM_NOT_FOUND');
  });

  it('payItem: zmazaná položka a neplatný dátum -> ITEM_NOT_FOUND', () => {
    const ctx = makeCtx(LATER);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    const id = idOf(s, 'A');
    s = deleteItem(s, id, ctx);
    expect(codeOf(() => payItem(s, id, ctx, 'zle'))).toBe('ITEM_NOT_FOUND');
  });

  it('payItem: neplatný dátum má prednosť pred ALREADY_PAID', () => {
    const ctx = makeCtx(LATER);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 1 }), ctx);
    s = pay(s, 'A', ctx);
    expect(codeOf(() => payItem(s, idOf(s, 'A'), ctx, '2026-02-30'))).toBe('INVALID_DATE');
    expect(codeOf(() => payItem(s, idOf(s, 'A'), ctx, '2026-12-20'))).toBe('ALREADY_PAID');
  });

  it('setPaymentDate: neznáme zaplatenie a neplatný dátum -> PAYMENT_NOT_FOUND', () => {
    const ctx = makeCtx(LATER);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    s = pay(s, 'A', ctx);
    expect(codeOf(() => setPaymentDate(s, 'nie', '2026-02-30', ctx))).toBe('PAYMENT_NOT_FOUND');
    const pid = must(s.payments[0]).id;
    s = undoLastPayment(s, idOf(s, 'A'), ctx);
    expect(codeOf(() => setPaymentDate(s, pid, 'zle', ctx))).toBe('PAYMENT_NOT_FOUND');
  });

  it('undoLastPayment: neznáma položka -> ITEM_NOT_FOUND (nie NOTHING_TO_UNDO)', () => {
    const ctx = makeCtx(LATER);
    expect(codeOf(() => undoLastPayment(decemberEmpty(ctx), 'nie', ctx))).toBe('ITEM_NOT_FOUND');
  });

  it('dismissLeftover: neznámy mesiac -> MONTH_NOT_FOUND', () => {
    const ctx = makeCtx(LATER);
    expect(codeOf(() => dismissLeftover(decemberEmpty(ctx), '2025-01', ctx))).toBe('MONTH_NOT_FOUND');
  });
});

describe('4.5 ITEM_NOT_FOUND pri setTemplate, payItem a undoLastPayment', () => {
  it('neznáma položka', () => {
    const ctx = makeCtx(LATER);
    const s = decemberEmpty(ctx);
    expect(codeOf(() => setTemplate(s, 'nie', true, ctx))).toBe('ITEM_NOT_FOUND');
    expect(codeOf(() => payItem(s, 'nie', ctx))).toBe('ITEM_NOT_FOUND');
    expect(codeOf(() => undoLastPayment(s, 'nie', ctx))).toBe('ITEM_NOT_FOUND');
  });

  it('zmazaná položka', () => {
    const ctx = makeCtx(LATER);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 2 }), ctx);
    s = pay(s, 'A', ctx);
    const id = idOf(s, 'A');
    s = deleteItem(s, id, ctx);
    expect(codeOf(() => setTemplate(s, id, true, ctx))).toBe('ITEM_NOT_FOUND');
    expect(codeOf(() => payItem(s, id, ctx))).toBe('ITEM_NOT_FOUND');
    // má nezmazané zaplatenie, ale položka je zmazaná
    expect(codeOf(() => undoLastPayment(s, id, ctx))).toBe('ITEM_NOT_FOUND');
  });

  it('setTemplate na zmazanej položke s rovnakou hodnotou stále hlási ITEM_NOT_FOUND', () => {
    const ctx = makeCtx(LATER);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', isTemplate: false }), ctx);
    const id = idOf(s, 'A');
    s = deleteItem(s, id, ctx);
    expect(codeOf(() => setTemplate(s, id, false, ctx))).toBe('ITEM_NOT_FOUND');
  });
});

// ---------------------------------------------------------------- 4.5 updatedAt

describe('4.5 každá zmena záznamu nastaví updatedAt na ctx.now', () => {
  function baseState(): { s: AppState; id: string } {
    const ctx = makeCtx(EARLY);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 3 }), ctx);
    s = pay(s, 'A', ctx, 2);
    return { s, id: idOf(s, 'A') };
  }

  it('deleteItem nastaví updatedAt aj deletedAt na ctx.now', () => {
    const { s, id } = baseState();
    const next = deleteItem(s, id, makeCtx(LATER));
    const item = must(next.items.find((i) => i.id === id));
    expect(item.deletedAt).toBe(LATER_ISO);
    expect(item.updatedAt).toBe(LATER_ISO);
  });

  it('restoreItem nastaví updatedAt na ctx.now a deletedAt na null', () => {
    const { s, id } = baseState();
    const deleted = deleteItem(s, id, makeCtx(EARLY));
    const next = restoreItem(deleted, id, makeCtx(LATER));
    const item = must(next.items.find((i) => i.id === id));
    expect(item.deletedAt).toBeNull();
    expect(item.updatedAt).toBe(LATER_ISO);
  });

  it('setTemplate nastaví updatedAt na ctx.now', () => {
    const { s, id } = baseState();
    const next = setTemplate(s, id, true, makeCtx(LATER));
    expect(must(findItem(next, id)).updatedAt).toBe(LATER_ISO);
  });

  it('updateItem nastaví updatedAt na ctx.now', () => {
    const { s, id } = baseState();
    const next = updateItem(s, id, input({ name: 'A', amountCents: 2500, frequency: 3 }), makeCtx(LATER));
    expect(must(findItem(next, id)).updatedAt).toBe(LATER_ISO);
  });

  it('undoLastPayment nastaví na vrátenom zaplatení updatedAt aj deletedAt na ctx.now', () => {
    const { s, id } = baseState();
    const lastId = must(s.payments.at(-1)).id;
    const next = undoLastPayment(s, id, makeCtx(LATER));
    const undone = must(next.payments.find((p) => p.id === lastId));
    expect(undone.deletedAt).toBe(LATER_ISO);
    expect(undone.updatedAt).toBe(LATER_ISO);
    const other = must(next.payments[0]);
    expect(other.updatedAt).toBe(EARLY_ISO);
  });

  it('setPaymentDate nastaví updatedAt na ctx.now iba pri zmenenom zaplatení', () => {
    const { s } = baseState();
    const first = must(s.payments[0]);
    const next = setPaymentDate(s, first.id, '2026-12-03', makeCtx(LATER));
    expect(must(next.payments[0]).updatedAt).toBe(LATER_ISO);
    expect(must(next.payments[1]).updatedAt).toBe(EARLY_ISO);
  });

  it('dismissLeftover nastaví updatedAt záznamu mesiaca na ctx.now', () => {
    const ctx = makeCtx(EARLY);
    const s = decemberEmpty(ctx);
    const next = dismissLeftover(s, '2026-12', makeCtx(LATER));
    const rec = must(next.months.find((m) => m.month === '2026-12'));
    expect(rec.leftoverDismissed).toBe(true);
    expect(rec.updatedAt).toBe(LATER_ISO);
    expect(rec.createdAt).toBe(EARLY_ISO);
  });
});

// ---------------------------------------------------------------- 4.5 ten istý objekt

describe('4.5 nulová zmena vráti ten istý objekt stavu', () => {
  it('updateItem s rovnakými hodnotami', () => {
    const ctx = makeCtx(EARLY);
    const s = addItem(
      decemberEmpty(ctx),
      '2026-12',
      input({ name: 'Miška', amountCents: 4000, frequency: 4, weekday: 7, isTemplate: true }),
      ctx,
    );
    const id = idOf(s, 'Miška');
    const same = input({ name: 'Miška', amountCents: 4000, frequency: 4, weekday: 7, isTemplate: true });
    expect(updateItem(s, id, same, makeCtx(LATER))).toBe(s);
  });

  it('updateItem s rovnakými hodnotami po orezaní názvu', () => {
    const ctx = makeCtx(EARLY);
    const s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'Miška' }), ctx);
    expect(updateItem(s, idOf(s, 'Miška'), input({ name: '  Miška  ' }), makeCtx(LATER))).toBe(s);
  });

  it('updateItem s inou hodnotou vráti nový objekt', () => {
    const ctx = makeCtx(EARLY);
    const s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'Miška' }), ctx);
    expect(updateItem(s, idOf(s, 'Miška'), input({ name: 'Miška', amountCents: 1001 }), makeCtx(LATER))).not.toBe(s);
  });

  it('updateItem s rovnakými hodnotami neukáže nový updatedAt', () => {
    const ctx = makeCtx(EARLY);
    const s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'Miška' }), ctx);
    const next = updateItem(s, idOf(s, 'Miška'), input({ name: 'Miška' }), makeCtx(LATER));
    expect(must(next.items[0]).updatedAt).toBe(EARLY_ISO);
  });

  it('setTemplate s rovnakou hodnotou', () => {
    const ctx = makeCtx(EARLY);
    const s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', isTemplate: true }), ctx);
    expect(setTemplate(s, idOf(s, 'A'), true, makeCtx(LATER))).toBe(s);
    const t = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'B', isTemplate: false }), ctx);
    expect(setTemplate(t, idOf(t, 'B'), false, makeCtx(LATER))).toBe(t);
  });

  it('restoreItem na nezmazanej položke', () => {
    const ctx = makeCtx(EARLY);
    const s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    expect(restoreItem(s, idOf(s, 'A'), makeCtx(LATER))).toBe(s);
  });

  it('setPaymentDate s rovnakým dátumom', () => {
    const ctx = makeCtx(EARLY);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    s = payItem(s, idOf(s, 'A'), ctx, '2026-12-05');
    expect(setPaymentDate(s, must(s.payments[0]).id, '2026-12-05', makeCtx(LATER))).toBe(s);
  });

  it('dismissLeftover na už skrytom mesiaci', () => {
    const ctx = makeCtx(EARLY);
    const s = dismissLeftover(decemberEmpty(ctx), '2026-12', ctx);
    expect(dismissLeftover(s, '2026-12', makeCtx(LATER))).toBe(s);
  });

  it('ensureMonth na existujúci mesiac', () => {
    const s = p3State(makeCtx(EARLY));
    expect(ensureMonth(s, '2026-12', makeCtx(LATER))).toBe(s);
  });
});

// ---------------------------------------------------------------- 5.1 validateState

function loose(): { items: Array<Record<string, unknown>>; payments: Array<Record<string, unknown>> } {
  const ctx = makeCtx();
  const s = ensureMonth(p3State(ctx), '2027-01', ctx);
  return JSON.parse(JSON.stringify(s));
}

describe('5.1 názov musí byť orezaný', () => {
  it.each([' Hypotéka', 'Hypotéka ', '  Hypotéka  ', '\tHypotéka', 'Hypotéka\n', ' '])(
    'názov %j sa odmietne',
    (name) => {
      const l = loose();
      must(l.items[0])['name'] = name;
      expect(() => validateState(l)).toThrow(ValidationError);
    },
  );

  it('orezaný názov s medzerou vo vnútri je platný', () => {
    const l = loose();
    must(l.items[1])['name'] = 'Miška  Teoložka';
    expect(() => validateState(l)).not.toThrow();
  });

  it('neorezaný názov v kópii v inom mesiaci sa tiež odmietne', () => {
    const l = loose();
    const last = must(l.items.at(-1));
    last['name'] = `${String(last['name'])} `;
    expect(() => validateState(l)).toThrow(ValidationError);
  });
});

describe('5.1 suma zaplatenia má rozsah 1 až MAX_AMOUNT_CENTS', () => {
  it.each([1, 2, 4000, MAX_AMOUNT_CENTS])('amountCents %j je platná', (v) => {
    const l = loose();
    must(l.payments[0])['amountCents'] = v;
    expect(() => validateState(l)).not.toThrow();
  });

  it.each([0, -1, MAX_AMOUNT_CENTS + 1, 1_000_000_000, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '4000', null])(
    'amountCents %j je neplatná',
    (v) => {
      const l = loose();
      must(l.payments[0])['amountCents'] = v;
      expect(() => validateState(l)).toThrow(ValidationError);
    },
  );

  it('platí aj pre druhé zaplatenie', () => {
    const l = loose();
    must(l.payments[1])['amountCents'] = 0;
    expect(() => validateState(l)).toThrow(ValidationError);
  });
});
