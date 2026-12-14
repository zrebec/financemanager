import { describe, expect, it } from 'vitest';
import type { AppState, ItemInput } from '../../src/core/index';
import {
  addItem,
  deleteItem,
  dismissLeftover,
  ensureMonth,
  findItem,
  itemSummary,
  payItem,
  restoreItem,
  setPaymentDate,
  setTemplate,
  undoLastPayment,
  updateItem,
  DomainError,
  MAX_AMOUNT_CENTS,
} from '../../src/core/index';
import { badWeekday, codeOf, decemberEmpty, deepFreeze, idOf, input, itemByName, makeCtx, must, p3State, pay } from './helpers';

const NOW = new Date(2026, 11, 14, 10, 0);
const ISO = NOW.toISOString();

describe('DomainError', () => {
  it('nesie kód a je Error', () => {
    const e = new DomainError('ALREADY_PAID');
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe('ALREADY_PAID');
  });
  it('správa je voliteľná', () => {
    expect(new DomainError('INVALID_NAME', 'text').message).toBe('text');
  });
});

describe('kontrola vstupu (addItem aj updateItem)', () => {
  function runners(): Array<[string, (i: ItemInput) => unknown]> {
    const ctx = makeCtx(NOW);
    const base = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'Zdroj' }), ctx);
    const id = idOf(base, 'Zdroj');
    return [
      ['addItem', (i) => addItem(base, '2026-12', i, ctx)],
      ['updateItem', (i) => updateItem(base, id, i, ctx)],
    ];
  }
  for (const [label, run] of runners()) {
    describe(label, () => {
      it('názov: prázdny, samé medzery -> INVALID_NAME', () => {
        expect(codeOf(() => run(input({ name: '' })))).toBe('INVALID_NAME');
        expect(codeOf(() => run(input({ name: '   ' })))).toBe('INVALID_NAME');
      });
      it('názov: 60 znakov prejde, 61 nie', () => {
        expect(codeOf(() => run(input({ name: 'x'.repeat(60) })))).toBeNull();
        expect(codeOf(() => run(input({ name: 'x'.repeat(61) })))).toBe('INVALID_NAME');
      });
      it('názov sa meria po orezaní', () => {
        expect(codeOf(() => run(input({ name: `  ${'x'.repeat(60)}  ` })))).toBeNull();
      });
      it('suma: hranice', () => {
        expect(codeOf(() => run(input({ amountCents: 0 })))).toBe('INVALID_AMOUNT');
        expect(codeOf(() => run(input({ amountCents: -5 })))).toBe('INVALID_AMOUNT');
        expect(codeOf(() => run(input({ amountCents: 1 })))).toBeNull();
        expect(codeOf(() => run(input({ amountCents: MAX_AMOUNT_CENTS })))).toBeNull();
        expect(codeOf(() => run(input({ amountCents: 1_000_000_000 })))).toBe('INVALID_AMOUNT');
        expect(codeOf(() => run(input({ amountCents: 1.5 })))).toBe('INVALID_AMOUNT');
        expect(codeOf(() => run(input({ amountCents: Number.NaN })))).toBe('INVALID_AMOUNT');
      });
      it('frekvencia: hranice', () => {
        expect(codeOf(() => run(input({ frequency: 0 })))).toBe('INVALID_FREQUENCY');
        expect(codeOf(() => run(input({ frequency: 1 })))).toBeNull();
        expect(codeOf(() => run(input({ frequency: 31 })))).toBeNull();
        expect(codeOf(() => run(input({ frequency: 32 })))).toBe('INVALID_FREQUENCY');
        expect(codeOf(() => run(input({ frequency: 2.5 })))).toBe('INVALID_FREQUENCY');
        expect(codeOf(() => run(input({ frequency: Number.NaN })))).toBe('INVALID_FREQUENCY');
      });
      it('deň v týždni: null a 1 až 7 prejdú, inak INVALID_WEEKDAY', () => {
        expect(codeOf(() => run(input({ weekday: null })))).toBeNull();
        expect(codeOf(() => run(input({ weekday: 1 })))).toBeNull();
        expect(codeOf(() => run(input({ weekday: 7 })))).toBeNull();
        expect(codeOf(() => run(input({ weekday: badWeekday(0) })))).toBe('INVALID_WEEKDAY');
        expect(codeOf(() => run(input({ weekday: badWeekday(8) })))).toBe('INVALID_WEEKDAY');
        expect(codeOf(() => run(input({ weekday: badWeekday(1.5) })))).toBe('INVALID_WEEKDAY');
      });
      it('poradie kontrol: názov, suma, frekvencia, deň', () => {
        const all = input({ name: '', amountCents: 0, frequency: 0, weekday: badWeekday(9) });
        expect(codeOf(() => run(all))).toBe('INVALID_NAME');
        expect(codeOf(() => run({ ...all, name: 'a' }))).toBe('INVALID_AMOUNT');
        expect(codeOf(() => run({ ...all, name: 'a', amountCents: 1 }))).toBe('INVALID_FREQUENCY');
        expect(codeOf(() => run({ ...all, name: 'a', amountCents: 1, frequency: 1 }))).toBe('INVALID_WEEKDAY');
      });
    });
  }
});

describe('addItem', () => {
  it('nová položka: id a seriesId z dvoch volaní newId, na konci items, časy z ctx.now', () => {
    const ctx = makeCtx(NOW);
    let s = decemberEmpty(ctx);
    s = addItem(s, '2026-12', input({ name: 'Prvá' }), ctx);
    const before = ctx.ids.length;
    s = addItem(s, '2026-12', input({ name: '  Druhá  ', amountCents: 4000, frequency: 4, weekday: 7, isTemplate: true }), ctx);
    expect(ctx.ids.length - before).toBe(2);
    const item = must(s.items.at(-1));
    expect(item.id).toBe(ctx.ids[before]);
    expect(item.seriesId).toBe(ctx.ids[before + 1]);
    expect(item).toEqual({
      id: ctx.ids[before], seriesId: ctx.ids[before + 1], month: '2026-12', name: 'Druhá',
      amountCents: 4000, frequency: 4, weekday: 7, isTemplate: true,
      createdAt: ISO, updatedAt: ISO, deletedAt: null,
    });
    expect(s.items.map((i) => i.name)).toEqual(['Prvá', 'Druhá']);
  });
  it('mesiac bez MonthRecord -> MONTH_NOT_FOUND', () => {
    const ctx = makeCtx(NOW);
    expect(codeOf(() => addItem(decemberEmpty(ctx), '2027-01', input(), ctx))).toBe('MONTH_NOT_FOUND');
  });
  it('rev sa nemení', () => {
    const ctx = makeCtx(NOW);
    const s = decemberEmpty(ctx);
    expect(addItem(s, '2026-12', input(), ctx).rev).toBe(s.rev);
  });
});

describe('updateItem', () => {
  it('mení name, amountCents, frequency, weekday, isTemplate, updatedAt; zaplatenia ostanú', () => {
    const ctx = makeCtx(new Date(2026, 11, 1, 8, 0));
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', amountCents: 4000, frequency: 4 }), ctx);
    s = pay(s, 'A', ctx);
    const id = idOf(s, 'A');
    const before = itemByName(s, 'A');
    const ctx2 = makeCtx(NOW);
    const next = updateItem(s, id, { name: ' B ', amountCents: 4500, frequency: 5, weekday: 3, isTemplate: true }, ctx2);
    expect(findItem(next, id)).toEqual({
      ...before, name: 'B', amountCents: 4500, frequency: 5, weekday: 3, isTemplate: true, updatedAt: ISO,
    });
    expect(next.payments).toEqual(s.payments);
    expect(must(next.payments[0]).amountCents).toBe(4000);
  });
  it('neznáma alebo zmazaná -> ITEM_NOT_FOUND', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    expect(codeOf(() => updateItem(s, 'nie', input(), ctx))).toBe('ITEM_NOT_FOUND');
    s = deleteItem(s, idOf(s, 'A'), ctx);
    expect(codeOf(() => updateItem(s, idOf(s, 'A'), input(), ctx))).toBe('ITEM_NOT_FOUND');
  });
  it('frekvencia menšia ako paidCount -> FREQUENCY_BELOW_PAID, rovná prejde', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 4 }), ctx);
    s = pay(s, 'A', ctx, 3);
    const id = idOf(s, 'A');
    expect(codeOf(() => updateItem(s, id, input({ name: 'A', frequency: 2 }), ctx))).toBe('FREQUENCY_BELOW_PAID');
    expect(codeOf(() => updateItem(s, id, input({ name: 'A', frequency: 3 }), ctx))).toBeNull();
  });
  it('zmazané zaplatenia sa do paidCount nepočítajú', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 4 }), ctx);
    s = pay(s, 'A', ctx, 3);
    s = undoLastPayment(s, idOf(s, 'A'), ctx);
    expect(codeOf(() => updateItem(s, idOf(s, 'A'), input({ name: 'A', frequency: 2 }), ctx))).toBeNull();
    expect(codeOf(() => updateItem(s, idOf(s, 'A'), input({ name: 'A', frequency: 1 }), ctx))).toBe('FREQUENCY_BELOW_PAID');
    s = undoLastPayment(s, idOf(s, 'A'), ctx);
    expect(codeOf(() => updateItem(s, idOf(s, 'A'), input({ name: 'A', frequency: 1 }), ctx))).toBeNull();
  });
  it('P5: zmena sumy uprostred mesiaca nemení zaplatené', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'Miška Teoložka', amountCents: 4000, frequency: 4 }), ctx);
    s = pay(s, 'Miška Teoložka', ctx);
    s = updateItem(s, idOf(s, 'Miška Teoložka'), input({ name: 'Miška Teoložka', amountCents: 4500, frequency: 4 }), ctx);
    const sum = itemSummary(s, itemByName(s, 'Miška Teoložka'));
    expect(sum.paidCents).toBe(4000);
    expect(sum.remainingCents).toBe(13500);
    expect(sum.totalCents).toBe(17500);
  });
});

describe('deleteItem a restoreItem', () => {
  it('deleteItem: nastaví deletedAt, zaplatenia ostanú v stave', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 2 }), ctx);
    s = pay(s, 'A', ctx);
    const id = idOf(s, 'A');
    const next = deleteItem(s, id, ctx);
    expect(next.items.find((i) => i.id === id)?.deletedAt).toBe(ISO);
    expect(next.payments).toEqual(s.payments);
    expect(findItem(next, id)).toBeNull();
    expect(next.items).toHaveLength(s.items.length);
  });
  it('deleteItem: neznáma alebo už zmazaná -> ITEM_NOT_FOUND', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    expect(codeOf(() => deleteItem(s, 'nie', ctx))).toBe('ITEM_NOT_FOUND');
    s = deleteItem(s, idOf(s, 'A'), ctx);
    expect(codeOf(() => deleteItem(s, idOf(s, 'A'), ctx))).toBe('ITEM_NOT_FOUND');
  });
  it('restoreItem: zruší deletedAt', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    const id = idOf(s, 'A');
    s = deleteItem(s, id, ctx);
    s = restoreItem(s, id, ctx);
    expect(must(findItem(s, id)).deletedAt).toBeNull();
  });
  it('restoreItem: neznáma -> ITEM_NOT_FOUND; nezmazaná bez zmeny', () => {
    const ctx = makeCtx(NOW);
    const s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    expect(codeOf(() => restoreItem(s, 'nie', ctx))).toBe('ITEM_NOT_FOUND');
    expect(restoreItem(s, idOf(s, 'A'), ctx)).toEqual(s);
  });
  it('zmazanie a obnovenie zachová zaplatenia', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 2 }), ctx);
    s = pay(s, 'A', ctx);
    const id = idOf(s, 'A');
    s = restoreItem(deleteItem(s, id, ctx), id, ctx);
    expect(itemSummary(s, must(findItem(s, id))).paidCount).toBe(1);
  });
});

describe('setTemplate', () => {
  it('zmení isTemplate a updatedAt', () => {
    const ctx = makeCtx(new Date(2026, 11, 1, 8, 0));
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', isTemplate: false }), ctx);
    const id = idOf(s, 'A');
    s = setTemplate(s, id, true, makeCtx(NOW));
    expect(must(findItem(s, id))).toMatchObject({ isTemplate: true, updatedAt: ISO });
    s = setTemplate(s, id, false, makeCtx(NOW));
    expect(must(findItem(s, id)).isTemplate).toBe(false);
  });
});

describe('payItem', () => {
  it('predvolený dátum je isoDateOf(ctx.now); suma je aktuálna suma položky', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', amountCents: 4000, frequency: 4 }), ctx);
    const id = idOf(s, 'A');
    const before = ctx.ids.length;
    s = payItem(s, id, ctx);
    const p = must(s.payments.at(-1));
    expect(p).toEqual({
      id: ctx.ids[before], itemId: id, paidOn: '2026-12-14', amountCents: 4000,
      createdAt: ISO, updatedAt: ISO, deletedAt: null,
    });
  });
  it('zadaný dátum a pridanie na koniec payments', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 3 }), ctx);
    s = payItem(s, idOf(s, 'A'), ctx, '2026-12-20');
    s = payItem(s, idOf(s, 'A'), ctx, '2026-12-03');
    expect(s.payments.map((p) => p.paidOn)).toEqual(['2026-12-20', '2026-12-03']);
  });
  it('neplatný dátum -> INVALID_DATE', () => {
    const ctx = makeCtx(NOW);
    const s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    expect(codeOf(() => payItem(s, idOf(s, 'A'), ctx, '2026-02-30'))).toBe('INVALID_DATE');
    expect(codeOf(() => payItem(s, idOf(s, 'A'), ctx, 'zle'))).toBe('INVALID_DATE');
  });
  it('fullyPaid -> ALREADY_PAID; po vrátení sa dá znova', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 1 }), ctx);
    const id = idOf(s, 'A');
    s = payItem(s, id, ctx);
    expect(codeOf(() => payItem(s, id, ctx))).toBe('ALREADY_PAID');
    s = undoLastPayment(s, id, ctx);
    expect(codeOf(() => payItem(s, id, ctx))).toBeNull();
  });
  it('neznáma položka -> ITEM_NOT_FOUND', () => {
    const ctx = makeCtx(NOW);
    expect(codeOf(() => payItem(decemberEmpty(ctx), 'nie', ctx))).toBe('ITEM_NOT_FOUND');
  });
  it('zaplatenie nezmení sumu už uložených zaplatení po zmene sumy', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', amountCents: 4000, frequency: 4 }), ctx);
    s = pay(s, 'A', ctx);
    s = updateItem(s, idOf(s, 'A'), input({ name: 'A', amountCents: 4500, frequency: 4 }), ctx);
    s = pay(s, 'A', ctx);
    expect(s.payments.map((p) => p.amountCents)).toEqual([4000, 4500]);
  });
});

describe('undoLastPayment', () => {
  it('zruší posledné nezmazané zaplatenie (podľa poradia poľa), opakovane až po nulu', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A', frequency: 3 }), ctx);
    const id = idOf(s, 'A');
    s = payItem(s, id, ctx, '2026-12-25');
    s = payItem(s, id, ctx, '2026-12-01');
    const [p1, p2] = s.payments.map((p) => p.id);
    s = undoLastPayment(s, id, makeCtx(NOW));
    expect(must(s.payments.find((p) => p.id === p2)).deletedAt).toBe(ISO);
    expect(must(s.payments.find((p) => p.id === p1)).deletedAt).toBeNull();
    s = undoLastPayment(s, id, ctx);
    expect(s.payments.every((p) => p.deletedAt !== null)).toBe(true);
    expect(s.payments).toHaveLength(2);
    expect(codeOf(() => undoLastPayment(s, id, ctx))).toBe('NOTHING_TO_UNDO');
  });
  it('bez zaplatenia -> NOTHING_TO_UNDO', () => {
    const ctx = makeCtx(NOW);
    const s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    expect(codeOf(() => undoLastPayment(s, idOf(s, 'A'), ctx))).toBe('NOTHING_TO_UNDO');
  });
  it('nedotkne sa zaplatení iných položiek', () => {
    const ctx = makeCtx(NOW);
    let s = decemberEmpty(ctx);
    s = addItem(s, '2026-12', input({ name: 'A' }), ctx);
    s = addItem(s, '2026-12', input({ name: 'B' }), ctx);
    s = pay(s, 'A', ctx);
    s = pay(s, 'B', ctx);
    s = undoLastPayment(s, idOf(s, 'A'), ctx);
    const pb = must(s.payments.find((p) => p.itemId === idOf(s, 'B')));
    expect(pb.deletedAt).toBeNull();
  });
});

describe('setPaymentDate', () => {
  it('zmení paidOn a updatedAt', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    s = pay(s, 'A', makeCtx(new Date(2026, 11, 2, 9, 0)));
    const pid = must(s.payments[0]).id;
    const next = setPaymentDate(s, pid, '2026-12-09', ctx);
    expect(next.payments[0]).toMatchObject({ paidOn: '2026-12-09', updatedAt: ISO });
  });
  it('neznáme alebo zmazané -> PAYMENT_NOT_FOUND', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    s = pay(s, 'A', ctx);
    const pid = must(s.payments[0]).id;
    expect(codeOf(() => setPaymentDate(s, 'nie', '2026-12-09', ctx))).toBe('PAYMENT_NOT_FOUND');
    s = undoLastPayment(s, idOf(s, 'A'), ctx);
    expect(codeOf(() => setPaymentDate(s, pid, '2026-12-09', ctx))).toBe('PAYMENT_NOT_FOUND');
  });
  it('neplatný dátum -> INVALID_DATE', () => {
    const ctx = makeCtx(NOW);
    let s = addItem(decemberEmpty(ctx), '2026-12', input({ name: 'A' }), ctx);
    s = pay(s, 'A', ctx);
    expect(codeOf(() => setPaymentDate(s, must(s.payments[0]).id, '2026-02-30', ctx))).toBe('INVALID_DATE');
  });
});

describe('čistota akcií (vstupný stav je zmrazený a nezmenený)', () => {
  function frozen(): { s: AppState; json: string } {
    const s = p3State(makeCtx(NOW));
    const json = JSON.stringify(s);
    return { s: deepFreeze(s), json };
  }
  const ctx = () => makeCtx(new Date(2027, 0, 5, 9, 0));
  const cases: Array<[string, (s: AppState) => AppState]> = [
    ['addItem', (s) => addItem(s, '2026-12', input({ name: 'N' }), ctx())],
    ['updateItem', (s) => updateItem(s, idOf(s, 'Hypotéka'), input({ name: 'H2', amountCents: 5 }), ctx())],
    ['deleteItem', (s) => deleteItem(s, idOf(s, 'Hypotéka'), ctx())],
    ['restoreItem', (s) => restoreItem(deleteItemLoose(s), idOf(s, 'Hypotéka'), ctx())],
    ['setTemplate', (s) => setTemplate(s, idOf(s, 'Hypotéka'), false, ctx())],
    ['payItem', (s) => payItem(s, idOf(s, 'Hypotéka'), ctx())],
    ['undoLastPayment', (s) => undoLastPayment(s, idOf(s, 'ChatGPT'), ctx())],
    ['setPaymentDate', (s) => setPaymentDate(s, must(s.payments[0]).id, '2026-12-01', ctx())],
    ['ensureMonth', (s) => ensureMonth(s, '2027-01', ctx())],
    ['dismissLeftover', (s) => dismissLeftover(s, '2026-12', ctx())],
  ];
  function deleteItemLoose(s: AppState): AppState {
    return deleteItem(s, idOf(s, 'Hypotéka'), ctx());
  }
  for (const [name, run] of cases) {
    it(`${name} nemení vstup a vracia nový stav`, () => {
      const { s, json } = frozen();
      const out = run(s);
      expect(JSON.stringify(s)).toBe(json);
      expect(out.rev).toBe(s.rev);
      expect(Object.isFrozen(out)).toBe(false);
    });
  }
});
