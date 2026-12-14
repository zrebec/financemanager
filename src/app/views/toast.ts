import { button, h, setCents } from '../dom';

export interface ToastMessage {
  text: string;
  cents?: number;
  undo?: () => void;
}

export interface ToastView {
  readonly element: HTMLElement;
  show(message: ToastMessage): void;
  dispose(): void;
}

export function createToast(durationMs: number): ToastView {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let undo: (() => void) | null = null;

  const text = h('p', { testId: 'toast-text', className: 'toast-text' });
  const undoButton = button({
    testId: 'toast-undo',
    className: 'toast-undo',
    text: 'Vrátiť',
    onClick: () => {
      const action = undo;
      // Najprv zmizne; ak vrátenie zlyhá, jeho chybový oznam ostane viditeľný.
      hide();
      action?.();
    },
  });
  const element = h('div', { testId: 'toast', className: 'toast' }, [text, undoButton]);
  element.setAttribute('role', 'status');
  element.hidden = true;

  function hide(): void {
    clearTimeout(timer);
    undo = null;
    element.hidden = true;
  }

  return {
    element,
    show(message) {
      clearTimeout(timer);
      text.textContent = message.text;
      setCents(text, message.cents ?? null);
      undo = message.undo ?? null;
      undoButton.hidden = undo === null;
      element.hidden = false;
      timer = setTimeout(hide, durationMs);
    },
    dispose: () => clearTimeout(timer),
  };
}
