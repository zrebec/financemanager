import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT_CENTS, formatAmountInput, formatEur, parseAmount } from '../../src/core/index';
import { NBSP } from './helpers';

describe('MAX_AMOUNT_CENTS', () => {
  it('je 999_999_999', () => expect(MAX_AMOUNT_CENTS).toBe(999_999_999));
});

describe('parseAmount', () => {
  const rows: Array<[string, number]> = [
    ['40', 4000],
    ['40,5', 4050],
    ['40.50', 4050],
    ['21,99', 2199],
    ['40,', 4000],
    ['1 234,56', 123456],
    ['0', 0],
    ['0,07', 7],
  ];
  for (const [text, cents] of rows) {
    it(`"${text}" -> ${cents}`, () => expect(parseAmount(text)).toBe(cents));
  }

  for (const text of ['', 'abc', '-5', '12,345', ',5', '1e3', '12345678']) {
    it(`"${text}" -> null`, () => expect(parseAmount(text)).toBeNull());
  }

  it('odstráni U+00A0 a U+202F', () => {
    expect(parseAmount(`1${NBSP}234,56`)).toBe(123456);
    expect(parseAmount('1 234,56')).toBe(123456);
  });
  it('odstráni všetky biele znaky (tab, okraje)', () => {
    expect(parseAmount(' 40 ')).toBe(4000);
    expect(parseAmount('4\t0')).toBe(4000);
  });
  it('hranice: 7 číslic áno, 8 nie', () => {
    expect(parseAmount('9999999')).toBe(999999900);
    expect(parseAmount('9999999,99')).toBe(999999999);
    expect(parseAmount('10000000')).toBeNull();
  });
  it('bez chýb pri desatinných číslach', () => {
    expect(parseAmount('0,29')).toBe(29);
    expect(parseAmount('1,15')).toBe(115);
    expect(parseAmount('19,99')).toBe(1999);
    expect(parseAmount('0,00')).toBe(0);
    expect(parseAmount('0.1')).toBe(10);
  });
  it('viac oddeľovačov je neplatné', () => {
    expect(parseAmount('40,5,5')).toBeNull();
    expect(parseAmount('40,.')).toBeNull();
  });
});

describe('formatEur', () => {
  const rows: Array<[number, string]> = [
    [60000, `600${NBSP}€`],
    [2199, `21,99${NBSP}€`],
    [123456, `1${NBSP}234,56${NBSP}€`],
    [0, `0${NBSP}€`],
    [5, `0,05${NBSP}€`],
    [100000000, `1${NBSP}000${NBSP}000${NBSP}€`],
    [4050, `40,50${NBSP}€`],
  ];
  for (const [cents, text] of rows) {
    it(`${cents} -> ${text.replaceAll(NBSP, '·')}`, () => expect(formatEur(cents)).toBe(text));
  }
  it('medzery sú U+00A0, nie obyčajné', () => {
    const s = formatEur(123456);
    expect(s).not.toContain(' ');
    expect(s.split(NBSP)).toHaveLength(3);
    expect(s.endsWith(`${NBSP}€`)).toBe(true);
  });
  it('záporné číslo má vpredu -', () => {
    expect(formatEur(-60000)).toBe(`-600${NBSP}€`);
    expect(formatEur(-2199)).toBe(`-21,99${NBSP}€`);
  });
});

describe('formatAmountInput', () => {
  const rows: Array<[number, string]> = [
    [4000, '40'],
    [2199, '21,99'],
    [4050, '40,50'],
    [123456, '1234,56'],
  ];
  for (const [cents, text] of rows) {
    it(`${cents} -> "${text}"`, () => expect(formatAmountInput(cents)).toBe(text));
    it(`"${text}" sa dá späť načítať`, () => expect(parseAmount(formatAmountInput(cents))).toBe(cents));
  }
});
