// Tlačidlo Späť (8.8). Spoločné pre všetky panely: naraz je otvorený najviac jeden,
// preto stačí jeden záznam v histórii a jedna obsluha.
export interface PanelHistory {
  open(onBack: () => void): void;
  close(): void;
  dispose(): void;
}

const PANEL_STATE = { fmPanel: true };

function isPanelState(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'fmPanel' in state && state.fmPanel === true;
}

export function createPanelHistory(win: Window): PanelHistory {
  // Starý záznam panelu z predošlého spustenia sa zmení na obyčajný. back() sa naň nevolá:
  // na cudzí záznam môže odísť z appky alebo nepriniesť popstate.
  if (isPanelState(win.history.state)) win.history.replaceState(null, '');
  // Aktuálny záznam histórie pridal otvorený panel v tomto spustení.
  let hasEntry = false;
  // Vlastné history.back() je asynchrónne: čaká sa na jeho popstate.
  let leaving = false;
  // Obsluha otvoreného panelu; null = žiadny panel nie je otvorený.
  let onBack: (() => void) | null = null;

  function push(): void {
    win.history.pushState(PANEL_STATE, '');
    hasEntry = true;
  }

  function onPopState(): void {
    if (leaving) {
      // Popstate po vlastnom back() nezatvára. Panel otvorený medzitým dostane záznam až teraz.
      leaving = false;
      if (onBack !== null) push();
      return;
    }
    hasEntry = false;
    const close = onBack;
    onBack = null;
    close?.();
  }

  win.addEventListener('popstate', onPopState);
  return {
    open(handler) {
      // Prechod z panelu do panelu (Upraviť, potvrdenie obnovy) prevezme existujúci záznam.
      if (!hasEntry && !leaving) push();
      onBack = handler;
    },
    close() {
      if (onBack === null) return;
      onBack = null;
      if (!hasEntry) return;
      hasEntry = false;
      leaving = true;
      win.history.back();
    },
    dispose: () => win.removeEventListener('popstate', onPopState),
  };
}
