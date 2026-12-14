import { describe, expect, it } from 'vitest';
import { renderServiceWorker } from '../../scripts/sw-template.mjs';

// ---------------------------------------------------------------- pomôcky

const ORIGIN = 'https://example.test';
const FILES = ['index.html', 'assets/app.js', 'assets/app.css', 'manifest.webmanifest'];

interface FakeEvent {
  request?: FakeRequest;
  data?: unknown;
  waitUntil: (p: Promise<unknown>) => void;
  respondWith: (p: Promise<unknown> | unknown) => void;
}

interface FakeRequest {
  url: string;
  method: string;
  mode: string;
}

interface FakeResponse {
  ok: boolean;
  body: string;
}

type Handler = (event: FakeEvent) => void;

interface Sandbox {
  handlers: Map<string, Handler[]>;
  caches: Map<string, Map<string, FakeResponse>>;
  fetchCalls: Array<{ url: string; cache: string | undefined }>;
  skipWaitingCalls: number;
  claimCalls: number;
  deleted: string[];
  failUrls: Set<string>;
  install(): Promise<void>;
  activate(): Promise<void>;
  /** Vráti null, ak respondWith nebolo zavolané. */
  fetchEvent(request: FakeRequest): Promise<{ responded: boolean; response: unknown }>;
  message(data: unknown): void;
}

function keyOf(input: string | FakeRequest): string {
  const raw = typeof input === 'string' ? input : input.url;
  return new URL(raw, `${ORIGIN}/`).href;
}

function setup(text: string, initialCaches: Record<string, string[]> = {}): Sandbox {
  const sb: Sandbox = {
    handlers: new Map(),
    caches: new Map(),
    fetchCalls: [],
    skipWaitingCalls: 0,
    claimCalls: 0,
    deleted: [],
    failUrls: new Set(),
    install: () => dispatchWait('install'),
    activate: () => dispatchWait('activate'),
    fetchEvent: async (request) => {
      let responded = false;
      let response: unknown = undefined;
      const event: FakeEvent = {
        request,
        waitUntil: () => undefined,
        respondWith: (p) => {
          responded = true;
          response = p;
        },
      };
      for (const h of sb.handlers.get('fetch') ?? []) h(event);
      return { responded, response: responded ? await response : undefined };
    },
    message: (data) => {
      const event: FakeEvent = { data, waitUntil: () => undefined, respondWith: () => undefined };
      for (const h of sb.handlers.get('message') ?? []) h(event);
    },
  };
  for (const [name, keys] of Object.entries(initialCaches)) {
    sb.caches.set(name, new Map(keys.map((k) => [keyOf(k), { ok: true, body: `old:${k}` }])));
  }

  async function dispatchWait(type: string): Promise<void> {
    const waits: Array<Promise<unknown>> = [];
    const event: FakeEvent = {
      waitUntil: (p) => {
        waits.push(p);
      },
      respondWith: () => undefined,
    };
    for (const h of sb.handlers.get(type) ?? []) h(event);
    await Promise.all(waits);
  }

  const fakeSelf = {
    addEventListener: (type: string, handler: Handler) => {
      const list = sb.handlers.get(type) ?? [];
      list.push(handler);
      sb.handlers.set(type, list);
    },
    skipWaiting: () => {
      sb.skipWaitingCalls += 1;
      return Promise.resolve();
    },
    clients: {
      claim: () => {
        sb.claimCalls += 1;
        return Promise.resolve();
      },
    },
    location: { origin: ORIGIN },
  };

  const fakeCaches = {
    open: (name: string) => {
      let store = sb.caches.get(name);
      if (store === undefined) {
        store = new Map();
        sb.caches.set(name, store);
      }
      const own = store;
      return Promise.resolve({
        put: (req: string | FakeRequest, res: FakeResponse) => {
          own.set(keyOf(req), res);
          return Promise.resolve();
        },
        match: (req: string | FakeRequest) => Promise.resolve(own.get(keyOf(req))),
        add: () => Promise.reject(new Error('add nie je podporované')),
        addAll: (reqs: Array<string | FakeRequest>) => {
          for (const r of reqs) {
            sb.fetchCalls.push({ url: keyOf(r), cache: undefined });
            own.set(keyOf(r), { ok: true, body: `net:${keyOf(r)}` });
          }
          return Promise.resolve();
        },
      });
    },
    keys: () => Promise.resolve([...sb.caches.keys()]),
    delete: (name: string) => {
      sb.deleted.push(name);
      return Promise.resolve(sb.caches.delete(name));
    },
    match: () => Promise.resolve(undefined),
  };

  const fakeFetch = (input: string | FakeRequest, init?: { cache?: string }) => {
    const url = keyOf(input);
    const cache = init?.cache ?? (typeof input === 'string' ? undefined : (input as { cache?: string }).cache);
    sb.fetchCalls.push({ url, cache });
    if (sb.failUrls.has(url)) return Promise.resolve({ ok: false, body: 'fail' });
    return Promise.resolve({ ok: true, body: `net:${url}` });
  };

  new Function('self', 'caches', 'fetch', text)(fakeSelf, fakeCaches, fakeFetch);
  return sb;
}

const nav = (path = '/'): FakeRequest => ({ url: `${ORIGIN}${path}`, method: 'GET', mode: 'navigate' });
const get = (path: string): FakeRequest => ({ url: `${ORIGIN}${path}`, method: 'GET', mode: 'cors' });

function cacheOf(sb: Sandbox, id: string): Map<string, FakeResponse> {
  const c = sb.caches.get(`fm-cache-${id}`);
  if (c === undefined) throw new Error(`cache fm-cache-${id} neexistuje`);
  return c;
}

// ---------------------------------------------------------------- testy

describe('10.2 renderServiceWorker: text', () => {
  it('rovnaké vstupy dajú rovnaký text', () => {
    expect(renderServiceWorker(FILES, 'abc')).toBe(renderServiceWorker([...FILES], 'abc'));
  });

  it('iný buildId dá iný text', () => {
    expect(renderServiceWorker(FILES, 'abc')).not.toBe(renderServiceWorker(FILES, 'abd'));
  });

  it('nepoužíva import', () => {
    const text = renderServiceWorker(FILES, 'abc');
    expect(text).not.toMatch(/^\s*import\s/m);
    expect(text).not.toMatch(/\bimport\s*\(/);
    expect(text).not.toMatch(/\bimportScripts\b/);
  });

  it('nesiaha na indexedDB ani localStorage', () => {
    const text = renderServiceWorker(FILES, 'abc');
    expect(text).not.toContain('indexedDB');
    expect(text).not.toContain('localStorage');
  });

  it('dá sa spustiť iba s self, caches a fetch', () => {
    expect(() => setup(renderServiceWorker(FILES, 'abc'))).not.toThrow();
  });

  it('zaregistruje obsluhu install, activate, fetch a message', () => {
    const sb = setup(renderServiceWorker(FILES, 'abc'));
    for (const type of ['install', 'activate', 'fetch', 'message']) {
      expect(sb.handlers.get(type)?.length ?? 0, type).toBeGreaterThan(0);
    }
  });
});

describe('10.2 service worker: install', () => {
  it('uloží všetky súbory zo zoznamu aj ./ do cache fm-cache-{buildId}', async () => {
    const sb = setup(renderServiceWorker(FILES, 'b1'));
    await sb.install();
    expect([...sb.caches.keys()]).toEqual(['fm-cache-b1']);
    const keys = [...cacheOf(sb, 'b1').keys()].sort();
    const expected = [...FILES, './'].map(keyOf).sort();
    expect(keys).toEqual(expected);
  });

  it('nevolá skipWaiting()', async () => {
    const sb = setup(renderServiceWorker(FILES, 'b1'));
    await sb.install();
    expect(sb.skipWaitingCalls).toBe(0);
  });

  it('požiadavky pri inštalácii majú cache: reload', async () => {
    const sb = setup(renderServiceWorker(FILES, 'b1'));
    await sb.install();
    expect(sb.fetchCalls.length).toBeGreaterThanOrEqual(FILES.length + 1);
    for (const c of sb.fetchCalls) expect(c.cache, c.url).toBe('reload');
  });

  it('prázdny zoznam súborov: uloží sa iba ./', async () => {
    const sb = setup(renderServiceWorker([], 'b0'));
    await sb.install();
    expect([...cacheOf(sb, 'b0').keys()]).toEqual([keyOf('./')]);
  });

  it('názov cache vychádza z buildId', async () => {
    const sb = setup(renderServiceWorker(FILES, 'deadbeef0123'));
    await sb.install();
    expect([...sb.caches.keys()]).toEqual(['fm-cache-deadbeef0123']);
  });
});

describe('10.2 service worker: activate', () => {
  it('zmaže iba staré cache s predponou fm-cache-, iné nechá', async () => {
    const sb = setup(renderServiceWorker(FILES, 'new'), {
      'fm-cache-old1': ['index.html'],
      'fm-cache-old2': ['index.html'],
      'iná-cache': ['index.html'],
      'workbox-x': ['index.html'],
    });
    await sb.install();
    await sb.activate();
    const names = [...sb.caches.keys()].sort();
    expect(names).toEqual(['fm-cache-new', 'iná-cache', 'workbox-x'].sort());
    expect(sb.deleted.sort()).toEqual(['fm-cache-old1', 'fm-cache-old2']);
  });

  it('aktuálnu cache nezmaže', async () => {
    const sb = setup(renderServiceWorker(FILES, 'cur'), { 'fm-cache-cur': ['index.html'] });
    await sb.activate();
    expect(sb.caches.has('fm-cache-cur')).toBe(true);
    expect(sb.deleted).toEqual([]);
  });

  it('zavolá clients.claim()', async () => {
    const sb = setup(renderServiceWorker(FILES, 'new'));
    await sb.activate();
    expect(sb.claimCalls).toBe(1);
  });

  it('nevolá skipWaiting()', async () => {
    const sb = setup(renderServiceWorker(FILES, 'new'));
    await sb.activate();
    expect(sb.skipWaitingCalls).toBe(0);
  });
});

describe('10.2 service worker: fetch', () => {
  async function ready(): Promise<Sandbox> {
    const sb = setup(renderServiceWorker(FILES, 'b1'));
    await sb.install();
    await sb.activate();
    sb.fetchCalls.length = 0;
    return sb;
  }

  it('navigácia dostane index.html z cache', async () => {
    const sb = await ready();
    const r = await sb.fetchEvent(nav('/'));
    expect(r.responded).toBe(true);
    expect(r.response).toBe(cacheOf(sb, 'b1').get(keyOf('index.html')));
    expect(sb.fetchCalls).toEqual([]);
  });

  it('navigácia na inú cestu na rovnakom pôvode tiež dostane index.html', async () => {
    const sb = await ready();
    const r = await sb.fetchEvent(nav('/nieco/ine'));
    expect(r.response).toBe(cacheOf(sb, 'b1').get(keyOf('index.html')));
  });

  it('súbor zo zoznamu ide z cache', async () => {
    const sb = await ready();
    const r = await sb.fetchEvent(get('/assets/app.js'));
    expect(r.responded).toBe(true);
    expect(r.response).toBe(cacheOf(sb, 'b1').get(keyOf('assets/app.js')));
    expect(sb.fetchCalls).toEqual([]);
  });

  it('neznámy súbor ide na sieť', async () => {
    const sb = await ready();
    const r = await sb.fetchEvent(get('/assets/neznamy.js'));
    expect(r.responded).toBe(true);
    expect(sb.fetchCalls.map((c) => c.url)).toEqual([keyOf('/assets/neznamy.js')]);
    expect((r.response as FakeResponse).body).toBe(`net:${keyOf('/assets/neznamy.js')}`);
  });

  it('neznámy súbor sa za behu nedoplní do cache', async () => {
    const sb = await ready();
    const before = cacheOf(sb, 'b1').size;
    await sb.fetchEvent(get('/assets/neznamy.js'));
    expect(cacheOf(sb, 'b1').size).toBe(before);
    expect(cacheOf(sb, 'b1').has(keyOf('/assets/neznamy.js'))).toBe(false);
  });

  it('POST sa neobslúži (respondWith sa nezavolá)', async () => {
    const sb = await ready();
    const r = await sb.fetchEvent({ url: `${ORIGIN}/assets/app.js`, method: 'POST', mode: 'cors' });
    expect(r.responded).toBe(false);
  });

  it('POST navigácia sa neobslúži', async () => {
    const sb = await ready();
    const r = await sb.fetchEvent({ url: `${ORIGIN}/`, method: 'POST', mode: 'navigate' });
    expect(r.responded).toBe(false);
  });

  it('iný pôvod sa neobslúži (respondWith sa nezavolá)', async () => {
    const sb = await ready();
    const r = await sb.fetchEvent({ url: 'https://cudzi.test/assets/app.js', method: 'GET', mode: 'cors' });
    expect(r.responded).toBe(false);
  });

  it('iný pôvod s rovnakou cestou ako súbor zo zoznamu sa neobslúži', async () => {
    const sb = await ready();
    const r = await sb.fetchEvent({ url: 'https://cudzi.test/index.html', method: 'GET', mode: 'navigate' });
    expect(r.responded).toBe(false);
  });

  it('pôvod, ktorý iba začína rovnako (example.test.evil), sa neobslúži', async () => {
    const sb = await ready();
    const r = await sb.fetchEvent({ url: `${ORIGIN}.evil/assets/app.js`, method: 'GET', mode: 'cors' });
    expect(r.responded).toBe(false);
  });
});

describe('10.2 service worker: message', () => {
  it('{ type: SKIP_WAITING } volá skipWaiting()', () => {
    const sb = setup(renderServiceWorker(FILES, 'b1'));
    sb.message({ type: 'SKIP_WAITING' });
    expect(sb.skipWaitingCalls).toBe(1);
  });

  it('iná správa skipWaiting() nevolá', () => {
    const sb = setup(renderServiceWorker(FILES, 'b1'));
    sb.message({ type: 'NIECO_INE' });
    sb.message({});
    sb.message('SKIP_WAITING');
    sb.message(null);
    expect(sb.skipWaitingCalls).toBe(0);
  });
});
