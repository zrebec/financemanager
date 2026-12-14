// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyState } from '../../src/core/index';
import { createIndexedDbBackend, createLocalStorageBackend, createPersistence } from '../../src/storage/index';
import { stateWithRev } from './helpers';

const txt = (rev: number): string => JSON.stringify(stateWithRev(rev));

beforeEach(() => {
  window.localStorage.clear();
});

describe('localStorage backend', () => {
  it('read bez hodnoty vráti null', async () => {
    expect(await createLocalStorageBackend(window.localStorage).read()).toBeNull();
  });

  it('write a read; predvolený kľúč je fm.state.v1', async () => {
    const b = createLocalStorageBackend(window.localStorage);
    await b.write('ahoj');
    expect(window.localStorage.getItem('fm.state.v1')).toBe('ahoj');
    expect(await b.read()).toBe('ahoj');
  });

  it('vlastný kľúč', async () => {
    const b = createLocalStorageBackend(window.localStorage, 'iny');
    await b.write('x');
    expect(window.localStorage.getItem('iny')).toBe('x');
    expect(window.localStorage.getItem('fm.state.v1')).toBeNull();
  });

  it('má neprázdne meno', () => {
    expect(createLocalStorageBackend(window.localStorage).name.length).toBeGreaterThan(0);
  });
});

describe('IndexedDB backend', () => {
  it('read z prázdnej databázy vráti null', async () => {
    expect(await createIndexedDbBackend(new IDBFactory()).read()).toBeNull();
  });

  it('write a read', async () => {
    const b = createIndexedDbBackend(new IDBFactory());
    await b.write('ahoj');
    expect(await b.read()).toBe('ahoj');
  });

  it('prepísanie hodnoty', async () => {
    const b = createIndexedDbBackend(new IDBFactory());
    await b.write('jedna');
    await b.write('dva');
    expect(await b.read()).toBe('dva');
  });

  it('dve inštancie nad tou istou továrňou vidia tie isté dáta', async () => {
    const f = new IDBFactory();
    await createIndexedDbBackend(f).write('zdieľané');
    expect(await createIndexedDbBackend(f).read()).toBe('zdieľané');
  });

  it('rôzne továrne sú oddelené', async () => {
    await createIndexedDbBackend(new IDBFactory()).write('x');
    expect(await createIndexedDbBackend(new IDBFactory()).read()).toBeNull();
  });

  it('db "financemanager", store "kv", kľúč "state"', async () => {
    const f = new IDBFactory();
    await createIndexedDbBackend(f).write('hodnota');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = f.open('financemanager');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    expect([...db.objectStoreNames]).toEqual(['kv']);
    const value = await new Promise<unknown>((resolve, reject) => {
      const req = db.transaction('kv', 'readonly').objectStore('kv').get('state');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    expect(value).toBe('hodnota');
  });

  it('vlastné meno databázy', async () => {
    const f = new IDBFactory();
    await createIndexedDbBackend(f, 'inaDb').write('a');
    expect(await createIndexedDbBackend(f).read()).toBeNull();
    expect(await createIndexedDbBackend(f, 'inaDb').read()).toBe('a');
  });

  it('má neprázdne meno odlišné od localStorage backendu', () => {
    const name = createIndexedDbBackend(new IDBFactory()).name;
    expect(name.length).toBeGreaterThan(0);
    expect(name).not.toBe(createLocalStorageBackend(window.localStorage).name);
  });
});

describe('createPersistence so skutočnými backendmi', () => {
  it('save a load cez localStorage aj IndexedDB', async () => {
    const f = new IDBFactory();
    const mk = () => createPersistence([createLocalStorageBackend(window.localStorage), createIndexedDbBackend(f)]);
    const r = await mk().save(stateWithRev(7));
    expect(r).toEqual({ ok: true, failed: [] });
    expect(window.localStorage.getItem('fm.state.v1')).toBe(txt(7));
    const loaded = await mk().load();
    expect(loaded.state).toEqual(stateWithRev(7));
    expect(loaded.statuses).toEqual(['ok', 'ok']);
    expect(loaded.healed).toBe(false);
  });

  it('prázdne úložisko: found false, prázdny stav', async () => {
    const p = createPersistence([createLocalStorageBackend(window.localStorage), createIndexedDbBackend(new IDBFactory())]);
    const r = await p.load();
    expect(r.found).toBe(false);
    expect(r.state).toEqual(emptyState());
    expect(r.statuses).toEqual(['missing', 'missing']);
  });

  it('IndexedDB prázdne, localStorage má dáta: IndexedDB sa opraví', async () => {
    const f = new IDBFactory();
    window.localStorage.setItem('fm.state.v1', txt(4));
    const r = await createPersistence([createLocalStorageBackend(window.localStorage), createIndexedDbBackend(f)]).load();
    expect(r.state.rev).toBe(4);
    expect(r.healed).toBe(true);
    expect(await createIndexedDbBackend(f).read()).toBe(txt(4));
  });

  it('localStorage zmazaný, IndexedDB má dáta: localStorage sa opraví', async () => {
    const f = new IDBFactory();
    await createIndexedDbBackend(f).write(txt(5));
    const r = await createPersistence([createLocalStorageBackend(window.localStorage), createIndexedDbBackend(f)]).load();
    expect(r.state.rev).toBe(5);
    expect(window.localStorage.getItem('fm.state.v1')).toBe(txt(5));
  });

  it('rôzny rev: vyhrá vyšší, nižší sa opraví', async () => {
    const f = new IDBFactory();
    window.localStorage.setItem('fm.state.v1', txt(2));
    await createIndexedDbBackend(f).write(txt(9));
    const r = await createPersistence([createLocalStorageBackend(window.localStorage), createIndexedDbBackend(f)]).load();
    expect(r.state.rev).toBe(9);
    expect(window.localStorage.getItem('fm.state.v1')).toBe(txt(9));
  });

  it('poškodená localStorage kópia: oprava z IndexedDB, text v corruptTexts', async () => {
    const f = new IDBFactory();
    window.localStorage.setItem('fm.state.v1', 'zle');
    await createIndexedDbBackend(f).write(txt(3));
    const ls = createLocalStorageBackend(window.localStorage);
    const r = await createPersistence([ls, createIndexedDbBackend(f)]).load();
    expect(r.corruptTexts).toEqual([{ backend: ls.name, text: 'zle' }]);
    expect(window.localStorage.getItem('fm.state.v1')).toBe(txt(3));
  });

  it('obe poškodené: nič sa neprepíše', async () => {
    const f = new IDBFactory();
    window.localStorage.setItem('fm.state.v1', 'zle1');
    await createIndexedDbBackend(f).write('zle2');
    const r = await createPersistence([createLocalStorageBackend(window.localStorage), createIndexedDbBackend(f)]).load();
    expect(r.found).toBe(false);
    expect(r.corruptTexts.map((c) => c.text)).toEqual(['zle1', 'zle2']);
    expect(window.localStorage.getItem('fm.state.v1')).toBe('zle1');
    expect(await createIndexedDbBackend(f).read()).toBe('zle2');
  });

  it('dve rýchle uloženia: na konci je všade posledný stav', async () => {
    const f = new IDBFactory();
    const p = createPersistence([createLocalStorageBackend(window.localStorage), createIndexedDbBackend(f)]);
    await Promise.all([p.save(stateWithRev(1)), p.save(stateWithRev(2))]);
    expect(window.localStorage.getItem('fm.state.v1')).toBe(txt(2));
    expect(await createIndexedDbBackend(f).read()).toBe(txt(2));
  });

  it('localStorage zápis zlyhá (quota): IndexedDB sa zapíše, ok true', async () => {
    const f = new IDBFactory();
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    } as unknown as Storage;
    const ls = createLocalStorageBackend(full);
    const r = await createPersistence([ls, createIndexedDbBackend(f)]).save(stateWithRev(1));
    expect(r.ok).toBe(true);
    expect(r.failed).toEqual([ls.name]);
    expect(await createIndexedDbBackend(f).read()).toBe(txt(1));
  });
});
