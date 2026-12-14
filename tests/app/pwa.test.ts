// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addItem, emptyState, ensureMonth } from '../../src/core/index';
import type { AppState } from '../../src/core/index';
import { mountApp } from '../../src/app/mount';
import type { AppHandle, Platform, UpdateSource } from '../../src/app/mount';
import { detectPlatform, registerServiceWorker } from '../../src/app/pwa';
import { createPersistence, defaultLocalSettings, loadLocal } from '../../src/storage/index';
import type { KeyValueBackend, LoadResult, LocalSettings, Persistence, SaveResult } from '../../src/storage/index';
import { input, makeCtx, must, pay } from '../core/helpers';
import { p1State } from './harness';

// ================================================================ registerServiceWorker

class FakeWorker extends EventTarget {
  state = 'installing';
  messages: unknown[] = [];
  postMessage(message: unknown): void {
    this.messages.push(message);
  }
  setState(state: string): void {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  active: FakeWorker | null = null;
  updateCalls = 0;
  updateFails = false;
  update(): Promise<void> {
    this.updateCalls += 1;
    return this.updateFails ? Promise.reject(new Error('offline')) : Promise.resolve();
  }
  found(worker: FakeWorker): void {
    this.installing = worker;
    this.dispatchEvent(new Event('updatefound'));
  }
}

class FakeContainer extends EventTarget {
  controller: FakeWorker | null = null;
  registered: string[] = [];
  constructor(readonly registration: FakeRegistration) {
    super();
  }
  register(url: string): Promise<FakeRegistration> {
    this.registered.push(url);
    return Promise.resolve(this.registration);
  }
  changeController(): void {
    this.dispatchEvent(new Event('controllerchange'));
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

function sw(opts: { controller?: boolean; waiting?: boolean } = {}) {
  const registration = new FakeRegistration();
  const container = new FakeContainer(registration);
  if (opts.controller === true) container.controller = new FakeWorker();
  const waiting = opts.waiting === true ? new FakeWorker() : null;
  if (waiting) {
    waiting.state = 'installed';
    registration.waiting = waiting;
  }
  const reload = vi.fn();
  const source = registerServiceWorker(container as unknown as ServiceWorkerContainer, reload);
  const ready = vi.fn();
  source.onReady(ready);
  return { registration, container, waiting, reload, source, ready };
}

describe('10.2 registerServiceWorker', () => {
  it('zaregistruje ./sw.js', async () => {
    const t = sw();
    await settle();
    expect(t.container.registered).toEqual(['./sw.js']);
  });

  it('čakajúci worker pri registrácii ohlási onReady', async () => {
    const t = sw({ controller: true, waiting: true });
    await settle();
    expect(t.ready).toHaveBeenCalledTimes(1);
  });

  it('prvá inštalácia (bez controller) sa neohlási', async () => {
    const t = sw({ controller: false });
    await settle();
    const worker = new FakeWorker();
    t.registration.found(worker);
    worker.setState('installed');
    await settle();
    expect(t.ready).not.toHaveBeenCalled();
  });

  it('nový worker v stave installed s controller sa ohlási', async () => {
    const t = sw({ controller: true });
    await settle();
    const worker = new FakeWorker();
    t.registration.found(worker);
    expect(t.ready).not.toHaveBeenCalled();
    worker.setState('installing');
    expect(t.ready).not.toHaveBeenCalled();
    worker.setState('installed');
    expect(t.ready).toHaveBeenCalledTimes(1);
  });

  it('apply pošle čakajúcemu workeru { type: SKIP_WAITING }', async () => {
    const t = sw({ controller: true, waiting: true });
    await settle();
    t.source.apply();
    expect(must(t.waiting).messages).toEqual([{ type: 'SKIP_WAITING' }]);
  });

  it('apply pošle SKIP_WAITING aj workeru, ktorý prešiel do installed až neskôr', async () => {
    const t = sw({ controller: true });
    await settle();
    const worker = new FakeWorker();
    t.registration.found(worker);
    worker.setState('installed');
    t.source.apply();
    expect(worker.messages).toEqual([{ type: 'SKIP_WAITING' }]);
  });

  it('reload sa pred apply nezavolá ani po controllerchange', async () => {
    const t = sw({ controller: true, waiting: true });
    await settle();
    t.container.changeController();
    expect(t.reload).not.toHaveBeenCalled();
  });

  it('reload sa po controllerchange po apply zavolá práve raz', async () => {
    const t = sw({ controller: true, waiting: true });
    await settle();
    expect(t.reload).not.toHaveBeenCalled();
    t.source.apply();
    expect(t.reload).not.toHaveBeenCalled();
    t.container.changeController();
    expect(t.reload).toHaveBeenCalledTimes(1);
    t.container.changeController();
    t.container.changeController();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  it('check volá registration.update()', async () => {
    const t = sw({ controller: true });
    await settle();
    t.source.check();
    await settle();
    expect(t.registration.updateCalls).toBe(1);
  });

  it('check zahodí chybu siete (bez výnimky a bez neodchytenej chyby)', async () => {
    const t = sw({ controller: true });
    t.registration.updateFails = true;
    await settle();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    expect(() => t.source.check()).not.toThrow();
    await settle();
    process.off('unhandledRejection', unhandled);
    expect(t.registration.updateCalls).toBe(1);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('onReady vráti odpojenie: odpojený poslucháč sa už nevolá', async () => {
    const t = sw({ controller: true });
    await settle();
    const extra = vi.fn();
    const off = t.source.onReady(extra);
    off();
    const worker = new FakeWorker();
    t.registration.found(worker);
    worker.setState('installed');
    expect(extra).not.toHaveBeenCalled();
    expect(t.ready).toHaveBeenCalledTimes(1);
  });
});

// ================================================================ detectPlatform

interface NavLike {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  standalone?: boolean;
}

function fakeWindow(nav: Partial<NavLike>, displayStandalone = false): { win: Window; queries: string[] } {
  const queries: string[] = [];
  const navigator: NavLike = { userAgent: '', platform: '', maxTouchPoints: 0, ...nav };
  const win = {
    navigator,
    matchMedia: (q: string) => {
      queries.push(q);
      return { matches: displayStandalone && q === '(display-mode: standalone)', media: q };
    },
  };
  return { win: win as unknown as Window, queries };
}

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1';
const IPOD_UA = 'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

describe('10.2 detectPlatform', () => {
  it('iPhone podľa userAgent: ios, nie standalone', () => {
    expect(detectPlatform(fakeWindow({ userAgent: IPHONE_UA, platform: 'iPhone', maxTouchPoints: 5 }).win)).toEqual({
      ios: true,
      standalone: false,
    });
  });

  it('iPad podľa userAgent', () => {
    expect(detectPlatform(fakeWindow({ userAgent: IPAD_UA, platform: 'iPad', maxTouchPoints: 5 }).win).ios).toBe(true);
  });

  it('iPod podľa userAgent', () => {
    expect(detectPlatform(fakeWindow({ userAgent: IPOD_UA, platform: 'iPod' }).win).ios).toBe(true);
  });

  it('iPad vydávajúci sa za Mac (MacIntel, maxTouchPoints 5): ios', () => {
    expect(detectPlatform(fakeWindow({ userAgent: MAC_UA, platform: 'MacIntel', maxTouchPoints: 5 }).win)).toEqual({
      ios: true,
      standalone: false,
    });
  });

  it('MacIntel s maxTouchPoints 2 (hranica > 1): ios', () => {
    expect(detectPlatform(fakeWindow({ userAgent: MAC_UA, platform: 'MacIntel', maxTouchPoints: 2 }).win).ios).toBe(true);
  });

  it('MacIntel s maxTouchPoints 1 (hranica): nie ios', () => {
    expect(detectPlatform(fakeWindow({ userAgent: MAC_UA, platform: 'MacIntel', maxTouchPoints: 1 }).win).ios).toBe(false);
  });

  it('desktop Mac (MacIntel, maxTouchPoints 0): nie ios', () => {
    expect(detectPlatform(fakeWindow({ userAgent: MAC_UA, platform: 'MacIntel', maxTouchPoints: 0 }).win)).toEqual({
      ios: false,
      standalone: false,
    });
  });

  it('dotyková platforma, ktorá nie je MacIntel (Android): nie ios', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
    expect(detectPlatform(fakeWindow({ userAgent: ua, platform: 'Linux armv8l', maxTouchPoints: 5 }).win).ios).toBe(false);
  });

  it('desktop Windows: nie ios, nie standalone', () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
    expect(detectPlatform(fakeWindow({ userAgent: ua, platform: 'Win32' }).win)).toEqual({ ios: false, standalone: false });
  });

  it('standalone cez matchMedia (display-mode: standalone)', () => {
    const f = fakeWindow({ userAgent: MAC_UA, platform: 'Linux x86_64' }, true);
    expect(detectPlatform(f.win).standalone).toBe(true);
    expect(f.queries).toContain('(display-mode: standalone)');
  });

  it('matchMedia nehlási standalone: standalone je false', () => {
    expect(detectPlatform(fakeWindow({ userAgent: MAC_UA }, false).win).standalone).toBe(false);
  });

  it('standalone cez navigator.standalone', () => {
    const p = detectPlatform(fakeWindow({ userAgent: IPHONE_UA, platform: 'iPhone', standalone: true }, false).win);
    expect(p).toEqual({ ios: true, standalone: true });
  });

  it('navigator.standalone = false: nie standalone', () => {
    expect(detectPlatform(fakeWindow({ userAgent: IPHONE_UA, platform: 'iPhone', standalone: false }).win).standalone).toBe(false);
  });
});

// ================================================================ mountApp: upozornenia a inštalácia

const DEC14 = new Date(2026, 11, 14, 10, 0);
const JAN5 = new Date(2027, 0, 5, 9, 0);
const DAY = 86_400_000;

const UPDATE_TEXT = 'Je pripravená nová verzia.';
const CHROME_TEXT = 'Pridaj si appku na plochu. Dáta budú lepšie chránené.';
const IOS_TEXT =
  'Pridaj si appku na plochu: Zdieľať → Pridať na plochu. Sprav to ako prvé, dáta zadané v Safari sa do appky na ploche neprenesú.';

interface TestBackend extends KeyValueBackend {
  text: string | null;
}

function testBackend(initial: AppState): TestBackend {
  const b: TestBackend = {
    name: 'memory',
    text: JSON.stringify(initial),
    read: () => Promise.resolve(b.text),
    write: (t) => {
      b.text = t;
      return Promise.resolve();
    },
  };
  return b;
}

interface FakePersistence extends Persistence {
  saveOk: boolean;
}

function fakePersistence(state: AppState, corrupt: Array<{ backend: string; text: string }> = []): FakePersistence {
  const p: FakePersistence = {
    saveOk: true,
    load: (): Promise<LoadResult> =>
      Promise.resolve({
        state,
        found: true,
        statuses: corrupt.length > 0 ? ['corrupt', 'ok'] : ['ok'],
        corruptTexts: corrupt,
        healed: false,
      }),
    save: (): Promise<SaveResult> => Promise.resolve(p.saveOk ? { ok: true, failed: [] } : { ok: false, failed: ['x'] }),
  };
  return p;
}

interface FakeUpdates extends UpdateSource {
  fire(): void;
  applyCalls: number;
  checkCalls: number;
}

function fakeUpdates(): FakeUpdates {
  const listeners = new Set<() => void>();
  let ready = false;
  const u: FakeUpdates = {
    applyCalls: 0,
    checkCalls: 0,
    onReady(listener) {
      listeners.add(listener);
      if (ready) listener();
      return () => {
        listeners.delete(listener);
      };
    },
    apply() {
      u.applyCalls += 1;
    },
    check() {
      u.checkCalls += 1;
    },
    fire() {
      ready = true;
      for (const l of [...listeners]) l();
    },
  };
  return u;
}

interface InstallEvent extends Event {
  prompt: ReturnType<typeof vi.fn>;
}

function installEvent(): InstallEvent {
  const ev = new Event('beforeinstallprompt', { cancelable: true }) as InstallEvent;
  ev.prompt = vi.fn(() => Promise.resolve());
  (ev as unknown as { userChoice: Promise<{ outcome: string }> }).userChoice = Promise.resolve({ outcome: 'accepted' });
  return ev;
}

interface BootOptions {
  state?: AppState;
  now?: Date;
  platform?: Platform;
  updates?: UpdateSource;
  local?: Partial<LocalSettings>;
  persistence?: Persistence;
  backend?: TestBackend;
  keepStorage?: boolean;
}

interface App {
  root: HTMLElement;
  handle: AppHandle;
  q(id: string): HTMLElement;
  maybe(id: string): HTMLElement | null;
  shown(id: string): boolean;
  flush(): Promise<void>;
  click(id: string): Promise<void>;
  local(): LocalSettings;
  /** Poradie zobrazených upozornení (banner-leftover ako banner-leftover:{mesiac}). */
  banners(): string[];
}

const apps: App[] = [];

async function boot(o: BootOptions = {}): Promise<App> {
  if (o.local) {
    window.localStorage.setItem('fm.local.v1', JSON.stringify({ ...defaultLocalSettings(), ...o.local }));
  }
  const state = o.state ?? p1State();
  const backend = o.backend ?? testBackend(state);
  const persistence = o.persistence ?? createPersistence([backend]);
  const root = document.createElement('div');
  document.body.append(root);
  let n = 0;
  const deps: Parameters<typeof mountApp>[1] = {
    now: () => o.now ?? DEC14,
    newId: () => `app-${++n}`,
    persistence,
    localStorage: window.localStorage,
    toastMs: 60000,
    storageManager: null,
    appVersion: '1.2.3',
    exportFile: () => Promise.resolve(true),
    ...(o.platform ? { platform: o.platform } : {}),
    ...(o.updates ? { updates: o.updates } : {}),
  };
  const handle = await mountApp(root, deps);
  const find = (id: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const shown = (id: string): boolean => {
    const el = find(id);
    return el !== null && el.closest('[hidden]') === null;
  };
  const app: App = {
    root,
    handle,
    q: (id) => must(find(id)),
    maybe: find,
    shown,
    flush: async () => {
      for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
      await handle.whenIdle();
    },
    click: async (id) => {
      must(find(id)).click();
      await app.flush();
    },
    local: () => loadLocal(window.localStorage),
    banners: () => {
      const all = [...root.querySelectorAll<HTMLElement>('[data-testid^="banner-"]')];
      const main = new Set([
        'banner-save-error',
        'banner-quarantine',
        'banner-update',
        'banner-leftover',
        'banner-backup',
        'banner-install',
      ]);
      return all
        .filter((el) => main.has(el.dataset.testid ?? '') && el.closest('[hidden]') === null)
        .map((el) => (el.dataset.testid === 'banner-leftover' ? `banner-leftover:${el.dataset.month}` : (el.dataset.testid ?? '')));
    },
  };
  apps.push(app);
  await app.flush();
  return app;
}

afterEach(async () => {
  for (const a of apps.splice(0)) {
    a.handle.destroy();
    a.root.remove();
  }
  vi.restoreAllMocks();
  delete (document as unknown as Record<string, unknown>)['visibilityState'];
  window.localStorage.clear();
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, '');
});

const text = (el: HTMLElement): string => el.textContent ?? '';

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** November (zaplatený) a december (nezaplatený, kópia šablóny): žiadne upozornenie na nezaplatené v decembri. */
function novDecState(): AppState {
  const ctx = makeCtx();
  let s = ensureMonth(emptyState(), '2026-11', ctx);
  s = addItem(s, '2026-11', input({ name: 'Nájom', amountCents: 50000, frequency: 1, isTemplate: true }), ctx);
  s = pay(s, 'Nájom', ctx);
  return ensureMonth(s, '2026-12', ctx);
}

/** November aj december nezaplatené; v januári 2027 sú oba v leftovers. */
function twoLeftoversState(): AppState {
  const ctx = makeCtx();
  let s = ensureMonth(emptyState(), '2026-11', ctx);
  s = addItem(s, '2026-11', input({ name: 'Nájom', amountCents: 50000, frequency: 1, isTemplate: true }), ctx);
  return ensureMonth(s, '2026-12', ctx);
}

const iosPlatform: Platform = { ios: true, standalone: false };
const standalonePlatform: Platform = { ios: true, standalone: true };
const oldBackup = (now: Date): Partial<LocalSettings> => ({
  lastExportAt: new Date(now.getTime() - 20 * DAY).toISOString(),
  changesSinceExport: 3,
});

describe('10.2 banner-update', () => {
  it('bez deps.updates sa banner-update neukáže', async () => {
    const a = await boot();
    expect(a.shown('banner-update')).toBe(false);
  });

  it('kým verzia nečaká, banner-update nie je', async () => {
    const a = await boot({ updates: fakeUpdates() });
    expect(a.shown('banner-update')).toBe(false);
  });

  it('keď updates ohlási čakajúcu verziu: banner-update s presným textom a tlačidlom Obnoviť', async () => {
    const u = fakeUpdates();
    const a = await boot({ updates: u });
    u.fire();
    await a.flush();
    expect(a.shown('banner-update')).toBe(true);
    expect(text(a.q('banner-update'))).toContain(UPDATE_TEXT);
    expect(a.q('banner-update-reload').tagName).toBe('BUTTON');
    expect(text(a.q('banner-update-reload'))).toBe('Obnoviť');
  });

  it('verzia čakala už pred mountApp: banner-update sa ukáže', async () => {
    const u = fakeUpdates();
    u.fire();
    const a = await boot({ updates: u });
    expect(a.shown('banner-update')).toBe(true);
  });

  it('banner-update-reload volá updates.apply()', async () => {
    const u = fakeUpdates();
    const a = await boot({ updates: u });
    u.fire();
    await a.flush();
    expect(u.applyCalls).toBe(0);
    await a.click('banner-update-reload');
    expect(u.applyCalls).toBe(1);
  });

  it('pri návrate do appky (visibilitychange, viditeľné) sa volá updates.check()', async () => {
    const u = fakeUpdates();
    const a = await boot({ updates: u });
    const before = u.checkCalls;
    setVisibility('visible');
    await a.flush();
    expect(u.checkCalls).toBe(before + 1);
  });

  it('visibilitychange na skryté updates.check() nevolá', async () => {
    const u = fakeUpdates();
    const a = await boot({ updates: u });
    const before = u.checkCalls;
    setVisibility('hidden');
    await a.flush();
    expect(u.checkCalls).toBe(before);
  });

  it('banner-update sa ukazuje pri každom mesiaci (predošlý aj náhľad)', async () => {
    const u = fakeUpdates();
    const a = await boot({ state: novDecState(), updates: u });
    u.fire();
    await a.flush();
    expect(a.shown('banner-update')).toBe(true);
    await a.click('month-prev');
    expect(text(a.q('month-label'))).toContain('November');
    expect(a.shown('banner-update')).toBe(true);
    await a.click('month-next');
    await a.click('month-next');
    expect(a.shown('banner-preview')).toBe(true);
    expect(a.shown('banner-update')).toBe(true);
  });

  it('pri otvorenom formulári je banner-update skrytý, po zatvorení sa vráti', async () => {
    const u = fakeUpdates();
    const a = await boot({ updates: u });
    u.fire();
    await a.flush();
    expect(a.shown('banner-update')).toBe(true);
    await a.click('action-button');
    expect(a.shown('banner-update')).toBe(false);
    await a.click('editor-cancel');
    expect(a.shown('banner-update')).toBe(true);
  });

  it('po destroy sa updates.check() už nevolá', async () => {
    const u = fakeUpdates();
    const a = await boot({ updates: u });
    a.handle.destroy();
    const before = u.checkCalls;
    setVisibility('visible');
    expect(u.checkCalls).toBe(before);
  });
});

describe('10.3 inštalácia: Chrome a Android', () => {
  it('bez udalosti beforeinstallprompt nie je banner-install ani menu-install', async () => {
    const a = await boot();
    expect(a.shown('banner-install')).toBe(false);
    await a.click('menu-open');
    expect(a.shown('menu-install')).toBe(false);
  });

  it('beforeinstallprompt: appka zavolá preventDefault() a ukáže banner-install s presným textom', async () => {
    const a = await boot();
    const ev = installEvent();
    window.dispatchEvent(ev);
    await a.flush();
    expect(ev.defaultPrevented).toBe(true);
    expect(a.shown('banner-install')).toBe(true);
    expect(text(a.q('banner-install'))).toContain(CHROME_TEXT);
    expect(a.shown('banner-install-go')).toBe(true);
    expect(text(a.q('banner-install-go'))).toBe('Nainštalovať');
  });

  it('banner-install-go volá prompt() odloženej udalosti práve raz a upozornenie zmizne', async () => {
    const a = await boot();
    const ev = installEvent();
    window.dispatchEvent(ev);
    await a.flush();
    await a.click('banner-install-go');
    expect(ev.prompt).toHaveBeenCalledTimes(1);
    expect(a.shown('banner-install')).toBe(false);
  });

  it('po použití udalosti zmizne aj menu-install (udalosť sa dá použiť iba raz)', async () => {
    const a = await boot();
    window.dispatchEvent(installEvent());
    await a.flush();
    await a.click('banner-install-go');
    await a.click('menu-open');
    expect(a.shown('menu-install')).toBe(false);
  });

  it('banner-install zmizne aj po udalosti appinstalled', async () => {
    const a = await boot();
    window.dispatchEvent(installEvent());
    await a.flush();
    expect(a.shown('banner-install')).toBe(true);
    window.dispatchEvent(new Event('appinstalled'));
    await a.flush();
    expect(a.shown('banner-install')).toBe(false);
  });

  it('po appinstalled nie je ani menu-install', async () => {
    const a = await boot();
    window.dispatchEvent(installEvent());
    await a.flush();
    window.dispatchEvent(new Event('appinstalled'));
    await a.flush();
    await a.click('menu-open');
    expect(a.shown('menu-install')).toBe(false);
  });

  it('menu-install je viditeľné s odloženou udalosťou, s textom a volá prompt()', async () => {
    const a = await boot();
    const ev = installEvent();
    window.dispatchEvent(ev);
    await a.flush();
    await a.click('menu-open');
    expect(a.shown('menu-install')).toBe(true);
    expect(text(a.q('menu-install'))).toBe('Nainštalovať na plochu');
    await a.click('menu-install');
    expect(ev.prompt).toHaveBeenCalledTimes(1);
  });

  it('menu-install-hint má pre Chrome rovnaký text ako upozornenie', async () => {
    const a = await boot();
    window.dispatchEvent(installEvent());
    await a.flush();
    await a.click('menu-open');
    expect(a.shown('menu-install-hint')).toBe(true);
    expect(text(a.q('menu-install-hint'))).toBe(CHROME_TEXT);
  });

  it('banner-install-dismiss: aria-label, nastaví installHintDismissed a upozornenie zmizne', async () => {
    const a = await boot();
    window.dispatchEvent(installEvent());
    await a.flush();
    expect(a.q('banner-install-dismiss').getAttribute('aria-label')).toBe('Skryť upozornenie');
    expect(a.local().installHintDismissed).toBe(false);
    await a.click('banner-install-dismiss');
    expect(a.local().installHintDismissed).toBe(true);
    expect(a.shown('banner-install')).toBe(false);
  });

  it('po banner-install-dismiss ostáva menu-install-hint aj menu-install', async () => {
    const a = await boot();
    const ev = installEvent();
    window.dispatchEvent(ev);
    await a.flush();
    await a.click('banner-install-dismiss');
    await a.click('menu-open');
    expect(a.shown('menu-install-hint')).toBe(true);
    expect(text(a.q('menu-install-hint'))).toBe(CHROME_TEXT);
    expect(a.shown('menu-install')).toBe(true);
  });

  it('banner-install sa neukáže, ak je už installHintDismissed', async () => {
    const a = await boot({ local: { installHintDismissed: true } });
    window.dispatchEvent(installEvent());
    await a.flush();
    expect(a.shown('banner-install')).toBe(false);
  });
});

describe('10.3 inštalácia: iPhone a iPad', () => {
  it('banner-install s presným textom a bez banner-install-go', async () => {
    const a = await boot({ platform: iosPlatform });
    expect(a.shown('banner-install')).toBe(true);
    expect(text(a.q('banner-install'))).toContain(IOS_TEXT);
    expect(a.shown('banner-install-go')).toBe(false);
  });

  it('platform.ios = false a bez udalosti: žiadny banner-install', async () => {
    const a = await boot({ platform: { ios: false, standalone: false } });
    expect(a.shown('banner-install')).toBe(false);
  });

  it('banner-install-dismiss nastaví installHintDismissed', async () => {
    const a = await boot({ platform: iosPlatform });
    expect(a.q('banner-install-dismiss').getAttribute('aria-label')).toBe('Skryť upozornenie');
    await a.click('banner-install-dismiss');
    expect(a.local().installHintDismissed).toBe(true);
    expect(a.shown('banner-install')).toBe(false);
  });

  it('po novom mountApp sa skryté upozornenie neukáže', async () => {
    const backend = testBackend(p1State());
    const first = await boot({ platform: iosPlatform, backend });
    await first.click('banner-install-dismiss');
    first.handle.destroy();
    first.root.remove();
    const second = await boot({ platform: iosPlatform, backend });
    expect(second.shown('banner-install')).toBe(false);
  });

  it('menu-install-hint ostáva v menu aj po zavretí upozornenia, má text pre iOS', async () => {
    const a = await boot({ platform: iosPlatform });
    await a.click('banner-install-dismiss');
    await a.click('menu-open');
    expect(a.shown('menu-install-hint')).toBe(true);
    expect(text(a.q('menu-install-hint'))).toBe(IOS_TEXT);
  });

  it('menu-install-hint je v menu aj po novom mountApp so skrytým upozornením', async () => {
    const backend = testBackend(p1State());
    const first = await boot({ platform: iosPlatform, backend });
    await first.click('banner-install-dismiss');
    first.handle.destroy();
    first.root.remove();
    const second = await boot({ platform: iosPlatform, backend });
    await second.click('menu-open');
    expect(second.shown('menu-install-hint')).toBe(true);
  });

  it('menu-install nie je viditeľné bez odloženej udalosti', async () => {
    const a = await boot({ platform: iosPlatform });
    await a.click('menu-open');
    expect(a.shown('menu-install')).toBe(false);
  });
});

describe('10.3 režim z plochy (standalone)', () => {
  it('iOS standalone: nie je banner-install, menu-install-hint ani menu-install', async () => {
    const a = await boot({ platform: standalonePlatform });
    expect(a.shown('banner-install')).toBe(false);
    await a.click('menu-open');
    expect(a.shown('menu-install-hint')).toBe(false);
    expect(a.shown('menu-install')).toBe(false);
  });

  it('standalone aj s odloženou udalosťou beforeinstallprompt: nič z toho sa neukáže', async () => {
    const a = await boot({ platform: { ios: false, standalone: true } });
    window.dispatchEvent(installEvent());
    await a.flush();
    expect(a.shown('banner-install')).toBe(false);
    await a.click('menu-open');
    expect(a.shown('menu-install-hint')).toBe(false);
    expect(a.shown('menu-install')).toBe(false);
  });
});

describe('10.3 banner-install iba pri aktuálnom mesiaci', () => {
  it('v predošlom mesiaci a v náhľade sa neukáže, v aktuálnom áno', async () => {
    const a = await boot({ state: novDecState(), platform: iosPlatform });
    expect(a.shown('banner-install')).toBe(true);
    await a.click('month-prev');
    expect(a.shown('banner-install')).toBe(false);
    await a.click('month-next');
    expect(a.shown('banner-install')).toBe(true);
    await a.click('month-next');
    expect(a.shown('banner-preview')).toBe(true);
    expect(a.shown('banner-install')).toBe(false);
  });

  it('banner-install s Chrome udalosťou sa v inom mesiaci neukáže', async () => {
    const a = await boot({ state: novDecState() });
    window.dispatchEvent(installEvent());
    await a.flush();
    await a.click('month-prev');
    expect(a.shown('banner-install')).toBe(false);
  });

  it('menu-install-hint sa ukazuje aj v inom ako aktuálnom mesiaci', async () => {
    const a = await boot({ state: novDecState(), platform: iosPlatform });
    await a.click('month-prev');
    await a.click('menu-open');
    expect(a.shown('menu-install-hint')).toBe(true);
  });
});

describe('9.0 poradie a limit dvoch upozornení', () => {
  it('banner-update a banner-install spolu: poradie update, install', async () => {
    const u = fakeUpdates();
    const a = await boot({ platform: iosPlatform, updates: u });
    u.fire();
    await a.flush();
    expect(a.banners()).toEqual(['banner-update', 'banner-install']);
  });

  it('banner-backup a banner-install spolu: poradie backup, install', async () => {
    const a = await boot({ platform: iosPlatform, local: oldBackup(DEC14) });
    expect(a.banners()).toEqual(['banner-backup', 'banner-install']);
  });

  it('update + backup + install: najviac dve, update a backup; install čaká', async () => {
    const u = fakeUpdates();
    const a = await boot({ platform: iosPlatform, updates: u, local: oldBackup(DEC14) });
    u.fire();
    await a.flush();
    expect(a.banners()).toEqual(['banner-update', 'banner-backup']);
  });

  it('keď sa backup odloží (Neskôr), miesto dostane install', async () => {
    const a = await boot({ platform: iosPlatform, local: oldBackup(DEC14) });
    expect(a.banners()).toEqual(['banner-backup', 'banner-install']);
    const u = fakeUpdates();
    const b = await boot({ platform: iosPlatform, updates: u, local: oldBackup(DEC14) });
    u.fire();
    await b.flush();
    expect(b.banners()).toEqual(['banner-update', 'banner-backup']);
    await b.click('banner-backup-later');
    expect(b.banners()).toEqual(['banner-update', 'banner-install']);
  });

  it('leftover pred backup a install: leftover, backup; install čaká', async () => {
    const a = await boot({ now: JAN5, platform: iosPlatform, local: oldBackup(JAN5) });
    expect(a.banners()).toEqual(['banner-leftover:2026-12', 'banner-backup']);
  });

  it('po skrytí leftover sa miesto uvoľní: backup, install', async () => {
    const a = await boot({ now: JAN5, platform: iosPlatform, local: oldBackup(JAN5) });
    await a.click('banner-leftover-dismiss');
    expect(a.banners()).toEqual(['banner-backup', 'banner-install']);
  });

  it('update pred leftover: update, leftover; backup a install čakajú', async () => {
    const u = fakeUpdates();
    const a = await boot({ now: JAN5, platform: iosPlatform, updates: u, local: oldBackup(JAN5) });
    u.fire();
    await a.flush();
    expect(a.banners()).toEqual(['banner-update', 'banner-leftover:2026-12']);
  });

  it('dva leftovers (najnovší mesiac prvý) vyplnia limit: backup a install čakajú', async () => {
    const a = await boot({ state: twoLeftoversState(), now: JAN5, platform: iosPlatform, local: oldBackup(JAN5) });
    expect(a.banners()).toEqual(['banner-leftover:2026-12', 'banner-leftover:2026-11']);
  });

  it('update + dva leftovers: update, najnovší leftover; starší čaká', async () => {
    const u = fakeUpdates();
    const a = await boot({ state: twoLeftoversState(), now: JAN5, updates: u });
    u.fire();
    await a.flush();
    expect(a.banners()).toEqual(['banner-update', 'banner-leftover:2026-12']);
  });

  it('save-error + quarantine + update: save-error, quarantine; update čaká', async () => {
    const p = fakePersistence(p1State(), [{ backend: 'memory', text: 'ZLE' }]);
    p.saveOk = false;
    const u = fakeUpdates();
    const a = await boot({ persistence: p, updates: u });
    u.fire();
    await a.flush();
    expect(a.banners()).toEqual(['banner-quarantine', 'banner-update']);
    const pay1 = must(
      [...a.root.querySelectorAll<HTMLButtonElement>('[data-testid="item-pay"]')].find((b) => !b.disabled),
    );
    pay1.click();
    await a.flush();
    expect(a.banners()).toEqual(['banner-save-error', 'banner-quarantine']);
  });

  it('quarantine + update + install: quarantine, update; install čaká', async () => {
    const p = fakePersistence(p1State(), [{ backend: 'memory', text: 'ZLE' }]);
    const u = fakeUpdates();
    const a = await boot({ persistence: p, updates: u, platform: iosPlatform });
    u.fire();
    await a.flush();
    expect(a.banners()).toEqual(['banner-quarantine', 'banner-update']);
  });

  it('banner-preview sa do limitu nepočíta: preview + dve ďalšie upozornenia', async () => {
    const p = fakePersistence(p1State(), [{ backend: 'memory', text: 'ZLE' }]);
    const u = fakeUpdates();
    const a = await boot({ persistence: p, updates: u });
    u.fire();
    await a.flush();
    await a.click('month-next');
    expect(a.shown('banner-preview')).toBe(true);
    expect(a.banners()).toEqual(['banner-quarantine', 'banner-update']);
  });

  it('pri otvorenom formulári sú upozornenia skryté (update, install, backup)', async () => {
    const u = fakeUpdates();
    const a = await boot({ platform: iosPlatform, updates: u, local: oldBackup(DEC14) });
    u.fire();
    await a.flush();
    expect(a.banners().length).toBe(2);
    await a.click('action-button');
    expect(a.banners()).toEqual([]);
  });
});

// ================================================================ manifest a ikony

interface ManifestIcon {
  src: string;
  sizes: string;
  type?: string;
  purpose?: string;
}

const PUBLIC_DIR = join(process.cwd(), 'public');
const manifest = JSON.parse(readFileSync(join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8')) as Record<string, unknown>;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngSize(file: string): { w: number; h: number; colorType: number } {
  const buf = readFileSync(join(PUBLIC_DIR, file));
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), colorType: buf.readUInt8(25) };
}

describe('10.1 manifest a ikony', () => {
  it('name a short_name sú Výdavky', () => {
    expect(manifest['name']).toBe('Výdavky');
    expect(manifest['short_name']).toBe('Výdavky');
  });

  it('lang je sk', () => {
    expect(manifest['lang']).toBe('sk');
  });

  it('id, start_url a scope sú ./', () => {
    expect(manifest['id']).toBe('./');
    expect(manifest['start_url']).toBe('./');
    expect(manifest['scope']).toBe('./');
  });

  it('display je standalone', () => {
    expect(manifest['display']).toBe('standalone');
  });

  it('background_color a theme_color sú platné farby', () => {
    expect(manifest['background_color']).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(manifest['theme_color']).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it('background_color a theme_color zodpovedajú svetlému režimu (--bg v style.css)', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'app', 'style.css'), 'utf8');
    const m = /--bg:\s*(#[0-9a-fA-F]{6})/.exec(css);
    expect(m).not.toBeNull();
    expect(String(manifest['background_color']).toLowerCase()).toBe(must(m)[1]?.toLowerCase());
    expect(String(manifest['theme_color']).toLowerCase()).toBe(must(m)[1]?.toLowerCase());
  });

  const icons = (manifest['icons'] ?? []) as ManifestIcon[];

  it('ikony: 192 any, 512 any a 512 maskable', () => {
    const has = (sizes: string, purpose: string) =>
      icons.some((i) => i.sizes === sizes && i.purpose === purpose);
    expect(has('192x192', 'any')).toBe(true);
    expect(has('512x512', 'any')).toBe(true);
    expect(has('512x512', 'maskable')).toBe(true);
  });

  it('ikony majú type image/png', () => {
    expect(icons.length).toBeGreaterThanOrEqual(3);
    for (const i of icons) expect(i.type, i.src).toBe('image/png');
  });

  it('každý súbor ikony z manifestu existuje v public/ a začína podpisom PNG', () => {
    for (const i of icons) {
      const buf = readFileSync(join(PUBLIC_DIR, i.src));
      expect(buf.subarray(0, 8).equals(PNG_SIGNATURE), i.src).toBe(true);
    }
  });

  it('rozmery PNG zodpovedajú deklarovaným sizes', () => {
    for (const i of icons) {
      const [w, h] = i.sizes.split('x').map(Number);
      const real = pngSize(i.src);
      expect(real.w, i.src).toBe(w);
      expect(real.h, i.src).toBe(h);
    }
  });

  it.each(['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'])(
    '%s existuje a začína podpisom PNG',
    (file) => {
      expect(readFileSync(join(PUBLIC_DIR, file)).subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    },
  );

  it('apple-touch-icon.png má 180 × 180 a bez priehľadnosti (typ farby bez alfa kanála)', () => {
    const s = pngSize('icons/apple-touch-icon.png');
    expect(s.w).toBe(180);
    expect(s.h).toBe(180);
    // 2 = RGB, 0 = sivá, 3 = paleta (bez tRNS sa neráta); 4 a 6 majú alfa kanál
    expect([4, 6]).not.toContain(s.colorType);
  });
});

describe('10.1 index.html', () => {
  const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');

  it('odkazuje na manifest', () => {
    expect(html).toMatch(/<link[^>]+rel="manifest"/);
  });

  it('má apple-touch-icon', () => {
    expect(html).toMatch(/<link[^>]+rel="apple-touch-icon"/);
  });

  it('má theme-color pre svetlý aj tmavý režim', () => {
    expect(html).toMatch(/<meta[^>]+name="theme-color"[^>]+prefers-color-scheme:\s*light/);
    expect(html).toMatch(/<meta[^>]+name="theme-color"[^>]+prefers-color-scheme:\s*dark/);
  });

  it('má apple-mobile-web-app-capable, mobile-web-app-capable a apple-mobile-web-app-title', () => {
    expect(html).toMatch(/<meta[^>]+name="apple-mobile-web-app-capable"/);
    expect(html).toMatch(/<meta[^>]+name="mobile-web-app-capable"/);
    expect(html).toMatch(/<meta[^>]+name="apple-mobile-web-app-title"/);
  });
});
