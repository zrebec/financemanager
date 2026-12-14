import { describe, expect, it } from 'vitest';
import { deleteItem, emptyState, ensureMonth, validateState, ValidationError } from '../../src/core/index';
import type { AppState } from '../../src/core/index';
import { makeCtx, must, p3State } from './helpers';

interface Loose {
  items: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  months: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

/** Platný stav: december (Hypotéka, Miška, zmazané ChatGPT so zaplatením) a január (dve kópie). */
function validState(): AppState {
  const ctx = makeCtx();
  let s = p3State(ctx);
  s = ensureMonth(s, '2027-01', ctx);
  const chat = must(s.items.find((i) => i.name === 'ChatGPT'));
  return deleteItem(s, chat.id, ctx);
}

function loose(): Loose {
  return JSON.parse(JSON.stringify(validState()));
}

function expectInvalid(value: unknown): void {
  expect(() => validateState(value)).toThrow(ValidationError);
}

function item(l: Loose, index = 0): Record<string, unknown> {
  return must(l.items[index]);
}
function payment(l: Loose, index = 0): Record<string, unknown> {
  return must(l.payments[index]);
}
function monthRec(l: Loose, index = 0): Record<string, unknown> {
  return must(l.months[index]);
}

describe('validateState: platné vstupy', () => {
  it('prázdny stav je platný', () => {
    expect(validateState(emptyState())).toEqual(emptyState());
  });

  it('platný stav prejde a vráti sa rovnaký obsah', () => {
    const s = validState();
    expect(validateState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('ValidationError je Error s poľom path', () => {
    try {
      validateState(null);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect(e).toBeInstanceOf(Error);
      expect(typeof (e as ValidationError).path).toBe('string');
    }
  });

  it('počet zaplatení nad frekvenciou sa nekontroluje', () => {
    const l = loose();
    item(l, 0)['frequency'] = 1;
    const base = payment(l, 0);
    l.payments.push({ ...base, id: 'extra-1' }, { ...base, id: 'extra-2' });
    expect(() => validateState(l)).not.toThrow();
  });

  it('zaplatenie smie ukazovať na zmazanú položku', () => {
    const l = loose();
    expect(l.items.some((i) => i['deletedAt'] !== null)).toBe(true);
    expect(() => validateState(l)).not.toThrow();
  });

  it('hranice: amountCents 1 a 999999999, frequency 1 a 31, name 60 znakov', () => {
    for (const patch of [{ amountCents: 1 }, { amountCents: 999_999_999 }, { frequency: 1 }, { frequency: 31 }, { name: 'a'.repeat(60) }, { name: 'a' }]) {
      const l = loose();
      Object.assign(item(l), patch);
      expect(() => validateState(l)).not.toThrow();
    }
  });

  it('rev 0 a veľké rev sú platné', () => {
    for (const rev of [0, 5, 1_000_000]) {
      const l = loose();
      l['rev'] = rev;
      expect(() => validateState(l)).not.toThrow();
    }
  });

  it('weekday null a 1 až 7 sú platné', () => {
    for (const w of [null, 1, 2, 3, 4, 5, 6, 7]) {
      const l = loose();
      item(l)['weekday'] = w;
      expect(() => validateState(l)).not.toThrow();
    }
  });
});

describe('validateState: koreň', () => {
  it.each([null, undefined, 5, 'text', true, []])('nie je objekt: %j', (v) => {
    expectInvalid(v);
  });

  it.each([0, 2, '1', null, 1.5])('schemaVersion %j je neplatná', (v) => {
    const l = loose();
    l['schemaVersion'] = v;
    expectInvalid(l);
  });

  it('chýbajúca schemaVersion', () => {
    const l = loose();
    delete l['schemaVersion'];
    expectInvalid(l);
  });

  it.each([-1, 1.5, '1', null, NaN, Infinity])('rev %j je neplatné', (v) => {
    const l = loose();
    l['rev'] = v;
    expectInvalid(l);
  });

  it('chýbajúce rev', () => {
    const l = loose();
    delete l['rev'];
    expectInvalid(l);
  });

  it.each(['items', 'payments', 'months'])('%s nie je pole', (key) => {
    for (const v of [{}, null, 'x', 5]) {
      const l = loose();
      l[key] = v;
      expectInvalid(l);
    }
  });

  it.each(['items', 'payments', 'months'])('chýbajúce pole %s', (key) => {
    const l = loose();
    delete l[key];
    expectInvalid(l);
  });

  it('neznáme pole navyše v koreni', () => {
    const l = loose();
    l['extra'] = 1;
    expectInvalid(l);
  });

  it('prvok poľa nie je objekt', () => {
    for (const key of ['items', 'payments', 'months'] as const) {
      const l = loose();
      l[key].push(null as unknown as Record<string, unknown>);
      expectInvalid(l);
    }
  });
});

describe('validateState: položka', () => {
  const textFields = ['id', 'seriesId', 'createdAt', 'updatedAt'];
  it.each(textFields)('%s nie je reťazec', (field) => {
    for (const v of [5, null, true, {}]) {
      const l = loose();
      item(l)[field] = v;
      expectInvalid(l);
    }
  });

  it.each(['id', 'seriesId', 'month', 'name', 'amountCents', 'frequency', 'weekday', 'isTemplate', 'createdAt', 'updatedAt', 'deletedAt'])(
    'chýbajúce pole položky %s',
    (field) => {
      const l = loose();
      delete item(l)[field];
      expectInvalid(l);
    },
  );

  it('neznáme pole navyše v položke', () => {
    const l = loose();
    item(l)['extra'] = 1;
    expectInvalid(l);
  });

  it.each(['2026-13', '2026-00', 'x', '2026-1', '', 5, null])('month %j je neplatný', (v) => {
    const l = loose();
    item(l)['month'] = v;
    expectInvalid(l);
  });

  it.each([5, null, undefined])('name %j nie je reťazec', (v) => {
    const l = loose();
    item(l)['name'] = v;
    expectInvalid(l);
  });

  it('name prázdny', () => {
    const l = loose();
    item(l)['name'] = '';
    expectInvalid(l);
  });

  it('name dlhší ako 60 znakov', () => {
    const l = loose();
    item(l)['name'] = 'a'.repeat(61);
    expectInvalid(l);
  });

  it.each([0, -1, 1_000_000_000, 1.5, '1000', null, NaN])('amountCents %j je neplatná', (v) => {
    const l = loose();
    item(l)['amountCents'] = v;
    expectInvalid(l);
  });

  it.each([0, 32, -1, 1.5, '1', null, NaN])('frequency %j je neplatná', (v) => {
    const l = loose();
    item(l)['frequency'] = v;
    expectInvalid(l);
  });

  it.each([0, 8, -1, 1.5, '1', undefined, false])('weekday %j je neplatný', (v) => {
    const l = loose();
    item(l)['weekday'] = v;
    expectInvalid(l);
  });

  it.each([0, 1, 'true', null])('isTemplate %j nie je boolean', (v) => {
    const l = loose();
    item(l)['isTemplate'] = v;
    expectInvalid(l);
  });

  it.each([5, true, {}, undefined])('deletedAt %j nie je reťazec ani null', (v) => {
    const l = loose();
    item(l)['deletedAt'] = v;
    expectInvalid(l);
  });

  it('deletedAt reťazec je platný', () => {
    const l = loose();
    item(l)['deletedAt'] = '2026-12-14T09:00:00.000Z';
    expect(() => validateState(l)).not.toThrow();
  });
});

describe('validateState: zaplatenie', () => {
  it.each(['id', 'itemId', 'createdAt', 'updatedAt'])('%s nie je reťazec', (field) => {
    for (const v of [5, null, true]) {
      const l = loose();
      payment(l)[field] = v;
      expectInvalid(l);
    }
  });

  it.each(['id', 'itemId', 'paidOn', 'amountCents', 'createdAt', 'updatedAt', 'deletedAt'])('chýbajúce pole zaplatenia %s', (field) => {
    const l = loose();
    delete payment(l)[field];
    expectInvalid(l);
  });

  it('neznáme pole navyše v zaplatení', () => {
    const l = loose();
    payment(l)['extra'] = 1;
    expectInvalid(l);
  });

  it.each(['2026-02-30', '2026-13-01', '2026-12-32', 'x', '2026-12', '', 5, null])('paidOn %j je neplatný', (v) => {
    const l = loose();
    payment(l)['paidOn'] = v;
    expectInvalid(l);
  });

  it('paidOn 29. február v nepriestupnom roku je neplatný, v priestupnom platný', () => {
    const bad = loose();
    payment(bad)['paidOn'] = '2027-02-29';
    expectInvalid(bad);
    const ok = loose();
    payment(ok)['paidOn'] = '2028-02-29';
    expect(() => validateState(ok)).not.toThrow();
  });

  it.each([1.5, '4000', null, NaN])('amountCents %j nie je celé číslo', (v) => {
    const l = loose();
    payment(l)['amountCents'] = v;
    expectInvalid(l);
  });

  it.each([5, true, {}, undefined])('deletedAt %j nie je reťazec ani null', (v) => {
    const l = loose();
    payment(l)['deletedAt'] = v;
    expectInvalid(l);
  });
});

describe('validateState: záznam mesiaca', () => {
  it.each(['month', 'createdAt', 'updatedAt', 'leftoverDismissed'])('chýbajúce pole mesiaca %s', (field) => {
    const l = loose();
    delete monthRec(l)[field];
    expectInvalid(l);
  });

  it('neznáme pole navyše v mesiaci', () => {
    const l = loose();
    monthRec(l)['extra'] = 1;
    expectInvalid(l);
  });

  it.each(['2026-13', 'x', '2026-1', 5, null])('month %j je neplatný', (v) => {
    const l = loose();
    monthRec(l)['month'] = v;
    expectInvalid(l);
  });

  it.each([5, null, true])('createdAt a updatedAt %j nie sú reťazce', (v) => {
    for (const field of ['createdAt', 'updatedAt']) {
      const l = loose();
      monthRec(l)[field] = v;
      expectInvalid(l);
    }
  });

  it.each([0, 'false', null])('leftoverDismissed %j nie je boolean', (v) => {
    const l = loose();
    monthRec(l)['leftoverDismissed'] = v;
    expectInvalid(l);
  });
});

describe('validateState: jedinečnosť a odkazy', () => {
  it('opakované id položiek', () => {
    const l = loose();
    item(l, 1)['id'] = item(l, 0)['id'];
    expectInvalid(l);
  });

  it('opakované id zaplatení', () => {
    const l = loose();
    payment(l, 1)['id'] = payment(l, 0)['id'];
    expectInvalid(l);
  });

  it('opakovaný mesiac v months', () => {
    const l = loose();
    monthRec(l, 1)['month'] = monthRec(l, 0)['month'];
    expectInvalid(l);
  });

  it('zaplatenie ukazuje na neexistujúcu položku', () => {
    const l = loose();
    payment(l)['itemId'] = 'neexistuje';
    expectInvalid(l);
  });

  it('položka má mesiac bez záznamu v months', () => {
    const l = loose();
    l.months = l.months.filter((m) => m['month'] !== '2027-01');
    expectInvalid(l);
  });

  it('položka s platným, ale neexistujúcim mesiacom', () => {
    const l = loose();
    item(l)['month'] = '2030-05';
    expectInvalid(l);
  });
});
