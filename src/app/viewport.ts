export interface ViewportVars {
  height: string;
  top: string;
}

export function viewportVars(vv: { height: number; offsetTop: number } | null): ViewportVars {
  if (vv === null) return { height: '100dvh', top: '0px' };
  return { height: `${Math.round(vv.height)}px`, top: `${Math.round(vv.offsetTop)}px` };
}

// Koreň appky sa drží viditeľnej časti nad klávesnicou (8.7). Vráti odpojenie.
export function watchViewport(target: HTMLElement, viewport: VisualViewport | null): () => void {
  function apply(): void {
    const vars = viewportVars(viewport);
    target.style.setProperty('--vv-height', vars.height);
    target.style.setProperty('--vv-top', vars.top);
  }

  apply();
  viewport?.addEventListener('resize', apply);
  viewport?.addEventListener('scroll', apply);
  return () => {
    viewport?.removeEventListener('resize', apply);
    viewport?.removeEventListener('scroll', apply);
    target.style.removeProperty('--vv-height');
    target.style.removeProperty('--vv-top');
  };
}
