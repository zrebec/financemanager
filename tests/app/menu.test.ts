// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addItem, deleteItem, emptyState, ensureMonth, formatDate, isoDateOf } from '../../src/core/index';
import type { AppState } from '../../src/core/index';
import { mountApp } from '../../src/app/mount';
import type { AppHandle } from '../../src/app/mount';
import {
  backupFileName,
  createPersistence,
  defaultLocalSettings,
  exportJson,
  importJson,
  loadLocal,
} from '../../src/storage/index';
import type { KeyValueBackend, LoadResult, LocalSettings, Persistence, SaveResult } from '../../src/storage/index';
import { input, makeCtx, must, p3State } from '../core/helpers';
import { stateWithRev } from '../storage/helpers';
import { decemberWith, p1State } from './harness';

// ---------------------------------------------------------------- pomôcky

interface TestBackend extends KeyValueBackend {
  text: string | null;
  writes: number;
  failWrites: boolean;
  onWrite: (() => void) | null;
}

function testBackend(name: string, initial: string | null): TestBackend {
  const b: TestBackend = {
    name,
    text: initial,
    writes: 0,
    failWrites: false,
    onWrite: null,
    read: () => Promise.resolve(b.text),
    write: (t) => {
      b.writes += 1;
      b.onWrite?.();
      if (b.failWrites) return Promise.reject(new Error('write failed'));
      b.text = t;
      return Promise.resolve();
    },
  };
  return b;
}

interface FakePersistence extends Persistence {
  saves: AppState[];
  saveOk: boolean;
  quarantineAtFirstSave: string | null | undefined;
}

function fakePersistence(
  state: AppState,
  corrupt: Array<{ backend: string; text: string }> = [],
  found = true,
): FakePersistence {
  const p: FakePersistence = {
    saves: [],
    saveOk: true,
    quarantineAtFirstSave: undefined,
    load: (): Promise<LoadResult> =>
      Promise.resolve({
        state,
        found,
        statuses: corrupt.length > 0 ? ['corrupt', 'ok'] : ['ok'],
        corruptTexts: corrupt,
        healed: false,
      }),
    save: (s): Promise<SaveResult> => {
      if (p.quarantineAtFirstSave === undefined) {
        p.quarantineAtFirstSave = window.localStorage.getItem('fm.quarantine.v1');
      }
      p.saves.push(s);
      return Promise.resolve(p.saveOk ? { ok: true, failed: [] } : { ok: false, failed: ['x'] });
    },
  };
  return p;
}

type Manager = NonNullable<Parameters<typeof mountApp>[1]['storageManager']>;

function fakeManager(results: boolean[]): { m: Manager; persistCalls: () => number } {
  let calls = 0;
  let granted = false;
  const m: Manager = {
    persisted: () => Promise.resolve(granted),
    persist: () => {
      const r = results[Math.min(calls, results.length - 1)] ?? false;
      calls += 1;
      if (r) granted = true;
      return Promise.resolve(r);
    },
  };
  return { m, persistCalls: () => calls };
}

const DEC14 = new Date(2026, 11, 14, 10, 0);
const JAN = new Date(2027, 0, 5, 9, 0);
const DAY = 86_400_000;

interface BootOptions {
  state?: AppState | null;
  now?: Date;
  backend?: TestBackend;
  persistence?: Persistence;
  local?: Partial<LocalSettings>;
  quarantine?: Array<{ savedAt: string; backend: string; text: string }>;
  manager?: Manager | null;
  appVersion?: string;
  noExportFile?: boolean;
}

interface App {
  root: HTMLElement;
  handle: AppHandle;
  backend: TestBackend;
  files: Array<{ name: string; text: string }>;
  exportResult: { value: boolean };
  q(id: string): HTMLElement;
  qa(id: string): HTMLElement[];
  maybe(id: string): HTMLElement | null;
  shown(id: string): boolean;
  flush(): Promise<void>;
  click(id: string): Promise<void>;
  rowNames(): string[];
  local(): LocalSettings;
}

let current: App | null = null;

async function boot(o: BootOptions = {}): Promise<App> {
  if (o.local) {
    window.localStorage.setItem('fm.local.v1', JSON.stringify({ ...defaultLocalSettings(), ...o.local }));
  }
  if (o.quarantine) window.localStorage.setItem('fm.quarantine.v1', JSON.stringify(o.quarantine));
  const initial = o.state === undefined ? p1State() : o.state;
  const backend = o.backend ?? testBackend('memory', initial === null ? null : JSON.stringify(initial));
  const persistence = o.persistence ?? createPersistence([backend]);
  const root = document.createElement('div');
  document.body.append(root);
  const files: Array<{ name: string; text: string }> = [];
  const exportResult = { value: true };
  let n = 0;
  const handle = await mountApp(root, {
    now: () => o.now ?? DEC14,
    newId: () => `app-${++n}`,
    persistence,
    localStorage: window.localStorage,
    toastMs: 60000,
    storageManager: o.manager === undefined ? null : o.manager,
    appVersion: o.appVersion ?? '1.2.3',
    ...(o.noExportFile
      ? {}
      : {
          exportFile: (f: { name: string; text: string }) => {
            files.push(f);
            return Promise.resolve(exportResult.value);
          },
        }),
  });
  const find = (id: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const app: App = {
    root,
    handle,
    backend,
    files,
    exportResult,
    q: (id) => must(find(id)),
    qa: (id) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)],
    maybe: find,
    shown: (id) => {
      const el = find(id);
      return el !== null && el.closest('[hidden]') === null;
    },
    flush: async () => {
      for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
      await handle.whenIdle();
    },
    click: async (id) => {
      must(find(id)).click();
      await app.flush();
    },
    rowNames: () => [...root.querySelectorAll('[data-testid="item"]')].map(
      (r) => must(r.querySelector('[data-testid="item-name"]')).textContent ?? '',
    ),
    local: () => loadLocal(window.localStorage),
  };
  current = app;
  await app.flush();
  return app;
}

afterEach(async () => {
  current?.handle.destroy();
  current?.root.remove();
  current = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete (document as unknown as Record<string, unknown>)['visibilityState'];
  window.localStorage.clear();
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, '');
});

const text = (el: HTMLElement) => el.textContent ?? '';

async function openMenu(a: App): Promise<void> {
  await a.click('menu-open');
}

async function chooseFile(a: App, content: string): Promise<void> {
  const field = a.q('menu-import-file') as HTMLInputElement;
  const file = new File([content], 'zaloha.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) });
  Object.defineProperty(field, 'files', { value: [file], configurable: true });
  field.dispatchEvent(new Event('change', { bubbles: true }));
  await a.flush();
}

function backupText(state: AppState, now: Date = DEC14): string {
  return exportJson(state, now);
}

function isOpen(a: App, id: string): boolean {
  return a.shown(id);
}

/** Ťukne na „Zaplatiť“ prvej ešte nezaplatenej položky. */
function payNext(a: App): void {
  const btn = a.qa('item-pay').find((b) => !(b as HTMLButtonElement).disabled);
  must(btn).click();
}

function pressEscape(): void {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}

function before(a: HTMLElement, b: HTMLElement): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

const ago = (ms: number, now: Date = DEC14) => new Date(now.getTime() - ms).toISOString();

// ---------------------------------------------------------------- 9.1 menu

describe('9.1 menu', () => {
  it('menu-open: aria-label Nastavenia, je tlačidlo v hlavičke', async () => {
    const a = await boot();
    const open = a.q('menu-open');
    expect(open.tagName).toBe('BUTTON');
    expect(open.getAttribute('aria-label')).toBe('Nastavenia');
    expect(open.closest('header')).not.toBeNull();
  });

  it('pred otvorením nie je menu-sheet viditeľné', async () => {
    const a = await boot();
    expect(isOpen(a, 'menu-sheet')).toBe(false);
  });

  it('menu-open otvorí menu-sheet s role=dialog a aria-modal', async () => {
    const a = await boot();
    await openMenu(a);
    expect(isOpen(a, 'menu-sheet')).toBe(true);
    expect(a.q('menu-sheet').getAttribute('role')).toBe('dialog');
    expect(a.q('menu-sheet').getAttribute('aria-modal')).toBe('true');
  });

  it('texty tlačidiel menu', async () => {
    const a = await boot();
    await openMenu(a);
    expect(text(a.q('menu-export'))).toBe('Zálohovať do súboru');
    expect(text(a.q('menu-import'))).toBe('Obnoviť zo zálohy');
    expect(a.q('menu-export').tagName).toBe('BUTTON');
    expect(a.q('menu-import').tagName).toBe('BUTTON');
  });

  it('menu-import-file je input type=file s accept="application/json,.json"', async () => {
    const a = await boot();
    await openMenu(a);
    const f = a.q('menu-import-file') as HTMLInputElement;
    expect(f.tagName).toBe('INPUT');
    expect(f.type).toBe('file');
    expect(f.getAttribute('accept')).toBe('application/json,.json');
  });

  it('menu-import otvorí výber súboru (klik na menu-import-file)', async () => {
    const a = await boot();
    await openMenu(a);
    const field = a.q('menu-import-file');
    const spy = vi.fn((e: Event) => e.preventDefault());
    field.addEventListener('click', spy);
    a.q('menu-import').click();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('menu-import-error je na začiatku hidden', async () => {
    const a = await boot();
    await openMenu(a);
    expect(a.q('menu-import-error').hidden).toBe(true);
  });

  it('menu-version: Verzia {appVersion}', async () => {
    const a = await boot({ appVersion: '2.3.4' });
    await openMenu(a);
    expect(text(a.q('menu-version'))).toBe('Verzia 2.3.4');
  });

  it('menu-quarantine-download je hidden, ak nie je žiadna karanténa', async () => {
    const a = await boot();
    await openMenu(a);
    expect(a.shown('menu-quarantine-download')).toBe(false);
  });

  it('menu-quarantine-download je viditeľné, ak je v karanténe niečo z predošlého spustenia', async () => {
    const a = await boot({ quarantine: [{ savedAt: '2026-12-01T10:00:00.000Z', backend: 'memory', text: 'STARE' }] });
    await openMenu(a);
    expect(a.shown('menu-quarantine-download')).toBe(true);
    expect(text(a.q('menu-quarantine-download'))).toBe('Stiahnuť poškodené dáta');
  });

  it('menu-close zavrie menu', async () => {
    const a = await boot();
    await openMenu(a);
    await a.click('menu-close');
    expect(isOpen(a, 'menu-sheet')).toBe(false);
  });

  it('menu-backdrop zavrie menu', async () => {
    const a = await boot();
    await openMenu(a);
    await a.click('menu-backdrop');
    expect(isOpen(a, 'menu-sheet')).toBe(false);
  });

  it('Escape zavrie menu a zameranie sa vráti na menu-open', async () => {
    const a = await boot();
    await openMenu(a);
    expect(a.q('menu-sheet').contains(document.activeElement)).toBe(true);
    pressEscape();
    expect(isOpen(a, 'menu-sheet')).toBe(false);
    expect(document.activeElement).toBe(a.q('menu-open'));
  });
});

// ---------------------------------------------------------------- 8.8 história pri menu

describe('9.1 menu a tlačidlo Späť (rovnako ako panel akcií)', () => {
  it('otvorenie menu pridá jeden záznam { fmPanel: true }', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const a = await boot();
    await openMenu(a);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]?.[0]).toEqual({ fmPanel: true });
    expect(window.history.state).toEqual({ fmPanel: true });
  });

  it('popstate zavrie menu', async () => {
    const a = await boot();
    await openMenu(a);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(isOpen(a, 'menu-sheet')).toBe(false);
  });

  it('zavretie menu z obrazovky volá history.back práve raz', async () => {
    const a = await boot();
    await openMenu(a);
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    await a.click('menu-close');
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('popstate bez otvoreného menu nič nerobí', async () => {
    const a = await boot();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(isOpen(a, 'menu-sheet')).toBe(false);
    expect(a.shown('editor')).toBe(false);
  });

  it('prechod menu -> potvrdenie importu nevolá pushState ani history.back', async () => {
    const a = await boot();
    await openMenu(a);
    const push = vi.spyOn(window.history, 'pushState');
    const back = vi.spyOn(window.history, 'back');
    await chooseFile(a, backupText(stateWithRev(9)));
    expect(isOpen(a, 'import-confirm')).toBe(true);
    expect(push).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
  });

  it('po prechode menu -> potvrdenie popstate zavrie potvrdenie a stav sa nezmení', async () => {
    const a = await boot();
    const old = a.handle.getState();
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(isOpen(a, 'import-confirm')).toBe(false);
    expect(a.handle.getState()).toEqual(old);
  });
});

// ---------------------------------------------------------------- 9.2 záloha

describe('9.2 záloha do súboru', () => {
  it('menu-export zavolá exportFile s názvom podľa backupFileName a platnou zálohou', async () => {
    const a = await boot();
    await openMenu(a);
    await a.click('menu-export');
    expect(a.files).toHaveLength(1);
    const file = must(a.files[0]);
    expect(file.name).toBe(backupFileName(DEC14));
    expect(file.name).toBe('vydavky-2026-12-14.json');
    expect(importJson(file.text)).toEqual(a.handle.getState());
    const parsed = JSON.parse(file.text) as { app: string; schemaVersion: number; exportedAt: string };
    expect(parsed.app).toBe('financemanager');
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.exportedAt).toBe(DEC14.toISOString());
  });

  it('po true: lastExportAt = now, changesSinceExport = 0 a oznam „Záloha je hotová.“', async () => {
    const a = await boot({ local: { changesSinceExport: 7, firstChangeAt: ago(3 * DAY) } });
    await openMenu(a);
    await a.click('menu-export');
    const local = a.local();
    expect(local.lastExportAt).toBe(DEC14.toISOString());
    expect(local.changesSinceExport).toBe(0);
    expect(a.q('toast').hidden).toBe(false);
    expect(text(a.q('toast-text'))).toBe('Záloha je hotová.');
  });

  it('po true sa menu-last-backup zmení na dátum zálohy', async () => {
    const a = await boot();
    await openMenu(a);
    expect(text(a.q('menu-last-backup'))).toBe('Zatiaľ žiadna záloha.');
    await a.click('menu-export');
    await a.click('menu-close');
    await openMenu(a);
    expect(text(a.q('menu-last-backup'))).toBe(`Posledná záloha: ${formatDate('2026-12-14')}`);
  });

  it('po false sa nič nezmení: nastavenia, oznam, menu-last-backup', async () => {
    const seed = { changesSinceExport: 3, firstChangeAt: ago(2 * DAY), lastExportAt: null };
    const a = await boot({ local: seed });
    a.exportResult.value = false;
    await openMenu(a);
    await a.click('menu-export');
    expect(a.files).toHaveLength(1);
    const local = a.local();
    expect(local.lastExportAt).toBeNull();
    expect(local.changesSinceExport).toBe(3);
    expect(local.firstChangeAt).toBe(seed.firstChangeAt);
    expect(a.q('toast').hidden).toBe(true);
    expect(text(a.q('menu-last-backup'))).toBe('Zatiaľ žiadna záloha.');
  });

  it('menu-last-backup: „Posledná záloha: {formatDate}“, ak záloha je', async () => {
    const last = new Date(2026, 10, 30, 10, 0);
    const a = await boot({ local: { lastExportAt: last.toISOString() } });
    await openMenu(a);
    expect(text(a.q('menu-last-backup'))).toBe(`Posledná záloha: ${formatDate(isoDateOf(last))}`);
    expect(text(a.q('menu-last-backup'))).toBe('Posledná záloha: 30. 11. 2026');
  });

  it('menu-last-backup: „Zatiaľ žiadna záloha.“, ak nie je', async () => {
    const a = await boot();
    await openMenu(a);
    expect(text(a.q('menu-last-backup'))).toBe('Zatiaľ žiadna záloha.');
  });

  it('každá zmena stavu zvýši changesSinceExport o 1 a pri prvej nastaví firstChangeAt', async () => {
    const a = await boot();
    expect(a.local().changesSinceExport).toBe(0);
    expect(a.local().firstChangeAt).toBeNull();
    payNext(a);
    await a.flush();
    expect(a.local().changesSinceExport).toBe(1);
    expect(a.local().firstChangeAt).toBe(DEC14.toISOString());
    payNext(a);
    await a.flush();
    expect(a.local().changesSinceExport).toBe(2);
    expect(a.local().firstChangeAt).toBe(DEC14.toISOString());
  });

  it('firstChangeAt sa pri ďalšej zmene neprepíše', async () => {
    const first = ago(5 * DAY);
    const a = await boot({ local: { firstChangeAt: first, changesSinceExport: 4 } });
    payNext(a);
    await a.flush();
    expect(a.local().changesSinceExport).toBe(5);
    expect(a.local().firstChangeAt).toBe(first);
  });
});

// ---------------------------------------------------------------- 9.3 obnova

describe('9.3 obnova zo zálohy: chyby', () => {
  const errorText = (a: App) => text(a.q('menu-import-error'));

  it('nie je JSON -> NOT_JSON: „Tento súbor nie je záloha z tejto appky.“', async () => {
    const a = await boot();
    await openMenu(a);
    await chooseFile(a, 'toto nie je json {');
    expect(a.q('menu-import-error').hidden).toBe(false);
    expect(errorText(a)).toBe('Tento súbor nie je záloha z tejto appky.');
    expect(isOpen(a, 'import-confirm')).toBe(false);
  });

  it('JSON bez app === financemanager -> NOT_BACKUP: rovnaký text', async () => {
    const a = await boot();
    await openMenu(a);
    await chooseFile(a, JSON.stringify({ app: 'iná', schemaVersion: 1, state: {} }));
    expect(a.q('menu-import-error').hidden).toBe(false);
    expect(errorText(a)).toBe('Tento súbor nie je záloha z tejto appky.');
    expect(isOpen(a, 'import-confirm')).toBe(false);
  });

  it('JSON pole -> NOT_BACKUP: rovnaký text', async () => {
    const a = await boot();
    await openMenu(a);
    await chooseFile(a, '[1,2,3]');
    expect(errorText(a)).toBe('Tento súbor nie je záloha z tejto appky.');
  });

  it('schemaVersion 2 -> UNSUPPORTED_VERSION: „Záloha je z novšej verzie appky.“', async () => {
    const a = await boot();
    await openMenu(a);
    await chooseFile(a, JSON.stringify({ app: 'financemanager', schemaVersion: 2, exportedAt: DEC14.toISOString(), state: {} }));
    expect(a.q('menu-import-error').hidden).toBe(false);
    expect(errorText(a)).toBe('Záloha je z novšej verzie appky.');
    expect(isOpen(a, 'import-confirm')).toBe(false);
  });

  it('neplatný state -> INVALID_DATA: „Záloha je poškodená a nedá sa načítať.“', async () => {
    const a = await boot();
    await openMenu(a);
    await chooseFile(a, JSON.stringify({ app: 'financemanager', schemaVersion: 1, exportedAt: DEC14.toISOString(), state: { x: 1 } }));
    expect(a.q('menu-import-error').hidden).toBe(false);
    expect(errorText(a)).toBe('Záloha je poškodená a nedá sa načítať.');
    expect(isOpen(a, 'import-confirm')).toBe(false);
  });

  it('chyba importu nemení stav ani úložisko', async () => {
    const a = await boot();
    const old = a.handle.getState();
    const text0 = a.backend.text;
    await openMenu(a);
    await chooseFile(a, 'zle');
    await a.flush();
    expect(a.handle.getState()).toEqual(old);
    expect(a.backend.text).toBe(text0);
  });
});

describe('9.3 obnova zo zálohy: potvrdenie', () => {
  it('potvrdenie má role=dialog, presný text s počtami a tlačidlá Nahradiť / Zrušiť', async () => {
    const a = await boot();
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    expect(isOpen(a, 'import-confirm')).toBe(true);
    expect(a.q('import-confirm').getAttribute('role')).toBe('dialog');
    expect(a.q('import-confirm').textContent).toContain(
      'Záloha: 4 položky, 2 mesiace. Teraz v appke: 2 položky. Nahradiť súčasné dáta zálohou?',
    );
    expect(text(a.q('import-confirm-yes'))).toBe('Nahradiť');
    expect(text(a.q('import-confirm-no'))).toBe('Zrušiť');
  });

  it('počty zahŕňajú iba nezmazané položky (záloha aj súčasný stav)', async () => {
    const ctx = makeCtx();
    let s = decemberWith(
      [
        { name: 'A', amountCents: 1000 },
        { name: 'B', amountCents: 2000 },
        { name: 'C', amountCents: 3000 },
      ],
      ctx,
    );
    s = deleteItem(s, must(s.items.find((i) => i.name === 'C')).id, ctx);
    const a = await boot({ state: s });
    await openMenu(a);
    // záloha: jeden mesiac, tri položky, z toho jedna zmazaná
    let b = ensureMonth(emptyState(), '2026-12', ctx);
    b = addItem(b, '2026-12', input({ name: 'X' }), ctx);
    b = addItem(b, '2026-12', input({ name: 'Y' }), ctx);
    b = addItem(b, '2026-12', input({ name: 'Z' }), ctx);
    b = deleteItem(b, must(b.items.find((i) => i.name === 'Z')).id, ctx);
    await chooseFile(a, backupText(b));
    expect(a.q('import-confirm').textContent).toContain(
      'Záloha: 2 položky, 1 mesiac. Teraz v appke: 2 položky. Nahradiť súčasné dáta zálohou?',
    );
  });

  it('Zrušiť: nič sa nezmení (stav, úložisko, oznam) a potvrdenie sa zavrie', async () => {
    const a = await boot();
    const old = a.handle.getState();
    const stored = a.backend.text;
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    await a.click('import-confirm-no');
    expect(isOpen(a, 'import-confirm')).toBe(false);
    expect(a.handle.getState()).toEqual(old);
    expect(a.backend.text).toBe(stored);
    expect(a.q('toast').hidden).toBe(true);
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka']);
  });

  it('Nahradiť: stav je zo zálohy, rev = max(starý, nový) + 1 (nový je vyšší)', async () => {
    const a = await boot({ state: { ...p1State(), rev: 5 } });
    await openMenu(a);
    const backup = stateWithRev(9);
    await chooseFile(a, backupText(backup));
    await a.click('import-confirm-yes');
    const s = a.handle.getState();
    expect(s.rev).toBe(10);
    expect({ ...s, rev: 0 }).toEqual({ ...backup, rev: 0 });
    expect(isOpen(a, 'import-confirm')).toBe(false);
  });

  it('Nahradiť: rev = max(starý, nový) + 1 (starý je vyšší)', async () => {
    const a = await boot({ state: { ...p1State(), rev: 12 } });
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(3)));
    await a.click('import-confirm-yes');
    expect(a.handle.getState().rev).toBe(13);
  });

  it('Nahradiť uloží nový stav do úložiska', async () => {
    const a = await boot({ state: { ...p1State(), rev: 5 } });
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    await a.click('import-confirm-yes');
    const stored = importJson(JSON.stringify({
      app: 'financemanager', schemaVersion: 1, exportedAt: DEC14.toISOString(), state: JSON.parse(must(a.backend.text)),
    }));
    expect(stored).toEqual(a.handle.getState());
  });

  it('Nahradiť: oznam „Dáta sú obnovené zo zálohy.“ s tlačidlom Vrátiť', async () => {
    const a = await boot();
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    await a.click('import-confirm-yes');
    expect(a.q('toast').hidden).toBe(false);
    expect(text(a.q('toast-text'))).toBe('Dáta sú obnovené zo zálohy.');
    expect(a.q('toast-undo').hidden).toBe(false);
    expect(text(a.q('toast-undo'))).toBe('Vrátiť');
  });

  it('Nahradiť: zavolá ensureMonth pre aktuálny mesiac a zobrazí ho (aj keď sa pozeralo na iný)', async () => {
    const FEB = new Date(2027, 1, 10, 10, 0);
    const a = await boot({ state: p1State(), now: FEB });
    expect(a.handle.viewedMonth()).toBe('2027-02');
    await a.click('month-prev');
    expect(a.handle.viewedMonth()).toBe('2026-12');
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9), FEB));
    await a.click('import-confirm-yes');
    const s = a.handle.getState();
    expect(s.months.map((m) => m.month)).toContain('2027-02');
    expect(a.handle.viewedMonth()).toBe('2027-02');
    expect(text(a.q('month-label'))).toBe('Február 2027');
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka']);
  });

  it('Vrátiť: vráti pôvodný obsah a rev je vyšší ako po obnove', async () => {
    const old = { ...p1State(), rev: 5 };
    const a = await boot({ state: old });
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    await a.click('import-confirm-yes');
    const replacedRev = a.handle.getState().rev;
    await a.click('toast-undo');
    const s = a.handle.getState();
    expect(s.rev).toBeGreaterThan(replacedRev);
    expect({ ...s, rev: 0 }).toEqual({ ...old, rev: 0 });
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka']);
    expect(a.q('toast').hidden).toBe(true);
  });

  it('Vrátiť uloží pôvodný stav do úložiska', async () => {
    const old = { ...p1State(), rev: 5 };
    const a = await boot({ state: old });
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    await a.click('import-confirm-yes');
    await a.click('toast-undo');
    const stored = JSON.parse(must(a.backend.text)) as AppState;
    expect(stored.rev).toBe(a.handle.getState().rev);
    expect(stored.items).toEqual(old.items);
  });
});

// ---------------------------------------------------------------- 9.4 ochrana úložiska

describe('9.4 ochrana úložiska', () => {
  const STATUS = {
    persisted: 'Úložisko je chránené. Prehliadač ho sám nezmaže.',
    denied: 'Úložisko nie je chránené. Pridaj si appku na plochu a rob si zálohy.',
    unsupported: 'Tento prehliadač ochranu úložiska nepodporuje. Rob si zálohy.',
  };

  it('persisted: data-status a text', async () => {
    const { m } = fakeManager([true]);
    const a = await boot({ manager: m });
    await openMenu(a);
    expect(a.q('menu-storage-status').dataset.status).toBe('persisted');
    expect(text(a.q('menu-storage-status'))).toBe(STATUS.persisted);
  });

  it('denied: data-status a text', async () => {
    const { m } = fakeManager([false]);
    const a = await boot({ manager: m });
    await openMenu(a);
    expect(a.q('menu-storage-status').dataset.status).toBe('denied');
    expect(text(a.q('menu-storage-status'))).toBe(STATUS.denied);
  });

  it('unsupported (bez manažéra): data-status a text', async () => {
    const a = await boot({ manager: null });
    await openMenu(a);
    expect(a.q('menu-storage-status').dataset.status).toBe('unsupported');
    expect(text(a.q('menu-storage-status'))).toBe(STATUS.unsupported);
  });

  it('pri štarte sa zavolá persist práve raz', async () => {
    const { m, persistCalls } = fakeManager([false]);
    await boot({ manager: m });
    expect(persistCalls()).toBe(1);
  });

  it('ak výsledok nie je persisted, žiadosť sa zopakuje po prvej zmene stavu', async () => {
    const { m, persistCalls } = fakeManager([false, true]);
    const a = await boot({ manager: m });
    expect(persistCalls()).toBe(1);
    expect(a.q('menu-storage-status').dataset.status).toBe('denied');
    payNext(a);
    await a.flush();
    expect(persistCalls()).toBe(2);
    expect(a.q('menu-storage-status').dataset.status).toBe('persisted');
    expect(text(a.q('menu-storage-status'))).toBe(STATUS.persisted);
  });

  it('ak je už persisted, po zmene sa persist znova nevolá', async () => {
    const { m, persistCalls } = fakeManager([true]);
    const a = await boot({ manager: m });
    payNext(a);
    await a.flush();
    expect(persistCalls()).toBe(1);
    expect(a.q('menu-storage-status').dataset.status).toBe('persisted');
  });

  it('žiadosť sa zopakuje aj po udalosti appinstalled', async () => {
    const { m, persistCalls } = fakeManager([false, true]);
    const a = await boot({ manager: m });
    expect(persistCalls()).toBe(1);
    window.dispatchEvent(new Event('appinstalled'));
    await a.flush();
    expect(persistCalls()).toBe(2);
    expect(a.q('menu-storage-status').dataset.status).toBe('persisted');
  });
});

describe('9.4 karanténa poškodených kópií', () => {
  const GOOD = 'Jedna kópia dát bola poškodená. Appka použila druhú, dobrú.';
  const NONE = 'Uložené dáta sa nedali prečítať. Obnov ich zo zálohy v nastaveniach.';
  const QKEY = 'fm.quarantine.v1';
  const quarantine = () => JSON.parse(window.localStorage.getItem(QKEY) ?? 'null') as Array<{
    savedAt: string;
    backend: string;
    text: string;
  }>;

  it('jeden poškodený backend: karanténa obsahuje text a banner hovorí o dobrej kópii', async () => {
    const bad = testBackend('ls', 'POSKODENE-DATA');
    const good = testBackend('idb', JSON.stringify(p1State()));
    const a = await boot({ persistence: createPersistence([bad, good]), backend: good });
    const q = quarantine();
    expect(q).toHaveLength(1);
    expect(must(q[0]).text).toBe('POSKODENE-DATA');
    expect(must(q[0]).backend).toBe('ls');
    expect(Number.isNaN(Date.parse(must(q[0]).savedAt))).toBe(false);
    expect(a.shown('banner-quarantine')).toBe(true);
    expect(text(a.q('banner-quarantine'))).toContain(GOOD);
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka']);
  });

  it('oba backendy poškodené: druhý text a karanténa má oba texty', async () => {
    const x = testBackend('ls', 'ZLE-X');
    const y = testBackend('idb', 'ZLE-Y');
    const a = await boot({ persistence: createPersistence([x, y]), backend: x, state: null });
    expect(a.shown('banner-quarantine')).toBe(true);
    expect(text(a.q('banner-quarantine'))).toContain(NONE);
    expect(quarantine().map((e) => e.text).sort()).toEqual(['ZLE-X', 'ZLE-Y']);
  });

  it('karanténa je uložená skôr, než sa poškodené kópie prepíšu prvým uložením', async () => {
    const x = testBackend('ls', 'ZLE-X');
    const y = testBackend('idb', 'ZLE-Y');
    const seen: Array<string | null> = [];
    x.onWrite = () => seen.push(window.localStorage.getItem(QKEY));
    y.onWrite = () => seen.push(window.localStorage.getItem(QKEY));
    await boot({ persistence: createPersistence([x, y]), backend: x, state: null });
    expect(x.writes + y.writes).toBeGreaterThan(0);
    for (const snapshot of seen) {
      expect(snapshot).not.toBeNull();
      expect(must(snapshot)).toContain('ZLE-X');
      expect(must(snapshot)).toContain('ZLE-Y');
    }
  });

  it('karanténa je uložená skôr, než appka prvýkrát uloží stav (persistencia s corruptTexts)', async () => {
    // mesiac sa zakladá pri štarte, takže dôjde k uloženiu
    const q0 = fakePersistence(decemberWith([{ name: 'A' }]), [{ backend: 'ls', text: 'ZLE-Q' }]);
    await boot({ persistence: q0, now: JAN });
    expect(q0.saves.length).toBeGreaterThan(0);
    expect(must(q0.quarantineAtFirstSave)).toContain('ZLE-Q');
  });

  it('najviac 3 záznamy: najstarší vypadne', async () => {
    const old = [1, 2, 3].map((n) => ({
      savedAt: `2026-12-0${n}T10:00:00.000Z`,
      backend: 'ls',
      text: `STARE-${n}`,
    }));
    await boot({
      quarantine: old,
      persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'NOVE' }]),
    });
    const texts = quarantine().map((e) => e.text);
    expect(texts).toHaveLength(3);
    expect(texts).toContain('NOVE');
    expect(texts).toContain('STARE-3');
    expect(texts).toContain('STARE-2');
    expect(texts).not.toContain('STARE-1');
  });

  it('najviac 3 záznamy aj pri štyroch poškodených kópiách naraz', async () => {
    await boot({
      persistence: fakePersistence(p1State(), [
        { backend: 'a', text: 'K1' },
        { backend: 'b', text: 'K2' },
        { backend: 'c', text: 'K3' },
        { backend: 'd', text: 'K4' },
      ]),
    });
    expect(quarantine()).toHaveLength(3);
  });

  it('banner-quarantine-dismiss: aria-label a skrytie upozornenia', async () => {
    const a = await boot({ persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'ZLE' }]) });
    expect(a.q('banner-quarantine-dismiss').getAttribute('aria-label')).toBe('Skryť upozornenie');
    await a.click('banner-quarantine-dismiss');
    expect(a.shown('banner-quarantine')).toBe(false);
  });

  it('skrytie upozornenia karanténu nezmaže', async () => {
    const a = await boot({ persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'ZLE' }]) });
    await a.click('banner-quarantine-dismiss');
    expect(quarantine()).toHaveLength(1);
    await openMenu(a);
    expect(a.shown('menu-quarantine-download')).toBe(true);
  });

  it('bez poškodených kópií nie je banner-quarantine', async () => {
    const a = await boot();
    expect(a.shown('banner-quarantine')).toBe(false);
  });

  it('menu-quarantine-download volá exportFile s názvom vydavky-poskodene-{dátum}.json a obsahom karantény', async () => {
    const a = await boot({ persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'ZLE-OBSAH' }]) });
    await openMenu(a);
    await a.click('menu-quarantine-download');
    expect(a.files).toHaveLength(1);
    expect(must(a.files[0]).name).toBe('vydavky-poskodene-2026-12-14.json');
    expect(must(a.files[0]).text).toContain('ZLE-OBSAH');
  });
});

describe('9.4 chyba uloženia', () => {
  const MSG = 'Zmenu sa nepodarilo uložiť. Urob zálohu do súboru.';

  it('bez chyby nie je banner-save-error', async () => {
    const a = await boot();
    expect(a.shown('banner-save-error')).toBe(false);
  });

  it('keď zlyhajú všetky zápisy, ukáže sa banner-save-error; po úspešnom uložení zmizne', async () => {
    const backend = testBackend('memory', JSON.stringify(p1State()));
    const a = await boot({ backend });
    backend.failWrites = true;
    payNext(a);
    await a.flush();
    expect(a.shown('banner-save-error')).toBe(true);
    expect(text(a.q('banner-save-error'))).toContain(MSG);
    backend.failWrites = false;
    payNext(a);
    await a.flush();
    expect(a.shown('banner-save-error')).toBe(false);
  });

  it('SaveResult.ok = false z persistencie ukáže banner', async () => {
    const p = fakePersistence(p1State());
    const a = await boot({ persistence: p });
    p.saveOk = false;
    payNext(a);
    await a.flush();
    expect(text(a.q('banner-save-error'))).toContain(MSG);
    p.saveOk = true;
    payNext(a);
    await a.flush();
    expect(a.shown('banner-save-error')).toBe(false);
  });
});

describe('9.4 pripomienka zálohy (banner-backup)', () => {
  const OLD = 'Záloha je staršia ako 14 dní.';
  const NO_BACKUP = 'Ešte nemáš žiadnu zálohu.';

  it('lastExportAt presne pred 14 dňami a zmeny > 0: ukáže sa, text „Záloha je staršia ako 14 dní.“', async () => {
    const a = await boot({ local: { lastExportAt: ago(14 * DAY), changesSinceExport: 2 } });
    expect(a.shown('banner-backup')).toBe(true);
    expect(text(a.q('banner-backup'))).toContain(OLD);
  });

  it('15 dní: ukáže sa', async () => {
    const a = await boot({ local: { lastExportAt: ago(15 * DAY), changesSinceExport: 1 } });
    expect(a.shown('banner-backup')).toBe(true);
  });

  it('13 dní: neukáže sa', async () => {
    const a = await boot({ local: { lastExportAt: ago(13 * DAY), changesSinceExport: 2 } });
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('changesSinceExport = 0: neukáže sa ani po 30 dňoch', async () => {
    const a = await boot({ local: { lastExportAt: ago(30 * DAY), changesSinceExport: 0 } });
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('lastExportAt null: ref = firstChangeAt, text „Ešte nemáš žiadnu zálohu.“', async () => {
    const a = await boot({ local: { lastExportAt: null, firstChangeAt: ago(14 * DAY), changesSinceExport: 3 } });
    expect(a.shown('banner-backup')).toBe(true);
    expect(text(a.q('banner-backup'))).toContain(NO_BACKUP);
    expect(text(a.q('banner-backup'))).not.toContain(OLD);
  });

  it('lastExportAt null a firstChangeAt mladší ako 14 dní: neukáže sa', async () => {
    const a = await boot({ local: { lastExportAt: null, firstChangeAt: ago(10 * DAY), changesSinceExport: 3 } });
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('ref neexistuje (obe null): neukáže sa', async () => {
    const a = await boot({ local: { lastExportAt: null, firstChangeAt: null, changesSinceExport: 3 } });
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('ref je lastExportAt, nie firstChangeAt: čerstvá záloha a starý firstChangeAt -> neukáže sa', async () => {
    const a = await boot({
      local: { lastExportAt: ago(2 * DAY), firstChangeAt: ago(40 * DAY), changesSinceExport: 3 },
    });
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('backupSnoozedUntil zajtra: neukáže sa', async () => {
    const a = await boot({
      local: { lastExportAt: ago(20 * DAY), changesSinceExport: 2, backupSnoozedUntil: '2026-12-15' },
    });
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('backupSnoozedUntil dnes: ukáže sa (dnešok nie je pred ním)', async () => {
    const a = await boot({
      local: { lastExportAt: ago(20 * DAY), changesSinceExport: 2, backupSnoozedUntil: '2026-12-14' },
    });
    expect(a.shown('banner-backup')).toBe(true);
  });

  it('backupSnoozedUntil včera: ukáže sa', async () => {
    const a = await boot({
      local: { lastExportAt: ago(20 * DAY), changesSinceExport: 2, backupSnoozedUntil: '2026-12-13' },
    });
    expect(a.shown('banner-backup')).toBe(true);
  });

  it('banner-backup-later: text Neskôr, nastaví backupSnoozedUntil na dnešok + 7 dní a skryje banner', async () => {
    const a = await boot({ local: { lastExportAt: ago(20 * DAY), changesSinceExport: 2 } });
    expect(text(a.q('banner-backup-later'))).toBe('Neskôr');
    await a.click('banner-backup-later');
    expect(a.local().backupSnoozedUntil).toBe('2026-12-21');
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('banner-backup-export: text Zálohovať, rovnaký export ako menu-export', async () => {
    const a = await boot({ local: { lastExportAt: ago(20 * DAY), changesSinceExport: 2 } });
    expect(text(a.q('banner-backup-export'))).toBe('Zálohovať');
    await a.click('banner-backup-export');
    expect(a.files).toHaveLength(1);
    expect(must(a.files[0]).name).toBe('vydavky-2026-12-14.json');
    expect(importJson(must(a.files[0]).text)).toEqual(a.handle.getState());
    expect(a.local().lastExportAt).toBe(DEC14.toISOString());
    expect(a.local().changesSinceExport).toBe(0);
    expect(text(a.q('toast-text'))).toBe('Záloha je hotová.');
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('banner-backup-export pri false: nič sa nemení a banner ostáva', async () => {
    const a = await boot({ local: { lastExportAt: ago(20 * DAY), changesSinceExport: 2 } });
    a.exportResult.value = false;
    await a.click('banner-backup-export');
    expect(a.local().changesSinceExport).toBe(2);
    expect(a.shown('banner-backup')).toBe(true);
    expect(a.q('toast').hidden).toBe(true);
  });

  it('iba pri aktuálnom mesiaci: v náhľade budúceho mesiaca sa neukáže', async () => {
    const a = await boot({ local: { lastExportAt: ago(20 * DAY), changesSinceExport: 2 } });
    expect(a.shown('banner-backup')).toBe(true);
    await a.click('month-next');
    expect(a.handle.viewedMonth()).toBe('2027-01');
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('iba pri aktuálnom mesiaci: pri starom mesiaci sa neukáže', async () => {
    const a = await boot({ state: p3State(), now: JAN, local: { lastExportAt: ago(20 * DAY, JAN), changesSinceExport: 2 } });
    expect(a.shown('banner-backup')).toBe(true);
    await a.click('month-prev');
    expect(a.handle.viewedMonth()).toBe('2026-12');
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('iba pri zatvorenom formulári', async () => {
    const a = await boot({ local: { lastExportAt: ago(20 * DAY), changesSinceExport: 2 } });
    expect(a.shown('banner-backup')).toBe(true);
    await a.click('action-button');
    expect(a.shown('editor')).toBe(true);
    expect(a.shown('banner-backup')).toBe(false);
    await a.click('editor-cancel');
    expect(a.shown('banner-backup')).toBe(true);
  });
});

// ---------------------------------------------------------------- 9.0 poradie upozornení

describe('9.0 poradie upozornení: najviac dve', () => {
  const OLD_LOCAL = { lastExportAt: ago(20 * DAY, JAN), changesSinceExport: 5 };
  const QUARANTINE_CORRUPT = [{ backend: 'ls', text: 'ZLE' }];

  it('leftover + backup: ukážu sa obe, leftover je prvý', async () => {
    const a = await boot({ state: p3State(), now: JAN, local: OLD_LOCAL });
    expect(a.qa('banner-leftover')).toHaveLength(1);
    expect(a.shown('banner-leftover')).toBe(true);
    expect(a.shown('banner-backup')).toBe(true);
    expect(before(a.q('banner-leftover'), a.q('banner-backup'))).toBe(true);
  });

  it('quarantine + leftover + backup: ukážu sa quarantine a leftover, backup čaká', async () => {
    const a = await boot({
      state: p3State(),
      now: JAN,
      local: OLD_LOCAL,
      persistence: fakePersistence(p3State(), QUARANTINE_CORRUPT),
    });
    expect(a.shown('banner-quarantine')).toBe(true);
    expect(a.shown('banner-leftover')).toBe(true);
    expect(a.shown('banner-backup')).toBe(false);
    expect(before(a.q('banner-quarantine'), a.q('banner-leftover'))).toBe(true);
  });

  it('po skrytí quarantine sa uvoľnené miesto zaplní pripomienkou zálohy', async () => {
    const a = await boot({
      state: p3State(),
      now: JAN,
      local: OLD_LOCAL,
      persistence: fakePersistence(p3State(), QUARANTINE_CORRUPT),
    });
    await a.click('banner-quarantine-dismiss');
    expect(a.shown('banner-quarantine')).toBe(false);
    expect(a.shown('banner-leftover')).toBe(true);
    expect(a.shown('banner-backup')).toBe(true);
  });

  it('save-error + quarantine + leftover + backup: ukážu sa iba save-error a quarantine, v tomto poradí', async () => {
    const p = fakePersistence(p3State(), QUARANTINE_CORRUPT);
    p.saveOk = false;
    const a = await boot({ state: p3State(), now: JAN, local: OLD_LOCAL, persistence: p });
    expect(a.shown('banner-save-error')).toBe(true);
    expect(a.shown('banner-quarantine')).toBe(true);
    expect(a.shown('banner-leftover')).toBe(false);
    expect(a.shown('banner-backup')).toBe(false);
    expect(before(a.q('banner-save-error'), a.q('banner-quarantine'))).toBe(true);
  });

  it('save-error + leftover + backup: save-error a leftover', async () => {
    const p = fakePersistence(p3State());
    p.saveOk = false;
    const a = await boot({ state: p3State(), now: JAN, local: OLD_LOCAL, persistence: p });
    expect(a.shown('banner-save-error')).toBe(true);
    expect(a.shown('banner-leftover')).toBe(true);
    expect(a.shown('banner-backup')).toBe(false);
  });

  function threeLeftovers(): AppState {
    const ctx = makeCtx();
    let s = emptyState();
    for (const [month, name] of [['2026-10', 'Okt'], ['2026-11', 'Nov'], ['2026-12', 'Dec']] as const) {
      s = ensureMonth(s, month, ctx);
      s = addItem(s, month, input({ name, amountCents: 1000 }), ctx);
    }
    return s;
  }

  it('tri nezaplatené mesiace + backup: dve upozornenia, najnovší mesiac prvý', async () => {
    const a = await boot({ state: threeLeftovers(), now: JAN, local: OLD_LOCAL });
    const months = a.qa('banner-leftover').filter((el) => el.closest('[hidden]') === null).map((el) => el.dataset.month);
    expect(months).toEqual(['2026-12', '2026-11']);
    expect(a.shown('banner-backup')).toBe(false);
  });

  it('po skrytí najnovšieho leftover sa ukáže tretí (najstarší)', async () => {
    const a = await boot({ state: threeLeftovers(), now: JAN, local: OLD_LOCAL });
    const first = must(a.qa('banner-leftover')[0]);
    must(first.querySelector<HTMLElement>('[data-testid="banner-leftover-dismiss"]')).click();
    await a.flush();
    const months = a.qa('banner-leftover').filter((el) => el.closest('[hidden]') === null).map((el) => el.dataset.month);
    expect(months).toEqual(['2026-11', '2026-10']);
  });

  it('banner-preview sa nepočíta: v náhľade je preview + save-error + quarantine', async () => {
    const p = fakePersistence(p3State(), QUARANTINE_CORRUPT);
    p.saveOk = false;
    const a = await boot({ state: p3State(), now: JAN, persistence: p });
    await a.click('month-next');
    expect(a.handle.viewedMonth()).toBe('2027-02');
    expect(a.shown('banner-preview')).toBe(true);
    expect(a.shown('banner-save-error')).toBe(true);
    expect(a.shown('banner-quarantine')).toBe(true);
  });
});

// ---------------------------------------------------------------- 9.4 viac okien

describe('9.4 viac okien: udalosť storage', () => {
  function storageEvent(key: string | null): StorageEvent {
    return new StorageEvent('storage', { key, storageArea: window.localStorage });
  }

  it('vyšší rev v úložisku nahradí stav bez ukladania', async () => {
    const a = await boot({ state: { ...p1State(), rev: 3 } });
    const writesBefore = a.backend.writes;
    const other = { ...decemberWith([{ name: 'Z druhého okna', amountCents: 500 }]), rev: 8 };
    a.backend.text = JSON.stringify(other);
    window.dispatchEvent(storageEvent('fm.state.v1'));
    await a.flush();
    expect(a.handle.getState()).toEqual(other);
    expect(a.rowNames()).toEqual(['Z druhého okna']);
    expect(a.backend.writes).toBe(writesBefore);
  });

  it('nižší rev v úložisku nič nezmení', async () => {
    const mine = { ...p1State(), rev: 8 };
    const a = await boot({ state: mine });
    const writesBefore = a.backend.writes;
    a.backend.text = JSON.stringify({ ...decemberWith([{ name: 'Staré' }]), rev: 2 });
    window.dispatchEvent(storageEvent('fm.state.v1'));
    await a.flush();
    expect(a.handle.getState()).toEqual(mine);
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka']);
    expect(a.backend.writes).toBe(writesBefore);
  });

  it('rovnaký rev nič nezmení', async () => {
    const mine = { ...p1State(), rev: 8 };
    const a = await boot({ state: mine });
    a.backend.text = JSON.stringify({ ...decemberWith([{ name: 'Iné' }]), rev: 8 });
    window.dispatchEvent(storageEvent('fm.state.v1'));
    await a.flush();
    expect(a.handle.getState()).toEqual(mine);
  });

  it('udalosť pre iný kľúč stav nenačíta', async () => {
    const a = await boot({ state: { ...p1State(), rev: 3 } });
    a.backend.text = JSON.stringify({ ...decemberWith([{ name: 'Iné' }]), rev: 99 });
    window.dispatchEvent(storageEvent('fm.local.v1'));
    await a.flush();
    expect(a.handle.getState().rev).toBe(3);
    expect(a.rowNames()).toEqual(['Hypotéka', 'Miška Teoložka']);
  });
});

// ---------------------------------------------------------------- 9.4 visibilitychange a pagehide

describe('9.4 skrytie stránky a pagehide', () => {
  it('visibilitychange (skryté) appku nezhodí a uloženia dobehnú', async () => {
    const a = await boot();
    payNext(a);
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    expect(() => document.dispatchEvent(new Event('visibilitychange'))).not.toThrow();
    await a.flush();
    expect(JSON.parse(must(a.backend.text)).rev).toBe(a.handle.getState().rev);
  });

  it('pagehide appku nezhodí a uloženia dobehnú', async () => {
    const a = await boot();
    payNext(a);
    expect(() => window.dispatchEvent(new Event('pagehide'))).not.toThrow();
    await a.flush();
    expect(JSON.parse(must(a.backend.text)).rev).toBe(a.handle.getState().rev);
  });

  it('po skrytí a opätovnom zobrazení appka funguje', async () => {
    const a = await boot();
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await a.flush();
    expect(a.handle.viewedMonth()).toBe('2026-12');
    await openMenu(a);
    expect(isOpen(a, 'menu-sheet')).toBe(true);
  });
});

// ---------------------------------------------------------------- A6c

/** Záloha s `items` nezmazanými položkami v decembri 2026 a `months` mesiacmi (december + skoršie). */
function backupOf(items: number, months: number): AppState {
  const ctx = makeCtx();
  let s = ensureMonth(emptyState(), '2026-12', ctx);
  for (let i = 0; i < items; i++) s = addItem(s, '2026-12', input({ name: `B${i}` }), ctx);
  for (let m = 1; m < months; m++) s = ensureMonth(s, `2026-${String(12 - m).padStart(2, '0')}`, ctx);
  return s;
}

function currentOf(items: number): AppState {
  return decemberWith(Array.from({ length: items }, (_, i) => ({ name: `C${i}` })));
}

describe('9.3 skloňovanie v potvrdení obnovy', () => {
  const question = (n: string, m: string, k: string) =>
    `Záloha: ${n}, ${m}. Teraz v appke: ${k}. Nahradiť súčasné dáta zálohou?`;

  it('príklad zo zadania doslova: 3 položky, 1 mesiac, v appke 5 položiek', async () => {
    const a = await boot({ state: currentOf(5) });
    await openMenu(a);
    await chooseFile(a, backupText(backupOf(3, 1)));
    expect(text(a.q('import-confirm'))).toContain(
      'Záloha: 3 položky, 1 mesiac. Teraz v appke: 5 položiek. Nahradiť súčasné dáta zálohou?',
    );
  });

  const itemForms: Array<[number, string]> = [
    [0, '0 položiek'],
    [1, '1 položka'],
    [2, '2 položky'],
    [4, '4 položky'],
    [5, '5 položiek'],
  ];
  for (const [n, word] of itemForms) {
    it(`počet položiek v zálohe ${n} -> „${word}“`, async () => {
      const a = await boot({ state: currentOf(2) });
      await openMenu(a);
      await chooseFile(a, backupText(backupOf(n, 1)));
      expect(text(a.q('import-confirm'))).toContain(question(word, '1 mesiac', '2 položky'));
    });
    it(`počet položiek v appke ${n} -> „${word}“`, async () => {
      const a = await boot({ state: currentOf(n) });
      await openMenu(a);
      await chooseFile(a, backupText(backupOf(2, 1)));
      expect(text(a.q('import-confirm'))).toContain(question('2 položky', '1 mesiac', word));
    });
  }

  const monthForms: Array<[number, string]> = [
    [1, '1 mesiac'],
    [2, '2 mesiace'],
    [5, '5 mesiacov'],
  ];
  for (const [m, word] of monthForms) {
    it(`počet mesiacov ${m} -> „${word}“`, async () => {
      const a = await boot({ state: currentOf(1) });
      await openMenu(a);
      await chooseFile(a, backupText(backupOf(1, m)));
      expect(text(a.q('import-confirm'))).toContain(question('1 položka', word, '1 položka'));
    });
  }
});

describe('9.3 po obnove sa banner-quarantine skryje', () => {
  it('Nahradiť skryje banner-quarantine', async () => {
    const a = await boot({ persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'ZLE' }]) });
    expect(a.shown('banner-quarantine')).toBe(true);
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    await a.click('import-confirm-yes');
    expect(a.shown('banner-quarantine')).toBe(false);
  });

  it('Zrušiť v potvrdení banner-quarantine neskryje', async () => {
    const a = await boot({ persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'ZLE' }]) });
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    await a.click('import-confirm-no');
    expect(a.shown('banner-quarantine')).toBe(true);
  });
});

describe('9.4 karanténa: rovnaký záznam sa nepridá druhý raz', () => {
  const QKEY = 'fm.quarantine.v1';
  const entries = () => JSON.parse(window.localStorage.getItem(QKEY) ?? '[]') as Array<{
    backend: string;
    text: string;
  }>;

  it('rovnaký backend a text už v karanténe je: ostane jeden záznam', async () => {
    await boot({
      quarantine: [{ savedAt: '2026-12-01T10:00:00.000Z', backend: 'ls', text: 'ZLE' }],
      persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'ZLE' }]),
    });
    expect(entries()).toEqual([{ savedAt: '2026-12-01T10:00:00.000Z', backend: 'ls', text: 'ZLE' }]);
  });

  it('opakovaný štart s tou istou poškodenou kópiou nepridá záznam', async () => {
    const a = await boot({ persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'ZLE' }]) });
    expect(entries()).toHaveLength(1);
    a.handle.destroy();
    a.root.remove();
    await boot({ persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'ZLE' }]) });
    expect(entries()).toHaveLength(1);
  });

  it('iný text v tom istom backende sa pridá', async () => {
    await boot({
      quarantine: [{ savedAt: '2026-12-01T10:00:00.000Z', backend: 'ls', text: 'ZLE' }],
      persistence: fakePersistence(p1State(), [{ backend: 'ls', text: 'INE' }]),
    });
    expect(entries().map((e) => e.text)).toEqual(['ZLE', 'INE']);
  });

  it('rovnaký text v inom backende sa pridá', async () => {
    await boot({
      quarantine: [{ savedAt: '2026-12-01T10:00:00.000Z', backend: 'ls', text: 'ZLE' }],
      persistence: fakePersistence(p1State(), [{ backend: 'idb', text: 'ZLE' }]),
    });
    expect(entries().map((e) => e.backend)).toEqual(['ls', 'idb']);
  });
});

describe('7.7 oznam pri otvorenom paneli', () => {
  function expectToastUsable(a: App): void {
    const toast = a.q('toast');
    expect(toast.hidden).toBe(false);
    expect(toast.closest('[inert]')).toBeNull();
    expect(toast.closest('[hidden]')).toBeNull();
  }
  function expectBelowInert(a: App): void {
    expect(a.q('editor').closest('[inert]')).not.toBeNull();
    expect(a.q('summary-bar').closest('[inert]')).not.toBeNull();
  }

  it('menu: oznam nie je inert, formulár a lišta sú inert', async () => {
    const a = await boot();
    payNext(a);
    await a.flush();
    await openMenu(a);
    expect(isOpen(a, 'menu-sheet')).toBe(true);
    expectToastUsable(a);
    expectBelowInert(a);
  });

  it('panel akcií: oznam nie je inert, formulár a lišta sú inert', async () => {
    const a = await boot();
    payNext(a);
    await a.flush();
    must(a.qa('item-open')[0]).click();
    await a.flush();
    expect(isOpen(a, 'item-sheet')).toBe(true);
    expectToastUsable(a);
    expectBelowInert(a);
  });

  it('potvrdenie obnovy: oznam nie je inert, formulár a lišta sú inert', async () => {
    const a = await boot();
    payNext(a);
    await a.flush();
    await openMenu(a);
    await chooseFile(a, backupText(stateWithRev(9)));
    expect(isOpen(a, 'import-confirm')).toBe(true);
    expectToastUsable(a);
    expectBelowInert(a);
  });

  it('bez otvoreného panelu nie je formulár ani lišta inert', async () => {
    const a = await boot();
    payNext(a);
    await a.flush();
    expect(a.q('editor').closest('[inert]')).toBeNull();
    expect(a.q('summary-bar').closest('[inert]')).toBeNull();
  });

  it('toast-undo po obnove a opätovnom otvorení menu funguje', async () => {
    const a = await boot();
    const before = a.rowNames();
    await openMenu(a);
    await chooseFile(a, backupText(backupOf(2, 1)));
    await a.click('import-confirm-yes');
    expect(text(a.q('toast-text'))).toBe('Dáta sú obnovené zo zálohy.');
    expect(a.rowNames()).not.toEqual(before);
    await openMenu(a);
    expect(isOpen(a, 'menu-sheet')).toBe(true);
    expectToastUsable(a);
    await a.click('toast-undo');
    expect(a.rowNames()).toEqual(before);
    expect(a.q('toast').hidden).toBe(true);
  });
});
