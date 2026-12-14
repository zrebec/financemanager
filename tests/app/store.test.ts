import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/app/store';
import { emptyState } from '../../src/core/index';
import type { AppState } from '../../src/core/index';
import type { Persistence, SaveResult } from '../../src/storage/index';
import { stateWithRev } from '../storage/helpers';

interface FakePersistence extends Persistence {
  saved: AppState[];
  release(): void;
}

/** Falošné úložisko; pri `manual` sa uloženie dokončí až po release(). */
function fakePersistence(options: { manual?: boolean; result?: SaveResult } = {}): FakePersistence {
  const saved: AppState[] = [];
  const waiting: Array<() => void> = [];
  return {
    saved,
    release: () => {
      for (const w of waiting.splice(0)) w();
    },
    load: () => Promise.reject(new Error('nepoužité')),
    save(state) {
      saved.push(state);
      const result = options.result ?? { ok: true, failed: [] };
      if (!options.manual) return Promise.resolve(result);
      return new Promise((resolve) => waiting.push(() => resolve(result)));
    },
  };
}

const bump = (s: AppState): AppState => ({ ...s, items: [...s.items] });

describe('store: základ', () => {
  it('getState vráti počiatočný stav', () => {
    const s = stateWithRev(3);
    expect(createStore(s, fakePersistence()).getState()).toBe(s);
  });
});

describe('store: dispatch', () => {
  it('rovnaký objekt: nič sa nedeje (stav, uloženie, odberatelia)', () => {
    const p = fakePersistence();
    const s = stateWithRev(2);
    const store = createStore(s, p);
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.dispatch((x) => x);
    expect(store.getState()).toBe(s);
    expect(p.saved).toEqual([]);
    expect(calls).toBe(0);
  });

  it('iný objekt: rev = aktuálny rev + 1', () => {
    const store = createStore(stateWithRev(5), fakePersistence());
    store.dispatch(bump);
    expect(store.getState().rev).toBe(6);
    store.dispatch(bump);
    expect(store.getState().rev).toBe(7);
  });

  it('rev z transition sa ignoruje, platí aktuálny + 1', () => {
    const store = createStore(stateWithRev(5), fakePersistence());
    store.dispatch((s) => ({ ...s, rev: 100 }));
    expect(store.getState().rev).toBe(6);
    store.dispatch((s) => ({ ...s, rev: 0 }));
    expect(store.getState().rev).toBe(7);
  });

  it('zvyšok stavu z transition sa zachová', () => {
    const base = stateWithRev(1);
    const store = createStore(base, fakePersistence());
    store.dispatch((s) => ({ ...s, items: s.items.slice(0, 1), payments: [] }));
    expect(store.getState().items).toHaveLength(1);
    expect(store.getState().payments).toEqual([]);
    expect(store.getState().months).toEqual(base.months);
  });

  it('transition dostane aktuálny stav', () => {
    const s = stateWithRev(4);
    const store = createStore(s, fakePersistence());
    let seen: AppState | null = null;
    store.dispatch((x) => {
      seen = x;
      return x;
    });
    expect(seen).toBe(s);
  });

  it('spustí persistence.save s novým stavom (aj s novým rev)', () => {
    const p = fakePersistence();
    const store = createStore(stateWithRev(5), p);
    store.dispatch(bump);
    expect(p.saved).toHaveLength(1);
    expect(p.saved[0]?.rev).toBe(6);
    expect(p.saved[0]).toEqual(store.getState());
  });

  it('odberatelia sa volajú synchrónne s novým stavom', () => {
    const store = createStore(stateWithRev(1), fakePersistence());
    const seen: AppState[] = [];
    store.subscribe((s) => seen.push(s));
    store.dispatch(bump);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(store.getState());
    expect(seen[0]?.rev).toBe(2);
  });

  it('viac odberateľov dostane oznam; odhlásený už nie', () => {
    const store = createStore(stateWithRev(1), fakePersistence());
    let a = 0;
    let b = 0;
    const offA = store.subscribe(() => (a += 1));
    store.subscribe(() => (b += 1));
    store.dispatch(bump);
    offA();
    store.dispatch(bump);
    expect(a).toBe(1);
    expect(b).toBe(2);
  });

  it('výnimka v transition: stav sa nezmení, nesaveuje sa, nevolá sa nikto, výnimka ide ďalej', () => {
    const p = fakePersistence();
    const s = stateWithRev(2);
    const store = createStore(s, p);
    let calls = 0;
    store.subscribe(() => (calls += 1));
    const boom = new Error('boom');
    expect(() =>
      store.dispatch(() => {
        throw boom;
      }),
    ).toThrow(boom);
    expect(store.getState()).toBe(s);
    expect(store.getState().rev).toBe(2);
    expect(p.saved).toEqual([]);
    expect(calls).toBe(0);
  });

  it('po výnimke store funguje ďalej', () => {
    const store = createStore(stateWithRev(2), fakePersistence());
    expect(() =>
      store.dispatch(() => {
        throw new Error('x');
      }),
    ).toThrow();
    store.dispatch(bump);
    expect(store.getState().rev).toBe(3);
  });
});

describe('store: replaceState', () => {
  it('nastaví stav tak, ako prišiel (rev sa nemení), zavolá odberateľov a predvolene ukladá', () => {
    const p = fakePersistence();
    const store = createStore(emptyState(), p);
    const seen: AppState[] = [];
    store.subscribe((s) => seen.push(s));
    const next = stateWithRev(42);
    store.replaceState(next);
    expect(store.getState()).toBe(next);
    expect(store.getState().rev).toBe(42);
    expect(seen).toEqual([next]);
    expect(p.saved).toEqual([next]);
  });

  it('persist: false neukladá, ale odberatelia sa volajú', () => {
    const p = fakePersistence();
    const store = createStore(emptyState(), p);
    let calls = 0;
    store.subscribe(() => (calls += 1));
    const next = stateWithRev(8);
    store.replaceState(next, { persist: false });
    expect(store.getState()).toBe(next);
    expect(p.saved).toEqual([]);
    expect(calls).toBe(1);
  });

  it('persist: true ukladá', () => {
    const p = fakePersistence();
    const store = createStore(emptyState(), p);
    store.replaceState(stateWithRev(1), { persist: true });
    expect(p.saved).toHaveLength(1);
  });

  it('rev nižší ako aktuálny sa nemení', () => {
    const store = createStore(stateWithRev(10), fakePersistence());
    store.replaceState(stateWithRev(3));
    expect(store.getState().rev).toBe(3);
  });

  it('dispatch po replaceState pokračuje od jeho rev', () => {
    const store = createStore(emptyState(), fakePersistence());
    store.replaceState(stateWithRev(20));
    store.dispatch(bump);
    expect(store.getState().rev).toBe(21);
  });
});

describe('store: onSaveResult a whenIdle', () => {
  it('onSaveResult dostane výsledok uloženia po dobehnutí', async () => {
    const result: SaveResult = { ok: false, failed: ['a', 'b'] };
    const store = createStore(stateWithRev(1), fakePersistence({ result }));
    const seen: SaveResult[] = [];
    store.onSaveResult((r) => seen.push(r));
    store.dispatch(bump);
    await store.whenIdle();
    expect(seen).toEqual([result]);
  });

  it('odhlásený onSaveResult nedostane nič', async () => {
    const store = createStore(stateWithRev(1), fakePersistence());
    let calls = 0;
    const off = store.onSaveResult(() => (calls += 1));
    off();
    store.dispatch(bump);
    await store.whenIdle();
    expect(calls).toBe(0);
  });

  it('replaceState s persist: false nevyvolá onSaveResult', async () => {
    const store = createStore(emptyState(), fakePersistence());
    let calls = 0;
    store.onSaveResult(() => (calls += 1));
    store.replaceState(stateWithRev(1), { persist: false });
    await store.whenIdle();
    expect(calls).toBe(0);
  });

  it('whenIdle bez uložení sa splní hneď', async () => {
    const store = createStore(emptyState(), fakePersistence());
    await store.whenIdle();
  });

  it('whenIdle čaká na rozbehnuté uloženia', async () => {
    const p = fakePersistence({ manual: true });
    const store = createStore(stateWithRev(1), p);
    store.dispatch(bump);
    store.dispatch(bump);
    let idle = false;
    const idlePromise = store.whenIdle().then(() => {
      idle = true;
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(idle).toBe(false);
    p.release();
    await idlePromise;
    expect(idle).toBe(true);
  });

  it('whenIdle čaká aj na uloženie spustené replaceState', async () => {
    const p = fakePersistence({ manual: true });
    const store = createStore(emptyState(), p);
    store.replaceState(stateWithRev(2));
    let idle = false;
    const idlePromise = store.whenIdle().then(() => {
      idle = true;
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(idle).toBe(false);
    p.release();
    await idlePromise;
    expect(idle).toBe(true);
  });
});

describe('store: so skutočnou persistence', () => {
  it('po whenIdle je posledný stav uložený', async () => {
    const { createPersistence } = await import('../../src/storage/index');
    const { fakeBackend } = await import('../storage/helpers');
    const a = fakeBackend('a', { writeDelay: (i) => (i === 0 ? 30 : 1) });
    const store = createStore(stateWithRev(1), createPersistence([a]));
    store.dispatch(bump);
    store.dispatch(bump);
    await store.whenIdle();
    expect(a.data).toBe(JSON.stringify(store.getState()));
    expect(store.getState().rev).toBe(3);
  });
});
