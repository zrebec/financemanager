import { describe, expect, it } from 'vitest';
import { emptyState } from '../../src/core/index';
import { backupFileName, exportJson, ImportError, importJson } from '../../src/storage/index';
import type { ImportErrorCode } from '../../src/storage/index';
import { stateWithRev } from './helpers';

const NOW = new Date(2026, 11, 14, 10, 0);

function codeOf(text: string): ImportErrorCode | null {
  try {
    importJson(text);
  } catch (e) {
    if (e instanceof ImportError) return e.code;
    throw e;
  }
  return null;
}

function backup(overrides: Record<string, unknown>): string {
  const base = { app: 'financemanager', schemaVersion: 1, exportedAt: NOW.toISOString(), state: stateWithRev(3) };
  return JSON.stringify({ ...base, ...overrides });
}

describe('exportJson', () => {
  it('obsahuje app, schemaVersion 1, exportedAt a state', () => {
    const s = stateWithRev(4);
    const parsed: unknown = JSON.parse(exportJson(s, NOW));
    expect(parsed).toEqual({ app: 'financemanager', schemaVersion: 1, exportedAt: NOW.toISOString(), state: s });
  });

  it('JSON je odsadený 2 medzerami', () => {
    const s = emptyState();
    expect(exportJson(s, NOW)).toBe(
      JSON.stringify({ app: 'financemanager', schemaVersion: 1, exportedAt: NOW.toISOString(), state: s }, null, 2),
    );
    expect(exportJson(s, NOW)).toContain('\n  "app": "financemanager"');
  });
});

describe('importJson', () => {
  it('round-trip: importJson(exportJson(s)) je hĺbkovo rovné s', () => {
    for (const s of [emptyState(), stateWithRev(0), stateWithRev(17)]) {
      expect(importJson(exportJson(s, NOW))).toEqual(s);
    }
  });

  it.each(['', 'abc', '{', '{"app": ', 'undefined'])('NOT_JSON: %j', (text) => {
    expect(codeOf(text)).toBe('NOT_JSON');
  });

  it.each(['[]', 'null', '"text"', '5', 'true'])('NOT_BACKUP: nie je objekt (%s)', (text) => {
    expect(codeOf(text)).toBe('NOT_BACKUP');
  });

  it('NOT_BACKUP: chýba app', () => {
    expect(codeOf('{"schemaVersion":1,"state":{}}')).toBe('NOT_BACKUP');
  });

  it('NOT_BACKUP: iná hodnota app', () => {
    expect(codeOf(backup({ app: 'other' }))).toBe('NOT_BACKUP');
  });

  it('NOT_BACKUP má prednosť pred UNSUPPORTED_VERSION', () => {
    expect(codeOf(backup({ app: 'other', schemaVersion: 2 }))).toBe('NOT_BACKUP');
  });

  it.each([2, 0, '1', null])('UNSUPPORTED_VERSION: schemaVersion %j', (v) => {
    expect(codeOf(backup({ schemaVersion: v }))).toBe('UNSUPPORTED_VERSION');
  });

  it('UNSUPPORTED_VERSION: chýba schemaVersion', () => {
    expect(codeOf('{"app":"financemanager","state":{}}')).toBe('UNSUPPORTED_VERSION');
  });

  it('UNSUPPORTED_VERSION má prednosť pred INVALID_DATA', () => {
    expect(codeOf(backup({ schemaVersion: 2, state: 'x' }))).toBe('UNSUPPORTED_VERSION');
  });

  it.each([{}, null, 'x', [], { ...emptyState(), schemaVersion: 2 }, { ...emptyState(), rev: -1 }])('INVALID_DATA: state %j', (st) => {
    expect(codeOf(backup({ state: st }))).toBe('INVALID_DATA');
  });

  it('INVALID_DATA: chýba state', () => {
    expect(codeOf('{"app":"financemanager","schemaVersion":1}')).toBe('INVALID_DATA');
  });

  it('INVALID_DATA: zaplatenie ukazuje na neexistujúcu položku', () => {
    const s = stateWithRev(1);
    const bad = { ...s, payments: s.payments.map((p, i) => (i === 0 ? { ...p, itemId: 'neexistuje' } : p)) };
    expect(codeOf(backup({ state: bad }))).toBe('INVALID_DATA');
  });

  it('ImportError je Error s poľom code', () => {
    try {
      importJson('abc');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect(e).toBeInstanceOf(ImportError);
      expect((e as ImportError).code).toBe('NOT_JSON');
    }
  });
});

describe('backupFileName', () => {
  it('používa lokálny dátum', () => {
    expect(backupFileName(new Date(2026, 11, 14, 10, 0))).toBe('vydavky-2026-12-14.json');
  });

  it('lokálny dátum aj tesne po polnoci a tesne pred ňou', () => {
    expect(backupFileName(new Date(2026, 0, 1, 0, 5))).toBe('vydavky-2026-01-01.json');
    expect(backupFileName(new Date(2026, 11, 31, 23, 59))).toBe('vydavky-2026-12-31.json');
  });
});
