// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, createThemeHost, readPageColor, resolveTheme } from '../../src/app/theme';
import type { Theme } from '../../src/storage/index';
import { must } from '../core/helpers';

const ROOT = process.cwd();
const read = (...parts: string[]): string => readFileSync(join(ROOT, ...parts), 'utf8');

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.head.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  window.localStorage.clear();
  vi.restoreAllMocks();
});

function addThemeMeta(content = '#dfdfdf'): HTMLMetaElement {
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = content;
  document.head.append(meta);
  return meta;
}

// ================================================================ 13.3 resolveTheme

describe('13.3 resolveTheme', () => {
  it.each([
    [null, false, 'light'],
    [null, true, 'dark'],
    ['light', false, 'light'],
    ['light', true, 'light'],
    ['dark', false, 'dark'],
    ['dark', true, 'dark'],
  ] as const)('uložené %j, systém tmavý %j -> %s', (saved, dark, expected) => {
    expect(resolveTheme(saved, dark)).toBe(expected);
  });
});

// ================================================================ 13.3 applyTheme

describe('13.3 applyTheme', () => {
  it.each(['light', 'dark'] as const)('nastaví data-theme=%s na <html>', (theme) => {
    applyTheme(document, theme, () => '');
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme);
  });

  it('readColor sa zavolá až po nastavení data-theme', () => {
    const seen: Array<string | null> = [];
    applyTheme(document, 'dark', (doc) => {
      seen.push(doc.documentElement.getAttribute('data-theme'));
      return '#000000';
    });
    expect(seen).toEqual(['dark']);
  });

  it('readColor dostane dokument, ktorý sa upravuje', () => {
    const readColor = vi.fn(() => '');
    applyTheme(document, 'light', readColor);
    expect(readColor).toHaveBeenCalledTimes(1);
    expect(readColor).toHaveBeenCalledWith(document);
  });

  it('neprázdna farba sa zapíše do <meta name="theme-color">', () => {
    const meta = addThemeMeta('#dfdfdf');
    applyTheme(document, 'dark', () => '#000000');
    expect(meta.content).toBe('#000000');
    expect(meta.getAttribute('content')).toBe('#000000');
  });

  it('prázdna farba značku nezmení (data-theme sa napriek tomu nastaví)', () => {
    const meta = addThemeMeta('#dfdfdf');
    applyTheme(document, 'dark', () => '');
    expect(meta.content).toBe('#dfdfdf');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('chýbajúca značka theme-color nevyhodí výnimku', () => {
    expect(document.querySelector('meta[name="theme-color"]')).toBeNull();
    expect(() => applyTheme(document, 'light', () => '#dfdfdf')).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.querySelector('meta[name="theme-color"]')).toBeNull();
  });

  it('prepisuje len jednu značku a opakované volanie funguje', () => {
    const meta = addThemeMeta();
    applyTheme(document, 'dark', () => '#000000');
    applyTheme(document, 'light', () => '#dfdfdf');
    expect(meta.content).toBe('#dfdfdf');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.querySelectorAll('meta[name="theme-color"]').length).toBe(1);
  });

  it('bez readColor (predvolená funkcia) nevyhodí výnimku a nastaví data-theme', () => {
    addThemeMeta();
    expect(() => applyTheme(document, 'dark')).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});

// ================================================================ 13.3 readPageColor

describe('13.3 readPageColor', () => {
  it('vracia reťazec a nevyhodí výnimku', () => {
    let result: unknown;
    expect(() => {
      result = readPageColor(document);
    }).not.toThrow();
    expect(typeof result).toBe('string');
  });

  it('číta --bg z <html>, orezané o medzery (ak jsdom premenné vie)', () => {
    document.documentElement.style.setProperty('--bg', '  #123456  ');
    try {
      const value = readPageColor(document);
      // jsdom nemusí vlastné premenné riešiť; vtedy je výsledok prázdny, nie chybný.
      expect(['#123456', '']).toContain(value);
    } finally {
      document.documentElement.style.removeProperty('--bg');
    }
  });
});

// ================================================================ 13.3 createThemeHost

class FakeQuery extends EventTarget {
  matches: boolean;
  constructor(matches: boolean) {
    super();
    this.matches = matches;
  }
}

function fakeWindow(query: FakeQuery | null): { win: Window; queries: string[] } {
  const queries: string[] = [];
  const win = {
    document,
    ...(query === null
      ? {}
      : {
          matchMedia: (q: string) => {
            queries.push(q);
            return query;
          },
        }),
  } as unknown as Window;
  return { win, queries };
}

describe('13.3 createThemeHost', () => {
  it.each([true, false])('systemDark čerstvo číta matches (%j) z dopytu prefers-color-scheme: dark', (dark) => {
    const query = new FakeQuery(dark);
    const { win, queries } = fakeWindow(query);
    const host = createThemeHost(win);
    expect(host.systemDark()).toBe(dark);
    expect(queries.every((q) => q === '(prefers-color-scheme: dark)')).toBe(true);
    expect(queries.length).toBeGreaterThan(0);
    query.matches = !dark;
    expect(host.systemDark()).toBe(!dark);
  });

  it('onSystemChange volá listener pri udalosti change a vrátená funkcia ho odpojí', () => {
    const query = new FakeQuery(false);
    const host = createThemeHost(fakeWindow(query).win);
    const listener = vi.fn();
    const off = host.onSystemChange(listener);
    query.dispatchEvent(new Event('change'));
    expect(listener).toHaveBeenCalledTimes(1);
    query.dispatchEvent(new Event('change'));
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    query.dispatchEvent(new Event('change'));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('bez matchMedia: systemDark je false a onSystemChange vráti funkciu, ktorú možno zavolať', () => {
    const host = createThemeHost(fakeWindow(null).win);
    expect(host.systemDark()).toBe(false);
    const off = host.onSystemChange(() => {});
    expect(typeof off).toBe('function');
    expect(() => off()).not.toThrow();
  });

  it('apply nastaví data-theme na dokumente okna', () => {
    const host = createThemeHost(fakeWindow(new FakeQuery(false)).win);
    host.apply('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    host.apply('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});

// ================================================================ 13.4 / 13.5 index.html

const html = read('index.html');
const parsed = new DOMParser().parseFromString(html, 'text/html');

describe('13.4 index.html: skript témy', () => {
  const inline = [...parsed.querySelectorAll('script')].filter((s) => !s.hasAttribute('src'));

  it('presne jeden <script> bez src', () => {
    expect(inline.length).toBe(1);
  });

  it('je v <head> pred <link rel="stylesheet">', () => {
    const script = must(inline[0]);
    const link = must(parsed.querySelector('link[rel="stylesheet"]'));
    expect(parsed.head.contains(script)).toBe(true);
    expect(script.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  type Saved = 'dark' | 'light' | 'none' | 'broken' | 'missing' | 'invalid';
  type Media = 'dark' | 'light' | 'absent';
  const savedCases: Saved[] = ['dark', 'light', 'none', 'broken', 'missing', 'invalid'];
  const mediaCases: Media[] = ['dark', 'light', 'absent'];

  function savedTheme(saved: Saved): Theme | null {
    return saved === 'dark' || saved === 'light' ? saved : null;
  }

  function run(saved: Saved, media: Media): string | undefined {
    window.localStorage.clear();
    if (saved === 'dark' || saved === 'light') {
      window.localStorage.setItem('fm.local.v1', JSON.stringify({ changesSinceExport: 1, theme: saved }));
    } else if (saved === 'none') {
      window.localStorage.setItem('fm.local.v1', JSON.stringify({ changesSinceExport: 1 }));
    } else if (saved === 'broken') {
      window.localStorage.setItem('fm.local.v1', '{zle');
    } else if (saved === 'invalid') {
      window.localStorage.setItem('fm.local.v1', JSON.stringify({ theme: 'blue' }));
    }
    document.documentElement.removeAttribute('data-theme');
    const matchMediaFake =
      media === 'absent' ? undefined : (q: string) => ({ matches: media === 'dark' && q === '(prefers-color-scheme: dark)' });
    const code = must(inline[0]).textContent ?? '';
    new Function('localStorage', 'matchMedia', 'document', code)(window.localStorage, matchMediaFake, document);
    return document.documentElement.dataset['theme'];
  }

  it.each(savedCases.flatMap((s) => mediaCases.map((m) => [s, m] as const)))(
    'uložené %s, systém %s: výsledok sa zhoduje s resolveTheme',
    (saved, media) => {
      const expected = resolveTheme(savedTheme(saved), media === 'dark');
      expect(run(saved, media)).toBe(expected);
    },
  );

  it('uložená téma má prednosť pred systémom', () => {
    expect(run('dark', 'light')).toBe('dark');
    expect(run('light', 'dark')).toBe('light');
  });

  it('bez uloženia a bez matchMedia je svetlá', () => {
    expect(run('missing', 'absent')).toBe('light');
  });
});

describe('13.5 index.html: značky', () => {
  it('jedna značka theme-color bez media s #dfdfdf', () => {
    const tags = parsed.querySelectorAll('meta[name="theme-color"]');
    expect(tags.length).toBe(1);
    const tag = must(tags[0]);
    expect(tag.getAttribute('content')).toBe('#dfdfdf');
    expect(tag.hasAttribute('media')).toBe(false);
  });

  it('značka color-scheme ostáva s hodnotou "light dark"', () => {
    expect(must(parsed.querySelector('meta[name="color-scheme"]')).getAttribute('content')).toBe('light dark');
  });
});

describe('13.5 manifest', () => {
  const manifest = JSON.parse(read('public', 'manifest.webmanifest')) as Record<string, unknown>;

  it('background_color aj theme_color sú #000000', () => {
    expect(String(manifest['background_color']).toLowerCase()).toBe('#000000');
    expect(String(manifest['theme_color']).toLowerCase()).toBe('#000000');
  });
});

// ================================================================ 13.1 style.css

const rawCss = read('src', 'app', 'style.css');
const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
const squash = (s: string): string => s.replace(/\s+/g, '');

interface Block {
  selector: string;
  body: string;
}

// Rovnaký blok @supports (vnorený :root) sa pri hľadaní blokov tém a odvodených farieb vynecháva.
const SUPPORTS_RE = /@supports\s+([^{]*)\{\s*:root\s*\{([^}]*)\}\s*\}/g;
const cssWithoutSupports = css.replace(SUPPORTS_RE, '');

function topBlocks(): Block[] {
  const blocks: Block[] = [];
  const re = /(?:^|[}\s])(:root(?:\[data-theme=['"]dark['"]\])?)\s*\{([^}]*)\}/g;
  for (const m of cssWithoutSupports.matchAll(re)) blocks.push({ selector: must(m[1]).replace(/"/g, "'"), body: must(m[2]) });
  return blocks;
}

function declarations(body: string): Array<[string, string]> {
  return body
    .split(';')
    .map((d) => d.trim())
    .filter((d) => d !== '')
    .map((d) => {
      const i = d.indexOf(':');
      return [d.slice(0, i).trim(), d.slice(i + 1).trim()] as [string, string];
    });
}

const lightBlock = topBlocks().find((b) => b.selector === ':root' && /--bg\s*:/.test(b.body));
const darkBlock = topBlocks().find((b) => b.selector === ":root[data-theme='dark']");
const derivedBlock = topBlocks().find((b) => b.selector === ':root' && /--surface\s*:/.test(b.body));

describe('13.1 style.css: bloky tém', () => {
  it('blok :root (svetlá) nastavuje --bg, --fg, --accent a color-scheme: light', () => {
    const d = Object.fromEntries(declarations(must(lightBlock).body));
    expect(d['--bg']).toBe('#dfdfdf');
    expect(d['--fg']).toBe('#000000');
    expect(d['--accent']).toBe('#0043ce');
    expect(d['color-scheme']).toBe('light');
  });

  it("blok :root[data-theme='dark'] nastavuje --bg, --fg, --accent a color-scheme: dark", () => {
    const d = Object.fromEntries(declarations(must(darkBlock).body));
    expect(d['--bg']).toBe('#000000');
    expect(d['--fg']).toBe('#f2f2f2');
    expect(d['--accent']).toBe('#19cc19');
    expect(d['color-scheme']).toBe('dark');
  });

  it.each([
    ['svetlý', () => must(lightBlock)],
    ['tmavý', () => must(darkBlock)],
  ] as const)('blok témy (%s) nenastavuje inú vlastnú vlastnosť než --bg, --fg, --accent', (_name, get) => {
    const custom = declarations(get().body)
      .map(([p]) => p)
      .filter((p) => p.startsWith('--'))
      .sort();
    expect(custom).toEqual(['--accent', '--bg', '--fg']);
  });

  it('v celom súbore je presne šesť zápisov #… farby', () => {
    expect((css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length).toBe(6);
  });

  it('nikde nie je rgb(, rgba(, hsl(, hsla(', () => {
    expect(css).not.toMatch(/\b(rgba?|hsla?)\s*\(/i);
  });

  it('v hodnotách vlastností nie je meno farby', () => {
    const names = [
      'black', 'white', 'red', 'green', 'blue', 'gray', 'grey', 'silver', 'yellow', 'orange', 'purple',
      'pink', 'brown', 'cyan', 'magenta', 'navy', 'teal', 'lime', 'maroon', 'olive', 'gold', 'crimson',
    ];
    const found: string[] = [];
    for (const m of css.matchAll(/([a-zA-Z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) {
      const prop = must(m[1]);
      if (prop === 'font-family' || prop === 'content') continue;
      const value = must(m[2]).replace(/var\(\s*--[\w-]+/g, 'var(');
      for (const n of names) if (new RegExp(`(^|[^\\w-])${n}($|[^\\w-])`, 'i').test(value)) found.push(`${prop}: ${n}`);
    }
    expect(found).toEqual([]);
  });

  it.each(['--text', '--accent-ink', '--accent-soft', '--inverse', '--on-inverse', '--inverse-accent', '--bar-shadow'])(
    'zaniknutá premenná %s sa nepoužíva ani nedefinuje',
    (name) => {
      expect(new RegExp(`${name}(?![\\w-])`).test(rawCss)).toBe(false);
    },
  );

  it('nie je tam prefers-color-scheme', () => {
    expect(rawCss).not.toMatch(/prefers-color-scheme/);
  });

  it.each([
    ['--surface', 'oklch(from var(--bg) calc(0.2 + 0.85 * l) c h)'],
    ['--sunk', 'color-mix(in oklch, var(--fg) 9%, transparent)'],
    ['--line', 'color-mix(in oklch, var(--fg) 16%, transparent)'],
    ['--press', 'color-mix(in oklch, var(--fg) 8%, transparent)'],
    ['--muted', 'color-mix(in oklch, var(--fg) 66%, transparent)'],
    ['--on-accent', 'oklch(from var(--accent) clamp(0, (0.62 - l) * 1000, 1) 0 0)'],
    ['--paid', 'oklch(from var(--accent) l c 145)'],
    ['--danger', 'oklch(from var(--accent) l c 27)'],
    ['--scrim', 'color-mix(in oklch, var(--bg) 68%, transparent)'],
  ])('odvodená premenná %s má presný vzorec', (name, formula) => {
    const d = Object.fromEntries(declarations(must(derivedBlock).body));
    expect(squash(String(d[name]))).toBe(squash(formula));
  });
});

describe('13.1 style.css: záchranná sieť @supports', () => {
  const supports = [...css.matchAll(SUPPORTS_RE)];

  it('v súbore je presne jeden blok @supports', () => {
    expect((css.match(/@supports/g) ?? []).length).toBe(1);
    expect(supports.length).toBe(1);
  });

  it('podmienka je presne podľa zadania', () => {
    expect(squash(must(must(supports[0])[1]))).toBe(
      squash(
        'not ((color: oklch(from transparent calc(0.2 + 0.85 * l) c h)) and (color: oklch(from transparent clamp(0, (0.62 - l) * 1000, 1) 0 0)))',
      ),
    );
  });

  it(':root vnútri nastavuje presne štyri premenné a nič iné', () => {
    const d = declarations(must(must(supports[0])[2]));
    expect(d.map(([p, v]) => [p, squash(v)])).toEqual([
      ['--surface', 'var(--bg)'],
      ['--on-accent', 'var(--bg)'],
      ['--paid', 'var(--accent)'],
      ['--danger', 'var(--fg)'],
    ]);
  });

  it('blok je až za blokom odvodených farieb', () => {
    const at = must(supports[0]).index ?? -1;
    const derivedAt = css.indexOf('--scrim:');
    expect(derivedAt).toBeGreaterThan(-1);
    expect(at).toBeGreaterThan(derivedAt);
    expect(at).toBeGreaterThan(css.indexOf('--surface: oklch'));
  });

  it('blok odvodených farieb obsahuje presne deväť premenných (nezmiešal sa so záchrannou sieťou)', () => {
    const names = declarations(must(derivedBlock).body).map(([p]) => p);
    expect(names).toEqual([
      '--surface', '--sunk', '--line', '--press', '--muted', '--on-accent', '--paid', '--danger', '--scrim',
    ]);
  });
});
