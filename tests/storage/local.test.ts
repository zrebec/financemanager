// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultLocalSettings, loadLocal, saveLocal } from '../../src/storage/index';
import type { LocalSettings } from '../../src/storage/index';

const sample: LocalSettings = {
  lastExportAt: '2026-12-01T10:00:00.000Z',
  firstChangeAt: '2026-11-20T08:00:00.000Z',
  changesSinceExport: 7,
  backupSnoozedUntil: '2026-12-21',
  installHintDismissed: true,
  draft: {
    mode: 'edit',
    month: '2026-12',
    itemId: 'id-2',
    name: 'Miška',
    amountText: '40,5',
    frequencyText: '4',
    weekday: 7,
    isTemplate: true,
  },
};

beforeEach(() => {
  window.localStorage.clear();
});

describe('defaultLocalSettings', () => {
  it('predvolené hodnoty', () => {
    expect(defaultLocalSettings()).toEqual({
      lastExportAt: null,
      firstChangeAt: null,
      changesSinceExport: 0,
      backupSnoozedUntil: null,
      installHintDismissed: false,
      draft: null,
    });
  });

  it('vracia vždy nový objekt', () => {
    expect(defaultLocalSettings()).not.toBe(defaultLocalSettings());
  });
});

describe('loadLocal', () => {
  it('chýbajúce nastavenia dajú predvolené', () => {
    expect(loadLocal(window.localStorage)).toEqual(defaultLocalSettings());
  });

  it.each(['{zle', 'abc', '', '[]', 'null', '"x"', '5'])('poškodené nastavenia %j dajú predvolené', (text) => {
    window.localStorage.setItem('fm.local.v1', text);
    expect(loadLocal(window.localStorage)).toEqual(defaultLocalSettings());
  });

  it('načíta uložené hodnoty z kľúča fm.local.v1', () => {
    window.localStorage.setItem('fm.local.v1', JSON.stringify(sample));
    expect(loadLocal(window.localStorage)).toEqual(sample);
  });
});

describe('saveLocal', () => {
  it('uloží pod kľúč fm.local.v1 a vráti true', () => {
    expect(saveLocal(window.localStorage, sample)).toBe(true);
    expect(JSON.parse(window.localStorage.getItem('fm.local.v1') ?? 'null')).toEqual(sample);
  });

  it('round-trip', () => {
    saveLocal(window.localStorage, sample);
    expect(loadLocal(window.localStorage)).toEqual(sample);
    saveLocal(window.localStorage, defaultLocalSettings());
    expect(loadLocal(window.localStorage)).toEqual(defaultLocalSettings());
  });

  it('chyba zápisu: false a bez výnimky', () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    } as unknown as Storage;
    expect(saveLocal(full, sample)).toBe(false);
  });
});
