import { describe, expect, it, vi } from 'vitest';
import { createExportFile } from '../../src/app/export-file';

const FILE = { name: 'vydavky-2026-12-14.json', text: '{"a":1}' };

function abortError(): Error {
  const e = new Error('zrušené');
  e.name = 'AbortError';
  return e;
}

describe('9.2 createExportFile', () => {
  it('zdieľanie prejde: true a download sa nevolá', async () => {
    const download = vi.fn();
    const share = vi.fn(() => Promise.resolve());
    const run = createExportFile({ canShare: () => true, share, download });
    expect(await run(FILE)).toBe(true);
    expect(share).toHaveBeenCalledTimes(1);
    expect(download).not.toHaveBeenCalled();
  });

  it('zdieľanie odmietne AbortError: false a download sa nevolá', async () => {
    const download = vi.fn();
    const run = createExportFile({
      canShare: () => true,
      share: () => Promise.reject(abortError()),
      download,
    });
    expect(await run(FILE)).toBe(false);
    expect(download).not.toHaveBeenCalled();
  });

  it('zdieľanie odmietne inou chybou: súbor sa stiahne a vráti true', async () => {
    const download = vi.fn();
    const run = createExportFile({
      canShare: () => true,
      share: () => Promise.reject(new Error('iná chyba')),
      download,
    });
    expect(await run(FILE)).toBe(true);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('zdieľanie odmietne chybou iného mena (NotAllowedError): stiahne sa', async () => {
    const download = vi.fn();
    const e = new Error('x');
    e.name = 'NotAllowedError';
    const run = createExportFile({ canShare: () => true, share: () => Promise.reject(e), download });
    expect(await run(FILE)).toBe(true);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('canShare vráti false: share sa nevolá, súbor sa stiahne, true', async () => {
    const download = vi.fn();
    const share = vi.fn(() => Promise.resolve());
    const run = createExportFile({ canShare: () => false, share, download });
    expect(await run(FILE)).toBe(true);
    expect(share).not.toHaveBeenCalled();
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('canShare chýba: súbor sa stiahne, true', async () => {
    const download = vi.fn();
    const share = vi.fn(() => Promise.resolve());
    const run = createExportFile({ share, download });
    expect(await run(FILE)).toBe(true);
    expect(share).not.toHaveBeenCalled();
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('share chýba: súbor sa stiahne, true', async () => {
    const download = vi.fn();
    const run = createExportFile({ canShare: () => true, download });
    expect(await run(FILE)).toBe(true);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('bez zdieľania sa stiahne súbor s odovzdaným názvom a textom', async () => {
    const files: File[] = [];
    const run = createExportFile({ download: (f) => files.push(f) });
    await run(FILE);
    expect(files).toHaveLength(1);
    expect(files[0]?.name).toBe(FILE.name);
    expect(await files[0]?.text()).toBe(FILE.text);
  });

  it('zdieľaný súbor má odovzdaný názov a text', async () => {
    const shared: File[][] = [];
    const run = createExportFile({
      canShare: () => true,
      share: (d) => {
        shared.push(d.files);
        return Promise.resolve();
      },
      download: () => undefined,
    });
    await run(FILE);
    expect(shared[0]).toHaveLength(1);
    expect(shared[0]?.[0]?.name).toBe(FILE.name);
    expect(await shared[0]?.[0]?.text()).toBe(FILE.text);
  });

  it('canShare dostane tie isté súbory ako share', async () => {
    let asked: File[] = [];
    let shared: File[] = [];
    const run = createExportFile({
      canShare: (d) => {
        asked = d.files;
        return true;
      },
      share: (d) => {
        shared = d.files;
        return Promise.resolve();
      },
      download: () => undefined,
    });
    await run(FILE);
    expect(asked[0]?.name).toBe(FILE.name);
    expect(shared[0]?.name).toBe(FILE.name);
  });

  it('stiahnutý súbor po chybe zdieľania má odovzdaný názov a text', async () => {
    const files: File[] = [];
    const run = createExportFile({
      canShare: () => true,
      share: () => Promise.reject(new Error('x')),
      download: (f) => files.push(f),
    });
    await run(FILE);
    expect(files[0]?.name).toBe(FILE.name);
    expect(await files[0]?.text()).toBe(FILE.text);
  });
});
