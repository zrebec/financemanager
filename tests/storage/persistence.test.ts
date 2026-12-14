import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyState } from '../../src/core/index';
import { createPersistence } from '../../src/storage/index';
import type { BackendStatus } from '../../src/storage/index';
import type { KeyValueBackend } from '../../src/storage/index';
import { fakeBackend, stateWithRev } from './helpers';

const txt = (rev: number): string => JSON.stringify(stateWithRev(rev));

describe('load: obe kópie platné', () => {
  it('rovnaký rev: nič sa nezapisuje, healed false, statuses ok', async () => {
    const a = fakeBackend('a', { initial: txt(3) });
    const b = fakeBackend('b', { initial: txt(3) });
    const r = await createPersistence([a, b]).load();
    expect(r.state).toEqual(stateWithRev(3));
    expect(r.found).toBe(true);
    expect(r.statuses).toEqual(['ok', 'ok']);
    expect(r.corruptTexts).toEqual([]);
    expect(r.healed).toBe(false);
    expect(a.writes).toEqual([]);
    expect(b.writes).toEqual([]);
  });

  it('rôzny rev: vyhrá vyšší (druhý) a nižšia kópia sa opraví', async () => {
    const a = fakeBackend('a', { initial: txt(2) });
    const b = fakeBackend('b', { initial: txt(5) });
    const r = await createPersistence([a, b]).load();
    expect(r.state.rev).toBe(5);
    expect(r.healed).toBe(true);
    expect(r.statuses).toEqual(['ok', 'ok']);
    expect(a.data).toBe(txt(5));
    expect(b.writes).toEqual([]);
  });

  it('rôzny rev: vyhrá vyšší (prvý) a nižšia kópia sa opraví', async () => {
    const a = fakeBackend('a', { initial: txt(9) });
    const b = fakeBackend('b', { initial: txt(1) });
    const r = await createPersistence([a, b]).load();
    expect(r.state.rev).toBe(9);
    expect(r.healed).toBe(true);
    expect(b.data).toBe(txt(9));
    expect(a.writes).toEqual([]);
  });

  it('pri zhode rev vyhrá prvý backend a druhý sa neprepisuje', async () => {
    const first = { ...stateWithRev(4), items: stateWithRev(4).items.slice(0, 1).concat() };
    // prvý stav je platný len ak sú všetky mesiace; položky skrátime tak, aby ostal platný
    const a = fakeBackend('a', { initial: JSON.stringify({ ...first, payments: [] }) });
    const b = fakeBackend('b', { initial: txt(4) });
    const r = await createPersistence([a, b]).load();
    expect(r.state.items.length).toBe(1);
    expect(r.healed).toBe(false);
    expect(b.writes).toEqual([]);
    expect(a.writes).toEqual([]);
  });

  it('platný stav s rev 0 sa nájde (found true)', async () => {
    const a = fakeBackend('a', { initial: txt(0) });
    const r = await createPersistence([a]).load();
    expect(r.found).toBe(true);
    expect(r.state.rev).toBe(0);
  });
});

describe('load: poškodené, chýbajúce a chybové kópie', () => {
  it('jedna poškodená (nie JSON): vyberie sa dobrá, poškodená sa opraví, text je v corruptTexts', async () => {
    const a = fakeBackend('a', { initial: '{zle' });
    const b = fakeBackend('b', { initial: txt(2) });
    const r = await createPersistence([a, b]).load();
    expect(r.state.rev).toBe(2);
    expect(r.found).toBe(true);
    expect(r.statuses).toEqual(['corrupt', 'ok']);
    expect(r.corruptTexts).toEqual([{ backend: 'a', text: '{zle' }]);
    expect(r.healed).toBe(true);
    expect(a.data).toBe(txt(2));
  });

  it('jedna poškodená (JSON, ale neplatný stav): corrupt', async () => {
    const bad = JSON.stringify({ schemaVersion: 1, rev: 1, items: [], payments: [], months: [], extra: 1 });
    const a = fakeBackend('a', { initial: txt(2) });
    const b = fakeBackend('b', { initial: bad });
    const r = await createPersistence([a, b]).load();
    expect(r.statuses).toEqual(['ok', 'corrupt']);
    expect(r.corruptTexts).toEqual([{ backend: 'b', text: bad }]);
    expect(b.data).toBe(txt(2));
    expect(r.healed).toBe(true);
  });

  it('jedna chýba: druhá sa skopíruje', async () => {
    const a = fakeBackend('a', { initial: null });
    const b = fakeBackend('b', { initial: txt(6) });
    const r = await createPersistence([a, b]).load();
    expect(r.statuses).toEqual(['missing', 'ok']);
    expect(r.state.rev).toBe(6);
    expect(r.healed).toBe(true);
    expect(a.data).toBe(txt(6));
    expect(r.corruptTexts).toEqual([]);
  });

  it('obe poškodené: nič sa neprepíše, texty sú v corruptTexts, prázdny stav', async () => {
    const a = fakeBackend('a', { initial: 'xx' });
    const b = fakeBackend('b', { initial: '{"schemaVersion":2}' });
    const r = await createPersistence([a, b]).load();
    expect(r.found).toBe(false);
    expect(r.state).toEqual(emptyState());
    expect(r.statuses).toEqual(['corrupt', 'corrupt']);
    expect(r.corruptTexts).toEqual([
      { backend: 'a', text: 'xx' },
      { backend: 'b', text: '{"schemaVersion":2}' },
    ]);
    expect(r.healed).toBe(false);
    expect(a.writes).toEqual([]);
    expect(b.writes).toEqual([]);
    expect(a.data).toBe('xx');
    expect(b.data).toBe('{"schemaVersion":2}');
  });

  it('obe chýbajú: prázdny stav, nič sa nezapisuje', async () => {
    const a = fakeBackend('a');
    const b = fakeBackend('b');
    const r = await createPersistence([a, b]).load();
    expect(r.found).toBe(false);
    expect(r.state).toEqual(emptyState());
    expect(r.statuses).toEqual(['missing', 'missing']);
    expect(r.healed).toBe(false);
    expect(a.writes).toEqual([]);
    expect(b.writes).toEqual([]);
  });

  it('jedna poškodená a jedna chýba: nič sa neprepisuje', async () => {
    const a = fakeBackend('a', { initial: 'zle' });
    const b = fakeBackend('b');
    const r = await createPersistence([a, b]).load();
    expect(r.found).toBe(false);
    expect(r.statuses).toEqual(['corrupt', 'missing']);
    expect(a.data).toBe('zle');
    expect(b.data).toBeNull();
    expect(r.corruptTexts).toEqual([{ backend: 'a', text: 'zle' }]);
  });

  it('backend hádže pri čítaní (reject): status error, druhý sa použije', async () => {
    const a = fakeBackend('a', { readError: true });
    const b = fakeBackend('b', { initial: txt(3) });
    const r = await createPersistence([a, b]).load();
    expect(r.statuses).toEqual(['error', 'ok']);
    expect(r.state.rev).toBe(3);
    expect(r.found).toBe(true);
    expect(r.corruptTexts).toEqual([]);
  });

  it('backend hádže pri čítaní synchrónne: status error', async () => {
    const a = fakeBackend('a', { initial: txt(3) });
    const b = fakeBackend('b', { readThrowsSync: true });
    const r = await createPersistence([a, b]).load();
    expect(r.statuses).toEqual(['ok', 'error']);
    expect(r.state.rev).toBe(3);
  });

  it('obe hádžu pri čítaní: prázdny stav, found false, bez výnimky', async () => {
    const a = fakeBackend('a', { readError: true });
    const b = fakeBackend('b', { readError: true });
    const r = await createPersistence([a, b]).load();
    expect(r.found).toBe(false);
    expect(r.state).toEqual(emptyState());
    expect(r.statuses).toEqual<BackendStatus[]>(['error', 'error']);
    expect(a.writes).toEqual([]);
    expect(b.writes).toEqual([]);
  });

  it('chyba čítania + poškodená: nič sa neprepisuje', async () => {
    const a = fakeBackend('a', { readError: true });
    const b = fakeBackend('b', { initial: 'zle' });
    const r = await createPersistence([a, b]).load();
    expect(r.found).toBe(false);
    expect(r.statuses).toEqual(['error', 'corrupt']);
    expect(b.data).toBe('zle');
    expect(a.writes).toEqual([]);
  });

  it('oprava zlyhá pri zápise: load nevyhodí výnimku', async () => {
    const a = fakeBackend('a', { writeError: true });
    const b = fakeBackend('b', { initial: txt(2) });
    const r = await createPersistence([a, b]).load();
    expect(r.state.rev).toBe(2);
    expect(r.found).toBe(true);
    expect(r.statuses).toEqual(['missing', 'ok']);
  });
});

describe('save', () => {
  it('uloží JSON.stringify(state) do všetkých backendov', async () => {
    const a = fakeBackend('a');
    const b = fakeBackend('b');
    const s = stateWithRev(8);
    const r = await createPersistence([a, b]).save(s);
    expect(r).toEqual({ ok: true, failed: [] });
    expect(a.data).toBe(JSON.stringify(s));
    expect(b.data).toBe(JSON.stringify(s));
  });

  it('jeden backend zlyhá: ok ostáva true, failed obsahuje jeho meno, druhý sa zapíše', async () => {
    const a = fakeBackend('a', { writeError: true });
    const b = fakeBackend('b');
    const r = await createPersistence([a, b]).save(stateWithRev(1));
    expect(r.ok).toBe(true);
    expect(r.failed).toEqual(['a']);
    expect(b.data).toBe(txt(1));
  });

  it('prvý zlyhá synchrónnou výnimkou: druhý sa aj tak zapíše', async () => {
    const a = fakeBackend('a', { writeThrowsSync: true });
    const b = fakeBackend('b');
    const r = await createPersistence([a, b]).save(stateWithRev(1));
    expect(r).toEqual({ ok: true, failed: ['a'] });
    expect(b.data).toBe(txt(1));
  });

  it('druhý zlyhá: prvý sa zapíše', async () => {
    const a = fakeBackend('a');
    const b = fakeBackend('b', { writeError: true });
    const r = await createPersistence([a, b]).save(stateWithRev(1));
    expect(r).toEqual({ ok: true, failed: ['b'] });
    expect(a.data).toBe(txt(1));
  });

  it('všetky zlyhajú: ok false, failed so všetkými menami, bez výnimky', async () => {
    const a = fakeBackend('a', { writeError: true });
    const b = fakeBackend('b', { writeThrowsSync: true });
    const r = await createPersistence([a, b]).save(stateWithRev(1));
    expect(r.ok).toBe(false);
    expect([...r.failed].sort()).toEqual(['a', 'b']);
  });

  it('poradie: dve rýchle uloženia pri pomalom backende, na konci je všade posledný stav', async () => {
    // prvý zápis je pomalý (40 ms), druhý rýchly (1 ms): bez poradia by starší prepísal novší
    const a = fakeBackend('a', { writeDelay: (i) => (i === 0 ? 40 : 1) });
    const b = fakeBackend('b', { writeDelay: (i) => (i === 0 ? 30 : 1) });
    const p = createPersistence([a, b]);
    const first = p.save(stateWithRev(1));
    const second = p.save(stateWithRev(2));
    await Promise.all([first, second]);
    expect(a.data).toBe(txt(2));
    expect(b.data).toBe(txt(2));
  });

  it('poradie: tri uloženia za sebou, na konci je posledný', async () => {
    const a = fakeBackend('a', { writeDelay: (i) => [30, 15, 1][i] ?? 0 });
    const p = createPersistence([a]);
    await Promise.all([p.save(stateWithRev(1)), p.save(stateWithRev(2)), p.save(stateWithRev(3))]);
    expect(a.data).toBe(txt(3));
  });

  it('zlyhané uloženie nezablokuje nasledujúce', async () => {
    const a = fakeBackend('a', { writeDelay: () => 1 });
    const p = createPersistence([a]);
    const bad = fakeBackend('bad', { writeError: true });
    const pBad = createPersistence([bad]);
    expect((await pBad.save(stateWithRev(1))).ok).toBe(false);
    expect((await pBad.save(stateWithRev(2))).ok).toBe(false);
    expect((await p.save(stateWithRev(2))).ok).toBe(true);
  });
});

describe('load a save spolu', () => {
  it('save a potom load na novej inštancii vráti uložený stav', async () => {
    const a = fakeBackend('a');
    const b = fakeBackend('b');
    await createPersistence([a, b]).save(stateWithRev(12));
    const r = await createPersistence([a, b]).load();
    expect(r.state).toEqual(stateWithRev(12));
    expect(r.statuses).toEqual(['ok', 'ok']);
    expect(r.healed).toBe(false);
  });
});

// ------------------------------------------------------------------ 5.3 fronty a časový limit

interface PendingOp {
  kind: 'read' | 'write';
  text: string | null;
  finish(): void;
  fail(): void;
}

/** Backend, ktorého operácie dokončuje test. Eviduje volania a prekrývanie. */
interface Manual extends KeyValueBackend {
  data: string | null;
  calls: Array<{ kind: 'read' | 'write'; text: string | null }>;
  pending: PendingOp[];
  maxActive: number;
  /** Dokončí najstaršiu rozbehnutú operáciu. */
  finishNext(): void;
  failNext(): void;
}

function manual(name: string, initial: string | null = null): Manual {
  let active = 0;
  const m: Manual = {
    name,
    data: initial,
    calls: [],
    pending: [],
    maxActive: 0,
    read() {
      m.calls.push({ kind: 'read', text: null });
      return enter('read', null, () => m.data);
    },
    write(text: string) {
      m.calls.push({ kind: 'write', text });
      return enter('write', text, () => undefined).then(() => undefined);
    },
    finishNext() {
      must1(m.pending.shift()).finish();
    },
    failNext() {
      must1(m.pending.shift()).fail();
    },
  };
  function enter<T>(kind: 'read' | 'write', text: string | null, value: () => T): Promise<T> {
    active += 1;
    m.maxActive = Math.max(m.maxActive, active);
    return new Promise<T>((resolve, reject) => {
      const op: PendingOp = {
        kind,
        text,
        finish() {
          active -= 1;
          if (kind === 'write') m.data = text;
          resolve(value());
        },
        fail() {
          active -= 1;
          reject(new Error('zlyhalo'));
        },
      };
      m.pending.push(op);
    });
  }
  return m;
}

function must1<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('operácia nie je rozbehnutá');
  return value;
}

const writesOf = (m: Manual): Array<string | null> => m.calls.filter((c) => c.kind === 'write').map((c) => c.text);
const readsOf = (m: Manual): number => m.calls.filter((c) => c.kind === 'read').length;
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Backend, ktorý nikdy nič nesplní. */
function hung(name: string, initial: string | null = null): Manual {
  return manual(name, initial);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('5.3 časový limit: zaseknutý backend nezdrží druhý', () => {
  it('zaseknutý zápis: druhý backend je zapísaný hneď, bez čakania na limit', async () => {
    vi.useFakeTimers();
    const stuck = hung('stuck');
    const fine = fakeBackend('fine');
    const p = createPersistence([stuck, fine], { timeoutMs: 100 });
    void p.save(stateWithRev(1));
    await vi.advanceTimersByTimeAsync(0);
    expect(fine.data).toBe(txt(1));
  });

  it('zaseknutý zápis: po timeoutMs je meno vo failed, ok ostáva true', async () => {
    vi.useFakeTimers();
    const stuck = hung('stuck');
    const fine = fakeBackend('fine');
    const p = createPersistence([stuck, fine], { timeoutMs: 100 });
    let result: { ok: boolean; failed: string[] } | null = null;
    void p.save(stateWithRev(1)).then((r) => {
      result = r;
    });
    await vi.advanceTimersByTimeAsync(99);
    expect(result).toBeNull();
    await vi.advanceTimersByTimeAsync(2);
    expect(result).toEqual({ ok: true, failed: ['stuck'] });
    expect(fine.data).toBe(txt(1));
  });

  it('zaseknuté sú všetky backendy: po timeoutMs ok false a obe mená vo failed', async () => {
    vi.useFakeTimers();
    const p = createPersistence([hung('a'), hung('b')], { timeoutMs: 50 });
    let result: { ok: boolean; failed: string[] } | null = null;
    void p.save(stateWithRev(1)).then((r) => {
      result = r;
    });
    await vi.advanceTimersByTimeAsync(60);
    const r = result as { ok: boolean; failed: string[] } | null;
    expect(r?.ok).toBe(false);
    expect([...(r?.failed ?? [])].sort()).toEqual(['a', 'b']);
  });

  it('zápis, ktorý skončí tesne pred limitom, je úspešný', async () => {
    vi.useFakeTimers();
    const slow = fakeBackend('slow', { writeDelay: () => 90 });
    const p = createPersistence([slow], { timeoutMs: 100 });
    const pending = p.save(stateWithRev(1));
    await vi.advanceTimersByTimeAsync(95);
    expect(await pending).toEqual({ ok: true, failed: [] });
    expect(slow.data).toBe(txt(1));
  });

  it('zápis, ktorý by skončil až po limite, je chyba', async () => {
    vi.useFakeTimers();
    const slow = fakeBackend('slow', { writeDelay: () => 500 });
    const p = createPersistence([slow], { timeoutMs: 100 });
    const pending = p.save(stateWithRev(1));
    await vi.advanceTimersByTimeAsync(150);
    expect(await pending).toEqual({ ok: false, failed: ['slow'] });
  });

  it('predvolený limit je 4000 ms', async () => {
    vi.useFakeTimers();
    const p = createPersistence([hung('a')]);
    let done = false;
    void p.save(stateWithRev(1)).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(3900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(true);
  });

  it('save s vlastným timeoutMs nikdy nevyhodí výnimku', async () => {
    vi.useFakeTimers();
    const p = createPersistence([hung('a'), fakeBackend('b', { writeError: true })], { timeoutMs: 10 });
    const pending = p.save(stateWithRev(1));
    await vi.advanceTimersByTimeAsync(20);
    await expect(pending).resolves.toMatchObject({ ok: false });
  });
});

describe('5.3 load sa dokončí aj pri zaseknutom backende', () => {
  it('zaseknuté čítanie: status error, stav z druhého backendu', async () => {
    vi.useFakeTimers();
    const stuck = hung('stuck');
    const good = fakeBackend('good', { initial: txt(4) });
    const p = createPersistence([stuck, good], { timeoutMs: 100 });
    let result: Awaited<ReturnType<typeof p.load>> | null = null;
    void p.load().then((r) => {
      result = r;
    });
    await vi.advanceTimersByTimeAsync(99);
    expect(result).toBeNull();
    // čítanie vyprší; opravný zápis do zaseknutého backendu môže vypršať tiež
    await vi.advanceTimersByTimeAsync(500);
    const r = result as Awaited<ReturnType<typeof p.load>> | null;
    expect(r).not.toBeNull();
    expect(r?.statuses).toEqual(['error', 'ok']);
    expect(r?.state).toEqual(stateWithRev(4));
    expect(r?.found).toBe(true);
    expect(r?.corruptTexts).toEqual([]);
  });

  it('zaseknuté čítanie na druhom mieste: statuses v poradí backendov', async () => {
    vi.useFakeTimers();
    const good = fakeBackend('good', { initial: txt(2) });
    const stuck = hung('stuck');
    const p = createPersistence([good, stuck], { timeoutMs: 100 });
    let result: Awaited<ReturnType<typeof p.load>> | null = null;
    void p.load().then((r) => {
      result = r;
    });
    await vi.advanceTimersByTimeAsync(500);
    const r = result as Awaited<ReturnType<typeof p.load>> | null;
    expect(r?.statuses).toEqual(['ok', 'error']);
    expect(r?.state.rev).toBe(2);
  });

  it('zaseknuté čítanie: do backendu so stavom error sa neopravuje, load trvá jeden limit', async () => {
    vi.useFakeTimers();
    const stuckRead = manual('stuck', null);
    const good = fakeBackend('good', { initial: txt(4) });
    const p = createPersistence([stuckRead, good], { timeoutMs: 100 });
    let result: Awaited<ReturnType<typeof p.load>> | null = null;
    void p.load().then((r) => {
      result = r;
    });
    await vi.advanceTimersByTimeAsync(99);
    expect(result).toBeNull();
    // jeden limit s malou rezervou (spolu 101 ms), nie dva
    await vi.advanceTimersByTimeAsync(2);
    const r = result as Awaited<ReturnType<typeof p.load>> | null;
    expect(r).not.toBeNull();
    expect(r?.statuses).toEqual(['error', 'ok']);
    expect(r?.state).toEqual(stateWithRev(4));
    expect(r?.healed).toBe(false);
    // do backendu s chybou čítania sa nezapísalo nič
    expect(stuckRead.calls).toEqual([{ kind: 'read', text: null }]);
    stuckRead.finishNext(); // neskoré dokončenie čítania nič nezmení
    await vi.advanceTimersByTimeAsync(500);
    expect(stuckRead.calls.filter((c) => c.kind === 'write')).toEqual([]);
  });

  it('čítanie, ktoré hodí výnimku: backend nedostane opravný zápis', async () => {
    const broken = fakeBackend('broken', { readError: true, initial: null });
    const good = fakeBackend('good', { initial: txt(4) });
    const r = await createPersistence([broken, good]).load();
    expect(r.statuses).toEqual(['error', 'ok']);
    expect(r.state).toEqual(stateWithRev(4));
    expect(r.healed).toBe(false);
    expect(broken.writes).toEqual([]);
    expect(broken.data).toBeNull();
  });

  it('čítanie, ktoré synchrónne hodí výnimku: backend nedostane opravný zápis', async () => {
    const broken = fakeBackend('broken', { readThrowsSync: true });
    const good = fakeBackend('good', { initial: txt(4) });
    const r = await createPersistence([broken, good]).load();
    expect(r.statuses).toEqual(['error', 'ok']);
    expect(r.healed).toBe(false);
    expect(broken.writes).toEqual([]);
  });

  it('opravuje sa naďalej missing, corrupt aj ok s iným rev (kým error sa preskočí)', async () => {
    const broken = fakeBackend('broken', { readError: true });
    const missing = fakeBackend('missing', { initial: null });
    const corrupt = fakeBackend('corrupt', { initial: '{nie json' });
    const older = fakeBackend('older', { initial: txt(2) });
    const newest = fakeBackend('newest', { initial: txt(6) });
    const r = await createPersistence([broken, missing, corrupt, older, newest]).load();
    expect(r.statuses).toEqual(['error', 'missing', 'corrupt', 'ok', 'ok']);
    expect(r.healed).toBe(true);
    expect(broken.writes).toEqual([]);
    expect(missing.writes).toEqual([txt(6)]);
    expect(corrupt.writes).toEqual([txt(6)]);
    expect(older.writes).toEqual([txt(6)]);
    expect(newest.writes).toEqual([]);
  });

  it('oba backendy sa zasekli: load sa dokončí, prázdny stav, found false', async () => {
    vi.useFakeTimers();
    const p = createPersistence([hung('a'), hung('b')], { timeoutMs: 100 });
    let result: Awaited<ReturnType<typeof p.load>> | null = null;
    void p.load().then((r) => {
      result = r;
    });
    await vi.advanceTimersByTimeAsync(150);
    const r = result as Awaited<ReturnType<typeof p.load>> | null;
    expect(r?.found).toBe(false);
    expect(r?.statuses).toEqual(['error', 'error']);
    expect(r?.state).toEqual(emptyState());
    expect(r?.healed).toBe(false);
  });
});

describe('5.3 zápis do voľného backendu sa spustí hneď', () => {
  it('po návrate zo save (bez await) už bol write zavolaný na voľnom backende', () => {
    const a = manual('a');
    const p = createPersistence([a, manual('b')]);
    void p.save(stateWithRev(1));
    expect(writesOf(a)).toEqual([txt(1)]);
  });

  it('write je zavolaný na každom voľnom backende, aj keď prvý nikdy neskončí', () => {
    const a = manual('a');
    const b = manual('b');
    const c = manual('c');
    const p = createPersistence([a, b, c]);
    void p.save(stateWithRev(3));
    expect(writesOf(a)).toEqual([txt(3)]);
    expect(writesOf(b)).toEqual([txt(3)]);
    expect(writesOf(c)).toEqual([txt(3)]);
  });

  it('synchrónny write sa prejaví skôr, než sa save vráti', () => {
    const calls: string[] = [];
    let stored: string | null = null;
    const sync: KeyValueBackend = {
      name: 'sync',
      read: () => Promise.resolve(stored),
      write: (text) => {
        stored = text;
        calls.push('write');
        return Promise.resolve();
      },
    };
    const pending = createPersistence([sync]).save(stateWithRev(7));
    calls.push('save returned');
    expect(calls).toEqual(['write', 'save returned']);
    expect(stored).toBe(txt(7));
    return pending;
  });

  it('backend, ktorý hádže synchrónne, nezabráni zavolaniu write na ďalšom', () => {
    const bad = fakeBackend('bad', { writeThrowsSync: true });
    const b = manual('b');
    void createPersistence([bad, b]).save(stateWithRev(1));
    expect(writesOf(b)).toEqual([txt(1)]);
  });
});

describe('5.3 zaneprázdnený backend: preskočenie starších čakajúcich textov', () => {
  it('z troch rýchlych uložení sa zapíše prvý a posledný, stredný sa preskočí; všetky sľuby sa splnia', async () => {
    const a = manual('a');
    const p = createPersistence([a]);
    const s1 = p.save(stateWithRev(1));
    const s2 = p.save(stateWithRev(2));
    const s3 = p.save(stateWithRev(3));
    expect(writesOf(a)).toEqual([txt(1)]);
    a.finishNext();
    await tick();
    expect(writesOf(a)).toEqual([txt(1), txt(3)]);
    a.finishNext();
    const results = await Promise.all([s1, s2, s3]);
    expect(results).toEqual([
      { ok: true, failed: [] },
      { ok: true, failed: [] },
      { ok: true, failed: [] },
    ]);
    expect(writesOf(a)).toEqual([txt(1), txt(3)]);
    expect(a.data).toBe(txt(3));
  });

  it('do čakania sa dostane vždy iba najnovší text (štyri uloženia)', async () => {
    const a = manual('a');
    const p = createPersistence([a]);
    const all = [1, 2, 3, 4].map((rev) => p.save(stateWithRev(rev)));
    a.finishNext();
    await tick();
    a.finishNext();
    await Promise.all(all);
    expect(writesOf(a)).toEqual([txt(1), txt(4)]);
  });

  it('pomalý backend nezdrží druhý: ten dostane svoje zápisy a skončí s posledným textom', async () => {
    const slow = manual('slow');
    const quick = fakeBackend('quick');
    const p = createPersistence([slow, quick]);
    const s1 = p.save(stateWithRev(1));
    const s2 = p.save(stateWithRev(2));
    const s3 = p.save(stateWithRev(3));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(quick.data).toBe(txt(3));
    expect(quick.writes[0]).toBe(txt(1));
    slow.finishNext();
    await tick();
    slow.finishNext();
    await Promise.all([s1, s2, s3]);
    expect(slow.data).toBe(txt(3));
  });

  it('po dobehnutí všetkých save je v každom funkčnom backende text posledného volania', async () => {
    const a = fakeBackend('a', { writeDelay: (i) => [20, 5, 1, 10][i] ?? 0 });
    const b = fakeBackend('b', { writeDelay: (i) => [1, 15, 2, 3][i] ?? 0 });
    const p = createPersistence([a, b]);
    await Promise.all([1, 2, 3, 4].map((rev) => p.save(stateWithRev(rev))));
    expect(a.data).toBe(txt(4));
    expect(b.data).toBe(txt(4));
  });

  it('prvý zápis zlyhá, nahradený stredný a posledný dostanú výsledok posledného zápisu', async () => {
    const a = manual('a');
    const p = createPersistence([a]);
    const s1 = p.save(stateWithRev(1));
    const s2 = p.save(stateWithRev(2));
    const s3 = p.save(stateWithRev(3));
    a.failNext();
    await tick();
    expect(writesOf(a)).toEqual([txt(1), txt(3)]);
    a.finishNext();
    const [r1, r2, r3] = await Promise.all([s1, s2, s3]);
    expect(r1).toEqual({ ok: false, failed: ['a'] });
    expect(r2).toEqual({ ok: true, failed: [] });
    expect(r3).toEqual({ ok: true, failed: [] });
  });

  it('posledný zápis zlyhá: nahradený aj posledný majú backend vo failed', async () => {
    const a = manual('a');
    const b = fakeBackend('b');
    const p = createPersistence([a, b]);
    const s1 = p.save(stateWithRev(1));
    const s2 = p.save(stateWithRev(2));
    const s3 = p.save(stateWithRev(3));
    a.finishNext();
    await tick();
    a.failNext();
    const [r1, r2, r3] = await Promise.all([s1, s2, s3]);
    expect(r1).toEqual({ ok: true, failed: [] });
    expect(r2).toEqual({ ok: true, failed: ['a'] });
    expect(r3).toEqual({ ok: true, failed: ['a'] });
  });
});

describe('5.3 operácie jedného backendu sa neprekrývajú', () => {
  it('dva zápisy bežia po jednom', async () => {
    const a = manual('a');
    const p = createPersistence([a]);
    const s1 = p.save(stateWithRev(1));
    const s2 = p.save(stateWithRev(2));
    await tick();
    expect(a.pending).toHaveLength(1);
    a.finishNext();
    await tick();
    expect(a.pending).toHaveLength(1);
    a.finishNext();
    await Promise.all([s1, s2]);
    expect(a.maxActive).toBe(1);
  });

  it('save počas čítania: write sa zavolá až po dokončení čítania', async () => {
    const a = manual('a');
    const p = createPersistence([a]);
    const loading = p.load();
    expect(readsOf(a)).toBe(1);
    const saving = p.save(stateWithRev(1));
    await tick();
    expect(writesOf(a)).toEqual([]);
    a.finishNext(); // čítanie
    await tick();
    expect(writesOf(a)).toEqual([txt(1)]);
    a.finishNext();
    await Promise.all([loading, saving]);
    expect(a.maxActive).toBe(1);
  });

  it('dve uloženia počas čítania: po čítaní sa zapíše iba najnovší text, oba sľuby sa splnia', async () => {
    const a = manual('a');
    const p = createPersistence([a]);
    const loading = p.load();
    const s1 = p.save(stateWithRev(1));
    const s2 = p.save(stateWithRev(2));
    a.finishNext();
    await tick();
    expect(writesOf(a)).toEqual([txt(2)]);
    a.finishNext();
    const [, r1, r2] = await Promise.all([loading, s1, s2]);
    expect(r1).toEqual({ ok: true, failed: [] });
    expect(r2).toEqual({ ok: true, failed: [] });
    expect(a.maxActive).toBe(1);
  });

  it('load počas zápisu: čítanie sa zavolá až po dokončení zápisu', async () => {
    const a = manual('a');
    const p = createPersistence([a]);
    const saving = p.save(stateWithRev(5));
    const loading = p.load();
    await tick();
    expect(readsOf(a)).toBe(0);
    a.finishNext(); // zápis
    await tick();
    expect(readsOf(a)).toBe(1);
    a.finishNext(); // čítanie
    const [, loaded] = await Promise.all([saving, loading]);
    expect(loaded.state).toEqual(stateWithRev(5));
    expect(a.maxActive).toBe(1);
  });

  it('load číta až po zápisoch, ktoré už čakajú (aj po čakajúcom)', async () => {
    const a = manual('a');
    const p = createPersistence([a]);
    const s1 = p.save(stateWithRev(1));
    const s2 = p.save(stateWithRev(2));
    const loading = p.load();
    await tick();
    expect(readsOf(a)).toBe(0);
    a.finishNext(); // zápis 1
    await tick();
    expect(readsOf(a)).toBe(0);
    expect(writesOf(a)).toEqual([txt(1), txt(2)]);
    a.finishNext(); // zápis 2
    await tick();
    expect(readsOf(a)).toBe(1);
    a.finishNext();
    const [, , loaded] = await Promise.all([s1, s2, loading]);
    expect(loaded.state.rev).toBe(2);
    expect(a.maxActive).toBe(1);
  });

  it('fronty rôznych backendov sú nezávislé: čítanie pomalého nezdrží zápis druhého', async () => {
    const slow = manual('slow');
    const fast = manual('fast');
    const p = createPersistence([slow, fast]);
    void p.load();
    void p.save(stateWithRev(1));
    expect(readsOf(slow)).toBe(1);
    expect(readsOf(fast)).toBe(1);
    fast.finishNext(); // čítanie rýchleho
    await tick();
    expect(writesOf(fast)).toEqual([txt(1)]);
    expect(writesOf(slow)).toEqual([]);
  });

  it('vlastné oneskorenia: žiadne prekrytie pri sérii uložení a načítaní', async () => {
    let active = 0;
    let max = 0;
    const timed: KeyValueBackend & { data: string | null } = {
      name: 't',
      data: null,
      read() {
        active += 1;
        max = Math.max(max, active);
        return new Promise((resolve) =>
          setTimeout(() => {
            active -= 1;
            resolve(timed.data);
          }, 3),
        );
      },
      write(text) {
        active += 1;
        max = Math.max(max, active);
        return new Promise((resolve) =>
          setTimeout(() => {
            active -= 1;
            timed.data = text;
            resolve();
          }, 3),
        );
      },
    };
    const p = createPersistence([timed]);
    const all: Array<Promise<unknown>> = [];
    for (let rev = 1; rev <= 5; rev++) {
      all.push(p.save(stateWithRev(rev)));
      all.push(p.load());
    }
    await Promise.all(all);
    expect(max).toBe(1);
    expect(timed.data).toBe(txt(5));
  });
});

describe('5.3 po zaseknutej operácii fronta pokračuje', () => {
  it('zaseknutý zápis: po limite sa zavolá ďalší čakajúci zápis a uloženie sa dokončí', async () => {
    vi.useFakeTimers();
    const a = manual('a');
    const p = createPersistence([a], { timeoutMs: 100 });
    let r1: { ok: boolean; failed: string[] } | null = null;
    let r2: { ok: boolean; failed: string[] } | null = null;
    void p.save(stateWithRev(1)).then((r) => {
      r1 = r;
    });
    void p.save(stateWithRev(2)).then((r) => {
      r2 = r;
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(writesOf(a)).toEqual([txt(1)]);
    await vi.advanceTimersByTimeAsync(60);
    expect(r1).toEqual({ ok: false, failed: ['a'] });
    expect(writesOf(a)).toEqual([txt(1), txt(2)]);
    a.pending.pop()?.finish(); // druhý zápis sa podarí; prvý ostáva visieť
    await vi.advanceTimersByTimeAsync(0);
    expect(r2).toEqual({ ok: true, failed: [] });
    expect(a.data).toBe(txt(2));
  });

  it('zaseknutý zápis neblokuje nasledujúce čítanie: load sa po limite dokončí', async () => {
    vi.useFakeTimers();
    const a = manual('a', txt(3));
    const p = createPersistence([a], { timeoutMs: 100 });
    void p.save(stateWithRev(1));
    let loaded: Awaited<ReturnType<typeof p.load>> | null = null;
    void p.load().then((r) => {
      loaded = r;
    });
    await vi.advanceTimersByTimeAsync(150);
    expect(readsOf(a)).toBe(1);
    a.pending.pop()?.finish(); // čítanie vráti pôvodný text
    await vi.advanceTimersByTimeAsync(0);
    const r = loaded as Awaited<ReturnType<typeof p.load>> | null;
    expect(r?.statuses).toEqual(['ok']);
  });

  it('opakovane zaseknuté zápisy: každý skončí chybou po limite a ďalší sa rozbehne', async () => {
    vi.useFakeTimers();
    const a = manual('a');
    const p = createPersistence([a], { timeoutMs: 100 });
    const results: Array<{ ok: boolean; failed: string[] }> = [];
    void p.save(stateWithRev(1)).then((r) => results.push(r));
    await vi.advanceTimersByTimeAsync(110);
    void p.save(stateWithRev(2)).then((r) => results.push(r));
    expect(writesOf(a)).toEqual([txt(1), txt(2)]);
    await vi.advanceTimersByTimeAsync(110);
    expect(results).toEqual([
      { ok: false, failed: ['a'] },
      { ok: false, failed: ['a'] },
    ]);
  });

  it('zaseknutý backend nezdrží uloženia na druhom ani pri sérii uložení', async () => {
    vi.useFakeTimers();
    const stuck = hung('stuck');
    const fine = fakeBackend('fine');
    const p = createPersistence([stuck, fine], { timeoutMs: 100 });
    void p.save(stateWithRev(1));
    await vi.advanceTimersByTimeAsync(0);
    expect(fine.data).toBe(txt(1));
    void p.save(stateWithRev(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(fine.data).toBe(txt(2));
  });
});
