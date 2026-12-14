// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { addToQuarantine, loadQuarantine } from '../../src/storage/index';

const e = (backend: string, text: string, savedAt = '2026-12-14T10:00:00.000Z') => ({ savedAt, backend, text });

afterEach(() => window.localStorage.clear());

describe('9.4 addToQuarantine', () => {
  it('rovnaký backend aj text sa nepridá druhý raz', () => {
    addToQuarantine(window.localStorage, [e('ls', 'ZLE')]);
    addToQuarantine(window.localStorage, [e('ls', 'ZLE', '2026-12-15T10:00:00.000Z')]);
    expect(loadQuarantine(window.localStorage)).toEqual([e('ls', 'ZLE')]);
  });

  it('iný text sa pridá', () => {
    addToQuarantine(window.localStorage, [e('ls', 'ZLE')]);
    addToQuarantine(window.localStorage, [e('ls', 'INE')]);
    expect(loadQuarantine(window.localStorage).map((x) => x.text)).toEqual(['ZLE', 'INE']);
  });

  it('iný backend s rovnakým textom sa pridá', () => {
    addToQuarantine(window.localStorage, [e('ls', 'ZLE')]);
    addToQuarantine(window.localStorage, [e('idb', 'ZLE')]);
    expect(loadQuarantine(window.localStorage).map((x) => x.backend)).toEqual(['ls', 'idb']);
  });

  it('limit 3 najnovších platí aj naďalej', () => {
    addToQuarantine(window.localStorage, [e('a', '1'), e('b', '2'), e('c', '3')]);
    addToQuarantine(window.localStorage, [e('d', '4'), e('a', '1')]);
    expect(loadQuarantine(window.localStorage).map((x) => x.text)).toEqual(['2', '3', '4']);
  });
});
