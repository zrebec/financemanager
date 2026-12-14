import { describe, expect, it } from 'vitest';
import type { AppState } from '../../src/core/index';
import {
  addItem,
  canToggleTemplate,
  deleteItem,
  dismissLeftover,
  emptyState,
  ensureMonth,
  hasMonth,
  itemsOfMonth,
  latestMonth,
  leftovers,
  monthNav,
  monthSummary,
  previewItems,
  previewSummary,
  updateItem,
} from '../../src/core/index';
import { codeOf, decemberEmpty, deepFreeze, idOf, input, itemByName, makeCtx, p3State, pay } from './helpers';

const NOW = new Date(2027, 0, 3, 10, 0);

function withMonths(...months: string[]): AppState {
  const ctx = makeCtx(NOW);
  let s = emptyState();
  for (const m of months) s = ensureMonth(s, m, ctx);
  return s;
}

describe('hasMonth a latestMonth', () => {
  it('prázdny stav', () => {
    expect(hasMonth(emptyState(), '2026-12')).toBe(false);
    expect(latestMonth(emptyState())).toBeNull();
  });
  it('s mesiacmi', () => {
    const s = withMonths('2026-12', '2026-10');
    expect(hasMonth(s, '2026-12')).toBe(true);
    expect(hasMonth(s, '2026-11')).toBe(false);
    expect(latestMonth(s)).toBe('2026-12');
  });
});

describe('ensureMonth', () => {
  it('existujúci mesiac vráti ten istý objekt stavu', () => {
    const s = p3State();
    expect(ensureMonth(s, '2026-12', makeCtx(NOW))).toBe(s);
  });
  it('bez zdroja vznikne prázdny mesiac s MonthRecord', () => {
    const ctx = makeCtx(NOW);
    const s = ensureMonth(emptyState(), '2026-12', ctx);
    expect(s.items).toEqual([]);
    expect(s.months).toEqual([
      { month: '2026-12', createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), leftoverDismissed: false },
    ]);
  });
  it('neplatný mesiac -> INVALID_MONTH', () => {
    expect(codeOf(() => ensureMonth(emptyState(), '2026-13', makeCtx(NOW)))).toBe('INVALID_MONTH');
  });

  describe('P3 - nový mesiac', () => {
    it('vytvorí dve položky: Hypotéka 1x a Miška 5x, bez zaplatení', () => {
      const base = p3State();
      const ctx = makeCtx(NOW);
      const s = ensureMonth(base, '2027-01', ctx);
      const jan = itemsOfMonth(s, '2027-01');
      expect(jan.map((i) => i.name)).toEqual(['Hypotéka', 'Miška Teoložka']);
      expect(jan.map((i) => i.frequency)).toEqual([1, 5]);
      expect(jan.map((i) => i.amountCents)).toEqual([60000, 4000]);
      expect(jan.map((i) => i.weekday)).toEqual([null, 7]);
      expect(s.payments).toEqual(base.payments);
      for (const item of jan) expect(s.payments.some((p) => p.itemId === item.id)).toBe(false);
      expect(hasMonth(s, '2027-01')).toBe(true);
    });
    it('január: ostáva 80000', () => {
      const s = ensureMonth(p3State(), '2027-01', makeCtx(NOW));
      const sum = monthSummary(s, '2027-01');
      expect(sum.remainingCents).toBe(80000);
      expect(sum.paidCents).toBe(0);
      expect(sum.totalCents).toBe(80000);
    });
    it('náhľad januára pred jeho založením dáva to isté číslo', () => {
      const base = p3State();
      expect(previewSummary(base, '2027-01').remainingCents).toBe(80000);
      expect(previewSummary(base, '2027-01')).toEqual({ totalCents: 80000, paidCents: 0, remainingCents: 80000 });
    });
    it('kópie: nové id, rovnaký seriesId, isTemplate true, časy z ctx.now, deletedAt null', () => {
      const ctx = makeCtx(NOW);
      const base = p3State(ctx);
      const s = ensureMonth(base, '2027-01', ctx);
      const jan = itemsOfMonth(s, '2027-01');
      const hyp = itemByName(base, 'Hypotéka');
      const copy = jan[0]!;
      expect(copy.id).not.toBe(hyp.id);
      expect(base.items.some((i) => i.id === copy.id)).toBe(false);
      expect(copy.seriesId).toBe(hyp.seriesId);
      expect(copy.isTemplate).toBe(true);
      expect(copy.month).toBe('2027-01');
      expect(copy.createdAt).toBe(NOW.toISOString());
      expect(copy.updatedAt).toBe(NOW.toISOString());
      expect(copy.deletedAt).toBeNull();
      expect(ctx.ids).toContain(copy.id);
    });
    it('P4: leftovers po P3', () => {
      const s = ensureMonth(p3State(), '2027-01', makeCtx(NOW));
      expect(leftovers(s, '2027-01')).toEqual([{ month: '2026-12', remainingCents: 72000 }]);
    });
  });

  it('položky bez šablóny sa nekopírujú', () => {
    const s = ensureMonth(p3State(), '2027-01', makeCtx(NOW));
    expect(itemsOfMonth(s, '2027-01').some((i) => i.name === 'ChatGPT')).toBe(false);
  });
  it('zmazané položky sa nekopírujú', () => {
    const ctx = makeCtx(NOW);
    let s = p3State(ctx);
    s = deleteItem(s, idOf(s, 'Hypotéka'), ctx);
    s = ensureMonth(s, '2027-01', ctx);
    expect(itemsOfMonth(s, '2027-01').map((i) => i.name)).toEqual(['Miška Teoložka']);
  });
  it('položka bez dňa si frekvenciu ponechá', () => {
    const ctx = makeCtx(NOW);
    let s = decemberEmpty(ctx);
    s = addItem(s, '2026-12', input({ name: 'Tri', frequency: 3, isTemplate: true }), ctx);
    s = ensureMonth(s, '2027-01', ctx);
    expect(itemByNameIn(s, 'Tri', '2027-01').frequency).toBe(3);
  });
  it('frekvencia položky s dňom sa vypočíta znova (aj ručne prepísaná)', () => {
    const ctx = makeCtx(NOW);
    let s = decemberEmpty(ctx);
    s = addItem(s, '2026-12', input({ name: 'Ne', frequency: 4, weekday: 7, isTemplate: true }), ctx);
    s = updateItem(s, idOf(s, 'Ne'), input({ name: 'Ne', frequency: 2, weekday: 7, isTemplate: true }), ctx);
    s = ensureMonth(s, '2027-01', ctx);
    expect(itemByNameIn(s, 'Ne', '2027-01').frequency).toBe(5);
    s = ensureMonth(s, '2027-02', ctx);
    expect(itemByNameIn(s, 'Ne', '2027-02').frequency).toBe(4);
  });
  it('zdroj je najnovší mesiac pred cieľom (nie najnovší vôbec)', () => {
    const ctx = makeCtx(NOW);
    let s = ensureMonth(emptyState(), '2026-10', ctx);
    s = addItem(s, '2026-10', input({ name: 'Ríjen', isTemplate: true }), ctx);
    s = ensureMonth(s, '2026-12', ctx);
    s = addItem(s, '2026-12', input({ name: 'Dec', isTemplate: true }), ctx);
    s = ensureMonth(s, '2026-11', ctx);
    expect(itemsOfMonth(s, '2026-11').map((i) => i.name)).toEqual(['Ríjen']);
  });
  it('poradie kópií je poradie zdrojových položiek', () => {
    const ctx = makeCtx(NOW);
    let s = decemberEmpty(ctx);
    for (const n of ['C', 'A', 'B']) s = addItem(s, '2026-12', input({ name: n, isTemplate: true }), ctx);
    s = ensureMonth(s, '2027-01', ctx);
    expect(itemsOfMonth(s, '2027-01').map((i) => i.name)).toEqual(['C', 'A', 'B']);
  });
  it('mesiac sa zakladá iba raz: neskoršie zmeny starého mesiaca ho nemenia', () => {
    const ctx = makeCtx(NOW);
    let s = ensureMonth(p3State(ctx), '2027-01', ctx);
    const jan = s;
    s = deleteItem(s, idOf(s, 'ChatGPT'), ctx);
    s = addItem(s, '2026-12', input({ name: 'Nová', isTemplate: true }), ctx);
    expect(ensureMonth(s, '2027-01', ctx)).toBe(s);
    expect(itemsOfMonth(s, '2027-01')).toEqual(itemsOfMonth(jan, '2027-01'));
  });
  it('nemení vstup (zmrazený)', () => {
    const s = deepFreeze(p3State());
    expect(() => ensureMonth(s, '2027-01', makeCtx(NOW))).not.toThrow();
  });
  it('MonthRecord nového mesiaca má leftoverDismissed false', () => {
    const s = ensureMonth(p3State(), '2027-01', makeCtx(NOW));
    expect(s.months.find((m) => m.month === '2027-01')?.leftoverDismissed).toBe(false);
  });
});

function itemByNameIn(s: AppState, name: string, month: string) {
  const found = itemsOfMonth(s, month).find((i) => i.name === name);
  if (found === undefined) throw new Error('chýba');
  return found;
}

describe('previewItems a previewSummary', () => {
  it('bez zdroja -> []', () => {
    expect(previewItems(emptyState(), '2027-01')).toEqual([]);
    expect(previewSummary(emptyState(), '2027-01')).toEqual({ totalCents: 0, paidCents: 0, remainingCents: 0 });
  });
  it('vráti šablóny najnovšieho mesiaca s prepočítanou frekvenciou, bez zápisu', () => {
    const base = p3State();
    const json = JSON.stringify(base);
    const prev = previewItems(base, '2027-01');
    expect(prev).toEqual([
      { seriesId: itemByName(base, 'Hypotéka').seriesId, name: 'Hypotéka', amountCents: 60000, frequency: 1, weekday: null },
      { seriesId: itemByName(base, 'Miška Teoložka').seriesId, name: 'Miška Teoložka', amountCents: 4000, frequency: 5, weekday: 7 },
    ]);
    expect(JSON.stringify(base)).toBe(json);
  });
  it('zhoduje sa s tým, čo skopíruje ensureMonth', () => {
    const base = p3State();
    const prev = previewItems(base, '2027-02');
    const real = itemsOfMonth(ensureMonth(base, '2027-02', makeCtx(NOW)), '2027-02');
    expect(prev.map((p) => [p.seriesId, p.name, p.amountCents, p.frequency, p.weekday]))
      .toEqual(real.map((r) => [r.seriesId, r.name, r.amountCents, r.frequency, r.weekday]));
  });
  it('previewSummary = súčet amount x frequency, paid 0', () => {
    const sum = previewSummary(p3State(), '2027-02');
    expect(sum).toEqual({ totalCents: 60000 + 16000, paidCents: 0, remainingCents: 76000 });
  });
  it('neplatný mesiac -> INVALID_MONTH', () => {
    expect(codeOf(() => previewItems(emptyState(), '2027-13'))).toBe('INVALID_MONTH');
    expect(codeOf(() => previewSummary(emptyState(), 'x'))).toBe('INVALID_MONTH');
  });
});

describe('monthNav', () => {
  it('bez záznamov: preview, null, null', () => {
    expect(monthNav(emptyState(), '2026-12')).toEqual({ kind: 'preview', prev: null, next: null });
  });
  it('existujúci mesiac: prev a next sú susedné existujúce', () => {
    const s = withMonths('2026-10', '2026-12');
    expect(monthNav(s, '2026-10')).toEqual({ kind: 'real', prev: null, next: '2026-12' });
  });
  it('najnovší: next = addMonths(viewed, 1)', () => {
    const s = withMonths('2026-10', '2026-12');
    expect(monthNav(s, '2026-12')).toEqual({ kind: 'real', prev: '2026-10', next: '2027-01' });
  });
  it('jediný mesiac', () => {
    expect(monthNav(withMonths('2026-12'), '2026-12')).toEqual({ kind: 'real', prev: null, next: '2027-01' });
  });
  it('mesiac medzi existujúcimi bez záznamu -> MONTH_NOT_FOUND', () => {
    expect(codeOf(() => monthNav(withMonths('2026-10', '2026-12'), '2026-11'))).toBe('MONTH_NOT_FOUND');
  });
  it('mesiac pred všetkými záznamami -> MONTH_NOT_FOUND', () => {
    expect(codeOf(() => monthNav(withMonths('2026-12'), '2026-11'))).toBe('MONTH_NOT_FOUND');
  });
  it('náhľad hneď po najnovšom: prev = najnovší, next = ďalší', () => {
    expect(monthNav(withMonths('2026-12'), '2027-01')).toEqual({ kind: 'preview', prev: '2026-12', next: '2027-02' });
  });
  it('náhľad ďalej: prev = addMonths(viewed, -1)', () => {
    expect(monthNav(withMonths('2026-12'), '2027-03')).toEqual({ kind: 'preview', prev: '2027-02', next: '2027-04' });
  });
  it('horná hranica: next iba ak viewed < addMonths(najnovší, 12)', () => {
    const s = withMonths('2026-12');
    expect(monthNav(s, '2027-11').next).toBe('2027-12');
    expect(monthNav(s, '2027-12').next).toBeNull();
    expect(monthNav(s, '2027-12').prev).toBe('2027-11');
    expect(monthNav(s, '2028-01')).toEqual({ kind: 'preview', prev: '2027-12', next: null });
  });
  it('neplatný mesiac -> INVALID_MONTH', () => {
    expect(codeOf(() => monthNav(withMonths('2026-12'), '2026-13'))).toBe('INVALID_MONTH');
  });
});

describe('leftovers a dismissLeftover', () => {
  function threeMonths(): AppState {
    const ctx = makeCtx(NOW);
    let s = ensureMonth(emptyState(), '2026-10', ctx);
    s = addItem(s, '2026-10', input({ name: 'O', amountCents: 1000, isTemplate: true }), ctx);
    s = ensureMonth(s, '2026-11', ctx);
    s = ensureMonth(s, '2026-12', ctx);
    s = ensureMonth(s, '2027-01', ctx);
    return s;
  }
  it('zoradené od najnovšieho, iba mesiace pred aktuálnym', () => {
    const s = threeMonths();
    expect(leftovers(s, '2027-01')).toEqual([
      { month: '2026-12', remainingCents: 1000 },
      { month: '2026-11', remainingCents: 1000 },
      { month: '2026-10', remainingCents: 1000 },
    ]);
    expect(leftovers(s, '2026-12').map((l) => l.month)).toEqual(['2026-11', '2026-10']);
    expect(leftovers(s, '2026-10')).toEqual([]);
  });
  it('doplatený mesiac zmizne sám', () => {
    const ctx = makeCtx(NOW);
    let s = threeMonths();
    const id = must2(s.items.find((i) => i.month === '2026-11')).id;
    s = payItemById(s, id, ctx);
    expect(leftovers(s, '2027-01').map((l) => l.month)).toEqual(['2026-12', '2026-10']);
  });
  it('mesiac bez položiek (remaining 0) sa nezobrazí', () => {
    const s = withMonths('2026-11', '2026-12');
    expect(leftovers(s, '2026-12')).toEqual([]);
  });
  it('zmazané položky sa nerátajú', () => {
    const ctx = makeCtx(NOW);
    let s = threeMonths();
    const id = must2(s.items.find((i) => i.month === '2026-10')).id;
    s = deleteItem(s, id, ctx);
    expect(leftovers(s, '2027-01').map((l) => l.month)).toEqual(['2026-12', '2026-11']);
  });
  it('skrytý mesiac sa nezobrazí', () => {
    const ctx = makeCtx(NOW);
    const s = dismissLeftover(threeMonths(), '2026-11', ctx);
    expect(leftovers(s, '2027-01').map((l) => l.month)).toEqual(['2026-12', '2026-10']);
  });
  it('dismissLeftover nastaví iba leftoverDismissed daného mesiaca', () => {
    const base = threeMonths();
    const s = dismissLeftover(base, '2026-11', makeCtx(NOW));
    expect(s.months.find((m) => m.month === '2026-11')?.leftoverDismissed).toBe(true);
    expect(s.months.filter((m) => m.leftoverDismissed)).toHaveLength(1);
    expect(base.months.some((m) => m.leftoverDismissed)).toBe(false);
  });
  it('neznámy mesiac -> MONTH_NOT_FOUND', () => {
    expect(codeOf(() => dismissLeftover(threeMonths(), '2025-01', makeCtx(NOW)))).toBe('MONTH_NOT_FOUND');
  });
  it('neplatný aktuálny mesiac -> INVALID_MONTH', () => {
    expect(codeOf(() => leftovers(emptyState(), '2027-13'))).toBe('INVALID_MONTH');
  });
});

import { payItem } from '../../src/core/index';
import type { Ctx } from '../../src/core/index';
function payItemById(s: AppState, id: string, ctx: Ctx): AppState {
  return payItem(s, id, ctx);
}
function must2<T>(v: T | undefined): T {
  if (v === undefined) throw new Error('chýba');
  return v;
}

describe('canToggleTemplate', () => {
  it('true iba pre nezmazanú položku najnovšieho mesiaca', () => {
    const ctx = makeCtx(NOW);
    let s = p3State(ctx);
    const dec = idOf(s, 'Hypotéka');
    expect(canToggleTemplate(s, dec)).toBe(true);
    s = ensureMonth(s, '2027-01', ctx);
    expect(canToggleTemplate(s, dec)).toBe(false);
    const jan = must2(itemsOfMonth(s, '2027-01')[0]);
    expect(canToggleTemplate(s, jan.id)).toBe(true);
    s = deleteItem(s, jan.id, ctx);
    expect(canToggleTemplate(s, jan.id)).toBe(false);
  });
  it('neznáma položka -> false', () => {
    expect(canToggleTemplate(p3State(), 'nie')).toBe(false);
  });
});

describe('P1 - december 2026 (celý príklad)', () => {
  it('kroky 1 až 6', () => {
    const ctx = makeCtx(new Date(2026, 11, 3, 9, 0));
    let s = decemberEmpty(ctx);
    s = addItem(s, '2026-12', input({ name: 'Hypotéka', amountCents: 60000, frequency: 1 }), ctx);
    expect(monthSummary(s, '2026-12').remainingCents).toBe(60000);
    expect(monthSummary(s, '2026-12', { itemId: null, amountCents: 4000, frequency: 1 }).remainingCents).toBe(64000);
    expect(monthSummary(s, '2026-12', { itemId: null, amountCents: 4000, frequency: 4 }).remainingCents).toBe(76000);

    s = addItem(s, '2026-12', input({ name: 'Miška Teoložka', amountCents: 4000, frequency: 4 }), ctx);
    s = pay(s, 'Miška Teoložka', ctx);
    expect(monthSummary(s, '2026-12')).toEqual({ remainingCents: 72000, paidCents: 4000, totalCents: 76000 });

    s = addItem(s, '2026-12', input({ name: 'ChatGPT', amountCents: 2200, frequency: 1 }), ctx);
    s = pay(s, 'ChatGPT', ctx);
    expect(monthSummary(s, '2026-12')).toEqual({ remainingCents: 72000, paidCents: 6200, totalCents: 78200 });

    s = pay(s, 'Miška Teoložka', ctx, 3);
    const id = idOf(s, 'Miška Teoložka');
    expect(codeOf(() => payItem(s, id, ctx))).toBe('ALREADY_PAID');
    expect(itemSummaryOf(s, 'Miška Teoložka').fullyPaid).toBe(true);
  });
});

import { itemSummary } from '../../src/core/index';
function itemSummaryOf(s: AppState, name: string) {
  return itemSummary(s, itemByName(s, name));
}
