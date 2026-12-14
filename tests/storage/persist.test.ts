import { describe, expect, it } from 'vitest';
import { requestPersistence } from '../../src/storage/index';

type Manager = Parameters<typeof requestPersistence>[0];

function manager(persisted: () => Promise<boolean>, persist: () => Promise<boolean>): { m: Manager; calls: string[] } {
  const calls: string[] = [];
  const m = {
    persisted: () => {
      calls.push('persisted');
      return persisted();
    },
    persist: () => {
      calls.push('persist');
      return persist();
    },
  };
  return { m, calls };
}

describe('requestPersistence', () => {
  it('null a undefined: unsupported', async () => {
    expect(await requestPersistence(null)).toBe('unsupported');
    expect(await requestPersistence(undefined)).toBe('unsupported');
  });

  it('bez metódy persist: unsupported', async () => {
    const m = { persisted: () => Promise.resolve(true) } as unknown as Manager;
    expect(await requestPersistence(m)).toBe('unsupported');
    expect(await requestPersistence({} as unknown as Manager)).toBe('unsupported');
  });

  it('persisted() vráti true: persisted bez volania persist', async () => {
    const { m, calls } = manager(() => Promise.resolve(true), () => Promise.resolve(false));
    expect(await requestPersistence(m)).toBe('persisted');
    expect(calls).not.toContain('persist');
  });

  it('persisted() false a persist() true: persisted', async () => {
    const { m, calls } = manager(() => Promise.resolve(false), () => Promise.resolve(true));
    expect(await requestPersistence(m)).toBe('persisted');
    expect(calls).toContain('persist');
  });

  it('persisted() false a persist() false: denied', async () => {
    const { m } = manager(() => Promise.resolve(false), () => Promise.resolve(false));
    expect(await requestPersistence(m)).toBe('denied');
  });

  it('persist() vyhodí výnimku: unsupported', async () => {
    const { m } = manager(() => Promise.resolve(false), () => Promise.reject(new Error('x')));
    expect(await requestPersistence(m)).toBe('unsupported');
  });

  it('persist() vyhodí synchrónnu výnimku: unsupported', async () => {
    const m = {
      persisted: () => Promise.resolve(false),
      persist: () => {
        throw new Error('x');
      },
    } as unknown as Manager;
    expect(await requestPersistence(m)).toBe('unsupported');
  });

  it('persisted() vyhodí výnimku: unsupported', async () => {
    const { m } = manager(() => Promise.reject(new Error('x')), () => Promise.resolve(true));
    expect(await requestPersistence(m)).toBe('unsupported');
  });
});
