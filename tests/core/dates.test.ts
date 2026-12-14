import { describe, expect, it } from 'vitest';
import type { Month, Weekday } from '../../src/core/index';
import {
  addMonths,
  countWeekdayInMonth,
  daysInMonth,
  formatDate,
  formatDay,
  isValidIsoDate,
  isValidMonth,
  isoDateOf,
  monthLabel,
  monthOf,
  weekdayCount,
  weekdayEvery,
  weekdayShort,
} from '../../src/core/index';
import { codeOf } from './helpers';

const DAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 7];

describe('isValidMonth', () => {
  it('platné', () => {
    expect(isValidMonth('2026-12')).toBe(true);
    expect(isValidMonth('2026-01')).toBe(true);
  });
  it('neplatné', () => {
    for (const v of ['2026-00', '2026-13', '2026-1', '26-12', '2026-12-01', '', 'abc', '2026/12']) {
      expect(isValidMonth(v), v).toBe(false);
    }
  });
});

describe('isValidIsoDate', () => {
  it('platné', () => {
    expect(isValidIsoDate('2026-12-14')).toBe(true);
    expect(isValidIsoDate('2028-02-29')).toBe(true);
  });
  it('neplatné', () => {
    for (const v of ['2026-02-30', '2026-02-29', '2026-12-3', '2026-13-01', '2026-00-10', '2026-12-00', '2026-04-31', '', 'abc']) {
      expect(isValidIsoDate(v), v).toBe(false);
    }
  });
});

describe('monthOf a isoDateOf (lokálny čas)', () => {
  it('monthOf', () => {
    expect(monthOf(new Date(2026, 11, 31, 23, 59))).toBe('2026-12');
    expect(monthOf(new Date(2027, 0, 1, 0, 0))).toBe('2027-01');
  });
  it('isoDateOf dopĺňa nuly', () => {
    expect(isoDateOf(new Date(2026, 2, 5, 12, 0))).toBe('2026-03-05');
    expect(isoDateOf(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01');
    expect(isoDateOf(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });
});

describe('addMonths', () => {
  it('príklady zo zadania', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-12', 12)).toBe('2027-12');
  });
  it('ďalšie', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-05', 0)).toBe('2026-05');
    expect(addMonths('2026-12', 25)).toBe('2029-01');
    expect(addMonths('2026-01', -13)).toBe('2024-12');
  });
  it('neplatný mesiac -> INVALID_MONTH', () => {
    expect(codeOf(() => addMonths('2026-13', 1))).toBe('INVALID_MONTH');
  });
});

describe('daysInMonth', () => {
  it('počty dní', () => {
    expect(daysInMonth('2026-12')).toBe(31);
    expect(daysInMonth('2026-04')).toBe(30);
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2000-02')).toBe(29);
    expect(daysInMonth('2100-02')).toBe(28);
  });
  it('neplatný mesiac', () => {
    expect(codeOf(() => daysInMonth('2026-00'))).toBe('INVALID_MONTH');
  });
});

describe('P2 - countWeekdayInMonth', () => {
  function counts(month: Month): number[] {
    return DAYS.map((d) => countWeekdayInMonth(month, d));
  }
  it('december 2026: utorok, streda, štvrtok 5x, ostatné 4x', () => {
    expect(counts('2026-12')).toEqual([4, 5, 5, 5, 4, 4, 4]);
    expect(countWeekdayInMonth('2026-12', 7)).toBe(4);
  });
  it('január 2027: piatok, sobota, nedeľa 5x, ostatné 4x', () => {
    expect(counts('2027-01')).toEqual([4, 4, 4, 4, 5, 5, 5]);
    expect(countWeekdayInMonth('2027-01', 7)).toBe(5);
  });
  it('február 2027: každý deň 4x', () => {
    expect(counts('2027-02')).toEqual([4, 4, 4, 4, 4, 4, 4]);
  });
  it('priestupný február 2028 (1. 2. je utorok): utorok 5x', () => {
    expect(counts('2028-02')).toEqual([4, 5, 4, 4, 4, 4, 4]);
  });
  it('neplatný mesiac', () => {
    expect(codeOf(() => countWeekdayInMonth('2026-13', 1))).toBe('INVALID_MONTH');
  });
});

describe('monthLabel', () => {
  const names = ['Január', 'Február', 'Marec', 'Apríl', 'Máj', 'Jún', 'Júl', 'August', 'September', 'Október', 'November', 'December'];
  names.forEach((name, i) => {
    const mm = String(i + 1).padStart(2, '0');
    it(`${mm} -> ${name}`, () => expect(monthLabel(`2026-${mm}`)).toBe(`${name} 2026`));
  });
  it('neplatný mesiac', () => {
    expect(codeOf(() => monthLabel('2026-13'))).toBe('INVALID_MONTH');
  });
});

describe('formatDay a formatDate', () => {
  it('formatDay', () => {
    expect(formatDay('2026-12-03')).toBe('3. 12.');
    expect(formatDay('2026-01-15')).toBe('15. 1.');
  });
  it('formatDate', () => {
    expect(formatDate('2026-12-03')).toBe('3. 12. 2026');
    expect(formatDate('2027-10-21')).toBe('21. 10. 2027');
  });
  it('medzery sú obyčajné', () => {
    expect(formatDate('2026-12-03')).not.toContain(' ');
    expect(formatDay('2026-12-03')).not.toContain(' ');
  });
  it('neplatný dátum -> INVALID_DATE', () => {
    expect(codeOf(() => formatDay('2026-02-30'))).toBe('INVALID_DATE');
    expect(codeOf(() => formatDate('nope'))).toBe('INVALID_DATE');
  });
});

describe('weekdayShort', () => {
  const expected = ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne'];
  DAYS.forEach((d, i) => it(`${d} -> ${expected[i]}`, () => expect(weekdayShort(d)).toBe(expected[i])));
});

describe('weekdayEvery', () => {
  const expected = ['každý pondelok', 'každý utorok', 'každú stredu', 'každý štvrtok', 'každý piatok', 'každú sobotu', 'každú nedeľu'];
  DAYS.forEach((d, i) => it(`${d} -> ${expected[i]}`, () => expect(weekdayEvery(d)).toBe(expected[i])));
});

describe('weekdayCount', () => {
  const table: Array<[Weekday, string, string, string]> = [
    [1, '1 pondelok', '4 pondelky', '5 pondelkov'],
    [2, '1 utorok', '4 utorky', '5 utorkov'],
    [3, '1 streda', '4 stredy', '5 stried'],
    [4, '1 štvrtok', '4 štvrtky', '5 štvrtkov'],
    [5, '1 piatok', '4 piatky', '5 piatkov'],
    [6, '1 sobota', '4 soboty', '5 sobôt'],
    [7, '1 nedeľa', '4 nedele', '5 nedieľ'],
  ];
  for (const [d, one, few, many] of table) {
    it(`deň ${d}`, () => {
      expect(weekdayCount(d, 1)).toBe(one);
      expect(weekdayCount(d, 4)).toBe(few);
      expect(weekdayCount(d, 5)).toBe(many);
    });
  }
  it('hranice 2 až 4 a 5 a viac', () => {
    expect(weekdayCount(1, 2)).toBe('2 pondelky');
    expect(weekdayCount(1, 3)).toBe('3 pondelky');
    expect(weekdayCount(7, 6)).toBe('6 nedieľ');
  });
});
