import type { Theme } from '../storage/index';

export interface ThemeHost {
  systemDark(): boolean;                               // true, keď systém chce tmavý režim
  onSystemChange(listener: () => void): () => void;    // zavolá listener pri zmene; vráti odpojenie
  apply(theme: Theme): void;                           // nastaví tému na stránke
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

// Uložená voľba má prednosť. Bez nej rozhoduje systém.
export function resolveTheme(saved: Theme | null, systemDark: boolean): Theme {
  if (saved !== null) return saved;
  return systemDark ? 'dark' : 'light';
}

export function readPageColor(doc: Document): string {
  try {
    const view = doc.defaultView;
    if (view === null) return '';
    return view.getComputedStyle(doc.documentElement).getPropertyValue('--bg').trim();
  } catch {
    return '';
  }
}

// Farba lišty prehliadača sa číta z --bg až po prepnutí, aby sa nikde neopakovala (13.5).
export function applyTheme(doc: Document, theme: Theme, readColor: (doc: Document) => string = readPageColor): void {
  try {
    doc.documentElement.dataset.theme = theme;
    const color = readColor(doc);
    if (color === '') return;
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta !== null) meta.content = color;
  } catch {
    // Téma je iba vzhľad: jej chyba nesmie zastaviť štart appky.
  }
}

function darkQuery(win: Window): MediaQueryList | null {
  return typeof win.matchMedia === 'function' ? win.matchMedia(DARK_QUERY) : null;
}

export function createThemeHost(win: Window): ThemeHost {
  return {
    systemDark: () => darkQuery(win)?.matches ?? false,
    onSystemChange(listener) {
      const query = darkQuery(win);
      if (query === null) return () => {};
      const onChange = (): void => listener();
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    apply: (theme) => applyTheme(win.document, theme),
  };
}
