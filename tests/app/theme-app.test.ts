// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { mountApp } from '../../src/app/mount';
import type { AppHandle } from '../../src/app/mount';
import type { ThemeHost } from '../../src/app/theme';
import { createPersistence, defaultLocalSettings, exportJson, loadLocal } from '../../src/storage/index';
import type { LoadResult, LocalSettings, Persistence, Theme } from '../../src/storage/index';
import { must } from '../core/helpers';
import { memoryBackend, p1State } from './harness';

// ---------------------------------------------------------------- pomôcky

class FakeHost implements ThemeHost {
  dark: boolean;
  applied: Theme[] = [];
  log: string[] = [];
  listeners = new Set<() => void>();
  constructor(dark = false, log: string[] = []) {
    this.dark = dark;
    this.log = log;
  }
  systemDark(): boolean {
    return this.dark;
  }
  onSystemChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  apply(theme: Theme): void {
    this.applied.push(theme);
    this.log.push(`apply:${theme}`);
  }
  /** Systém zmení režim. */
  change(dark: boolean): void {
    this.dark = dark;
    for (const l of [...this.listeners]) l();
  }
}

const DEC14 = new Date(2026, 11, 14, 10, 0);

interface App {
  root: HTMLElement;
  handle: AppHandle;
  q(id: string): HTMLElement;
  maybe(id: string): HTMLElement | null;
  shown(id: string): boolean;
  flush(): Promise<void>;
  click(id: string): Promise<void>;
  local(): LocalSettings;
  pressed(): { light: string | null; dark: string | null };
}

interface BootOptions {
  host?: FakeHost | null;
  local?: Partial<LocalSettings> | Record<string, unknown>;
  rawLocal?: string;
  persistence?: Persistence;
}

let current: App | null = null;

function buildApp(root: HTMLElement, handle: AppHandle): App {
  const find = (id: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const app: App = {
    root,
    handle,
    q: (id) => must(find(id)),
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
    local: () => loadLocal(window.localStorage),
    pressed: () => ({
      light: find('menu-theme-light')?.getAttribute('aria-pressed') ?? null,
      dark: find('menu-theme-dark')?.getAttribute('aria-pressed') ?? null,
    }),
  };
  return app;
}

async function boot(o: BootOptions = {}): Promise<App> {
  if (o.rawLocal !== undefined) window.localStorage.setItem('fm.local.v1', o.rawLocal);
  else if (o.local) {
    window.localStorage.setItem('fm.local.v1', JSON.stringify({ ...defaultLocalSettings(), ...o.local }));
  }
  const persistence = o.persistence ?? createPersistence([memoryBackend(p1State())]);
  const root = document.createElement('div');
  document.body.append(root);
  let n = 0;
  const handle = await mountApp(root, {
    now: () => DEC14,
    newId: () => `app-${++n}`,
    persistence,
    localStorage: window.localStorage,
    toastMs: 60000,
    storageManager: null,
    appVersion: '1.0.0',
    ...(o.host === null || o.host === undefined ? {} : { theme: o.host }),
  });
  const app = buildApp(root, handle);
  current = app;
  await app.flush();
  return app;
}

afterEach(async () => {
  current?.handle.destroy();
  current?.root.remove();
  current = null;
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, '');
});

async function openMenu(a: App): Promise<void> {
  await a.click('menu-open');
}

// ---------------------------------------------------------------- 13.2 prepínač

describe('13.2 prepínač témy v menu', () => {
  it('menu-theme: role=group, aria-label=Téma, viditeľný nápis Téma', async () => {
    const a = await boot({ host: new FakeHost() });
    await openMenu(a);
    const group = a.q('menu-theme');
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-label')).toBe('Téma');
    expect(group.textContent).toContain('Téma');
  });

  it('menu-theme je v menu-sheet a pred menu-export', async () => {
    const a = await boot({ host: new FakeHost() });
    await openMenu(a);
    const sheet = a.q('menu-sheet');
    const group = a.q('menu-theme');
    expect(sheet.contains(group)).toBe(true);
    expect(group.compareDocumentPosition(a.q('menu-export')) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it('menu-theme obsahuje obe tlačidlá s textami Svetlá a Tmavá', async () => {
    const a = await boot({ host: new FakeHost() });
    await openMenu(a);
    const light = a.q('menu-theme-light');
    const dark = a.q('menu-theme-dark');
    expect(a.q('menu-theme').contains(light)).toBe(true);
    expect(a.q('menu-theme').contains(dark)).toBe(true);
    expect(light.tagName).toBe('BUTTON');
    expect(dark.tagName).toBe('BUTTON');
    expect(light.textContent?.trim()).toBe('Svetlá');
    expect(dark.textContent?.trim()).toBe('Tmavá');
  });

  it.each([
    ['uložená svetlá', { theme: 'light' as const }, true, 'true', 'false'],
    ['uložená tmavá', { theme: 'dark' as const }, false, 'false', 'true'],
    ['bez voľby, systém svetlý', { theme: null }, false, 'true', 'false'],
    ['bez voľby, systém tmavý', { theme: null }, true, 'false', 'true'],
  ])('vždy je stlačené práve jedno: %s', async (_n, local, dark, light, darkPressed) => {
    const a = await boot({ host: new FakeHost(dark), local });
    await openMenu(a);
    expect(a.pressed()).toEqual({ light, dark: darkPressed });
  });

  it('ťuknutie na nestlačené: zmení aria-pressed, zavolá apply, uloží theme, menu ostane otvorené, bez toastu', async () => {
    const host = new FakeHost(false);
    const a = await boot({ host });
    await openMenu(a);
    host.applied.length = 0;
    await a.click('menu-theme-dark');
    expect(a.pressed()).toEqual({ light: 'false', dark: 'true' });
    expect(host.applied).toEqual(['dark']);
    expect(a.local().theme).toBe('dark');
    expect(JSON.parse(window.localStorage.getItem('fm.local.v1') ?? 'null').theme).toBe('dark');
    expect(a.shown('menu-sheet')).toBe(true);
    const toast = a.maybe('toast');
    expect(toast === null || toast.hidden || toast.closest('[hidden]') !== null).toBe(true);
    await a.click('menu-theme-light');
    expect(a.pressed()).toEqual({ light: 'true', dark: 'false' });
    expect(host.applied).toEqual(['dark', 'light']);
    expect(a.local().theme).toBe('light');
    expect(a.shown('menu-sheet')).toBe(true);
  });

  it('ťuknutie na stlačené pri theme === null voľbu uloží (pripne)', async () => {
    const host = new FakeHost(true);
    const a = await boot({ host });
    await openMenu(a);
    expect(a.local().theme).toBeNull();
    await a.click('menu-theme-dark');
    expect(a.local().theme).toBe('dark');
    expect(a.pressed()).toEqual({ light: 'false', dark: 'true' });
    // systém sa už neprejaví
    host.applied.length = 0;
    host.change(false);
    expect(host.applied).toEqual([]);
    expect(a.pressed()).toEqual({ light: 'false', dark: 'true' });
  });

  it('ťuknutie na stlačené pri už uloženej téme nič nezapíše', async () => {
    const a = await boot({ host: new FakeHost(false), local: { theme: 'dark' } });
    await openMenu(a);
    const before = window.localStorage.getItem('fm.local.v1');
    const original = Storage.prototype.setItem;
    const writes: string[] = [];
    Storage.prototype.setItem = function (this: Storage, key: string, value: string): void {
      writes.push(key);
      original.call(this, key, value);
    };
    try {
      await a.click('menu-theme-dark');
    } finally {
      Storage.prototype.setItem = original;
    }
    expect(writes.filter((k) => k === 'fm.local.v1')).toEqual([]);
    expect(window.localStorage.getItem('fm.local.v1')).toBe(before);
  });

  it('prepnutie nechá ostatné nastavenia v fm.local.v1 nedotknuté', async () => {
    const extra: Partial<LocalSettings> = {
      lastExportAt: '2026-12-01T10:00:00.000Z',
      firstChangeAt: '2026-11-20T08:00:00.000Z',
      changesSinceExport: 7,
      backupSnoozedUntil: '2026-12-21',
      installHintDismissed: true,
      theme: 'light',
    };
    const a = await boot({ host: new FakeHost(false), local: extra });
    await openMenu(a);
    await a.click('menu-theme-dark');
    expect(a.local()).toEqual({ ...defaultLocalSettings(), ...extra, theme: 'dark' });
  });
});

// ---------------------------------------------------------------- 13.3 mountApp a ThemeHost

describe('13.3 mountApp a ThemeHost', () => {
  it('apply sa zavolá ešte pred persistence.load()', async () => {
    const log: string[] = [];
    const host = new FakeHost(true, log);
    const base = createPersistence([memoryBackend(p1State())]);
    let release: (r: LoadResult) => void = () => {};
    const hanging: Persistence = {
      ...base,
      load: () => {
        log.push('load');
        return new Promise<LoadResult>((resolve) => {
          release = resolve;
        });
      },
    };
    const root = document.createElement('div');
    document.body.append(root);
    const pending = mountApp(root, {
      now: () => DEC14,
      newId: () => 'x',
      persistence: hanging,
      localStorage: window.localStorage,
      storageManager: null,
      theme: host,
    });
    // load visí, téma už musí byť nastavená
    expect(log).toEqual(['apply:dark', 'load']);
    release(await base.load());
    const handle = await pending;
    current = buildApp(root, handle);
  });

  it('uložená téma má prednosť pred systémom', async () => {
    const host = new FakeHost(true);
    await boot({ host, local: { theme: 'light' } });
    expect(host.applied).toEqual(['light']);
  });

  it('bez uloženej témy rozhoduje systém', async () => {
    const dark = new FakeHost(true);
    await boot({ host: dark });
    expect(dark.applied).toEqual(['dark']);
    current?.handle.destroy();
    current?.root.remove();
    const light = new FakeHost(false);
    await boot({ host: light });
    expect(light.applied).toEqual(['light']);
  });

  it('staré nastavenia bez poľa theme: téma podľa systému, ostatné hodnoty ostanú', async () => {
    const old = { ...defaultLocalSettings(), changesSinceExport: 4, installHintDismissed: true } as Record<string, unknown>;
    delete old['theme'];
    const host = new FakeHost(true);
    const a = await boot({ host, rawLocal: JSON.stringify(old) });
    expect(host.applied).toEqual(['dark']);
    await openMenu(a);
    expect(a.pressed()).toEqual({ light: 'false', dark: 'true' });
  });

  it('pri theme === null zmena systému zavolá apply s novou témou, nič nezapíše a prepínač sa prekreslí', async () => {
    const host = new FakeHost(false);
    const a = await boot({ host });
    await openMenu(a);
    expect(a.pressed()).toEqual({ light: 'true', dark: 'false' });
    const before = window.localStorage.getItem('fm.local.v1');
    host.change(true);
    await a.flush();
    expect(host.applied).toEqual(['light', 'dark']);
    expect(a.pressed()).toEqual({ light: 'false', dark: 'true' });
    expect(window.localStorage.getItem('fm.local.v1')).toBe(before);
    expect(a.local().theme).toBeNull();
    host.change(false);
    await a.flush();
    expect(host.applied).toEqual(['light', 'dark', 'light']);
    expect(a.pressed()).toEqual({ light: 'true', dark: 'false' });
  });

  it('po výbere témy sa zmena systému už neprejaví', async () => {
    const host = new FakeHost(false);
    const a = await boot({ host });
    await openMenu(a);
    await a.click('menu-theme-dark');
    host.applied.length = 0;
    host.change(true);
    host.change(false);
    await a.flush();
    expect(host.applied).toEqual([]);
    expect(a.pressed()).toEqual({ light: 'false', dark: 'true' });
  });

  it('uložená téma pri štarte: zmena systému sa neprejaví', async () => {
    const host = new FakeHost(false);
    const a = await boot({ host, local: { theme: 'light' } });
    host.applied.length = 0;
    host.change(true);
    await a.flush();
    expect(host.applied).toEqual([]);
  });

  it('destroy() odpojí poslucháča systému', async () => {
    const host = new FakeHost(false);
    const a = await boot({ host });
    expect(host.listeners.size).toBeGreaterThan(0);
    a.handle.destroy();
    expect(host.listeners.size).toBe(0);
    host.applied.length = 0;
    host.change(true);
    expect(host.applied).toEqual([]);
  });

  it('bez deps.theme appka funguje: prepínač ukazuje svetlú a voľbu ukladá', async () => {
    const a = await boot();
    expect(a.root.querySelectorAll('[data-testid="item"]').length).toBeGreaterThan(0);
    await openMenu(a);
    expect(a.pressed()).toEqual({ light: 'true', dark: 'false' });
    await a.click('menu-theme-dark');
    expect(a.pressed()).toEqual({ light: 'false', dark: 'true' });
    expect(a.local().theme).toBe('dark');
    // bez hostiteľa sa na stránke nič nenastavuje
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('bez deps.theme a s uloženou tmavou témou prepínač ukazuje tmavú', async () => {
    const a = await boot({ local: { theme: 'dark' } });
    await openMenu(a);
    expect(a.pressed()).toEqual({ light: 'false', dark: 'true' });
  });
});

// ---------------------------------------------------------------- téma nie je v zálohe

describe('13.3 téma a záloha', () => {
  it('export zálohy tému neobsahuje', async () => {
    const files: Array<{ name: string; text: string }> = [];
    window.localStorage.setItem('fm.local.v1', JSON.stringify({ ...defaultLocalSettings(), theme: 'dark' }));
    const root = document.createElement('div');
    document.body.append(root);
    const handle = await mountApp(root, {
      now: () => DEC14,
      newId: () => 'x',
      persistence: createPersistence([memoryBackend(p1State())]),
      localStorage: window.localStorage,
      storageManager: null,
      exportFile: (f) => {
        files.push(f);
        return Promise.resolve(true);
      },
      theme: new FakeHost(false),
    });
    const a = buildApp(root, handle);
    current = a;
    await a.flush();
    await openMenu(a);
    await a.click('menu-export');
    expect(files.length).toBe(1);
    expect(must(files[0]).text).not.toMatch(/theme/i);
    expect(must(files[0]).text).not.toContain('"dark"');
    expect(exportJson(p1State(), DEC14)).not.toMatch(/theme/i);
  });

  it('obnova zo zálohy tému nezmení', async () => {
    const host = new FakeHost(false);
    const a = await boot({ host, local: { theme: 'dark' } });
    await openMenu(a);
    const field = a.q('menu-import-file') as HTMLInputElement;
    const content = exportJson(p1State(), DEC14);
    const file = new File([content], 'zaloha.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) });
    Object.defineProperty(field, 'files', { value: [file], configurable: true });
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await a.flush();
    await a.click('import-confirm-yes');
    expect(a.local().theme).toBe('dark');
    expect(host.applied.every((t) => t === 'dark')).toBe(true);
  });
});
