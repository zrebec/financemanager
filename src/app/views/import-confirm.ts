import { button, h, setText } from '../dom';

export interface ImportConfirmHandlers {
  confirm(): void;
  cancel(): void;
}

export interface ImportConfirmView {
  readonly backdrop: HTMLElement;
  readonly element: HTMLElement;
  // question = null: potvrdenie je zatvorené.
  render(question: string | null): void;
  focus(): void;
}

// Potvrdenie obnovy zo zálohy (9.3). Pozadie nie je tlačidlo: treba si vybrať Nahradiť alebo Zrušiť.
export function createImportConfirm(handlers: ImportConfirmHandlers): ImportConfirmView {
  const text = h('p', { className: 'confirm-text' });
  const no = button({ testId: 'import-confirm-no', className: 'confirm-no', text: 'Zrušiť', onClick: handlers.cancel });
  const yes = button({
    testId: 'import-confirm-yes',
    className: 'confirm-yes',
    text: 'Nahradiť',
    onClick: handlers.confirm,
  });
  const element = h('section', { testId: 'import-confirm', className: 'sheet' }, [
    text,
    h('div', { className: 'confirm-actions' }, [no, yes]),
  ]);
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.setAttribute('aria-label', 'Obnoviť zo zálohy');
  element.tabIndex = -1;
  element.hidden = true;

  const backdrop = h('div', { className: 'backdrop' });
  backdrop.hidden = true;

  return {
    backdrop,
    element,
    render(question) {
      element.hidden = question === null;
      backdrop.hidden = question === null;
      setText(text, question ?? '');
    },
    focus: () => element.focus(),
  };
}
