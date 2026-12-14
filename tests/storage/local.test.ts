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
  theme: 'dark',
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
      theme: null,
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

describe('13.4 theme v nastaveniach zariadenia', () => {
  const KEY = 'fm.local.v1';
  const { theme: _omit, ...withoutTheme } = sample;
  void _omit;

  it('predvolená téma je null', () => {
    expect(defaultLocalSettings().theme).toBeNull();
  });

  it('staré nastavenia bez poľa theme sa načítajú so všetkými hodnotami a theme: null', () => {
    window.localStorage.setItem(KEY, JSON.stringify(withoutTheme));
    expect(loadLocal(window.localStorage)).toEqual({ ...withoutTheme, theme: null });
  });

  it('staré nastavenia bez theme a bez draftu sa tiež zachovajú', () => {
    const old = { ...withoutTheme, draft: null, changesSinceExport: 3, installHintDismissed: true };
    window.localStorage.setItem(KEY, JSON.stringify(old));
    expect(loadLocal(window.localStorage)).toEqual({ ...old, theme: null });
  });

  it.each([['blue'], [5], [{}], [[]], [true], ['Dark'], ['']])(
    'neplatná téma %j dá theme: null a ostatné polia ostanú',
    (bad) => {
      window.localStorage.setItem(KEY, JSON.stringify({ ...sample, theme: bad }));
      expect(loadLocal(window.localStorage)).toEqual({ ...sample, theme: null });
    },
  );

  it('theme: null sa načíta ako null', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ ...sample, theme: null }));
    expect(loadLocal(window.localStorage)).toEqual({ ...sample, theme: null });
  });

  it.each(['light', 'dark'] as const)('platná téma %s sa načíta', (theme) => {
    window.localStorage.setItem(KEY, JSON.stringify({ ...sample, theme }));
    expect(loadLocal(window.localStorage).theme).toBe(theme);
  });

  it.each(['light', 'dark'] as const)('round-trip témy %s', (theme) => {
    saveLocal(window.localStorage, { ...sample, theme });
    expect(loadLocal(window.localStorage)).toEqual({ ...sample, theme });
  });

  it('neplatné iné pole stále vráti predvolené nastavenia (aj s platnou témou)', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ ...sample, theme: 'dark', changesSinceExport: -1 }));
    expect(loadLocal(window.localStorage)).toEqual(defaultLocalSettings());
    window.localStorage.setItem(KEY, JSON.stringify({ ...sample, theme: 'dark', installHintDismissed: 'áno' }));
    expect(loadLocal(window.localStorage)).toEqual(defaultLocalSettings());
  });

  it('loadLocal vždy vráti objekt s poľom theme', () => {
    for (const text of [null, '{zle', JSON.stringify(withoutTheme), JSON.stringify(sample)]) {
      window.localStorage.clear();
      if (text !== null) window.localStorage.setItem(KEY, text);
      expect(loadLocal(window.localStorage)).toHaveProperty('theme');
    }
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
