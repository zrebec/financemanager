import { formatDate, isoDateOf } from '../../core/index';
import type { IsoDateTime } from '../../core/index';
import type { PersistStatus, Theme } from '../../storage/index';
import { button, h, setText } from '../dom';
import { INSTALL_TEXTS } from '../install';
import type { InstallHint } from '../install';

export interface MenuHandlers {
  setTheme(theme: Theme): void;
  exportBackup(): void;
  importFile(file: File): void;
  downloadQuarantine(): void;
  install(): void;
  close(): void;
}

export interface MenuModel {
  readonly open: boolean;
  // Téma, ktorá práve platí: uložená voľba, inak podľa systému.
  readonly theme: Theme;
  readonly lastExportAt: IsoDateTime | null;
  // null, kým žiadosť o ochranu úložiska nedobehne.
  readonly storageStatus: PersistStatus | null;
  readonly hasQuarantine: boolean;
  readonly importError: string | null;
  readonly version: string | undefined;
  // Rada k inštalácii platí aj po skrytí upozornenia (10.3).
  readonly installHint: InstallHint | null;
}

export interface MenuView {
  readonly backdrop: HTMLElement;
  readonly element: HTMLElement;
  render(model: MenuModel): void;
  focus(): void;
}

const STORAGE_TEXTS: Record<PersistStatus, string> = {
  persisted: 'Úložisko je chránené. Prehliadač ho sám nezmaže.',
  denied: 'Úložisko nie je chránené. Pridaj si appku na plochu a rob si zálohy.',
  unsupported: 'Tento prehliadač ochranu úložiska nepodporuje. Rob si zálohy.',
};

function lastBackupText(lastExportAt: IsoDateTime | null): string {
  const date = lastExportAt === null ? null : new Date(lastExportAt);
  // Neplatný čas v nastaveniach zariadenia sa berie ako žiadna záloha.
  if (date === null || Number.isNaN(date.getTime())) return 'Zatiaľ žiadna záloha.';
  return `Posledná záloha: ${formatDate(isoDateOf(date))}`;
}

function createFileInput(onFile: (file: File) => void): HTMLInputElement {
  const input = h('input', { testId: 'menu-import-file' });
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.hidden = true;
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    // Prázdna hodnota: ten istý súbor sa dá vybrať znova.
    input.value = '';
    if (file !== undefined) onFile(file);
  });
  return input;
}

// Či ťuknutie niečo zapíše, rozhoduje appka: aj stlačené tlačidlo môže tému pripnúť (13.2).
function createThemeSwitch(setTheme: (theme: Theme) => void): {
  element: HTMLElement;
  render(theme: Theme): void;
} {
  const light = button({
    testId: 'menu-theme-light',
    className: 'theme-option',
    text: 'Svetlá',
    onClick: () => setTheme('light'),
  });
  const dark = button({
    testId: 'menu-theme-dark',
    className: 'theme-option',
    text: 'Tmavá',
    onClick: () => setTheme('dark'),
  });
  const element = h('div', { testId: 'menu-theme', className: 'theme-switch' }, [
    h('span', { className: 'theme-label', text: 'Téma' }),
    h('div', { className: 'theme-options' }, [light, dark]),
  ]);
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', 'Téma');
  return {
    element,
    render(theme) {
      light.setAttribute('aria-pressed', String(theme === 'light'));
      dark.setAttribute('aria-pressed', String(theme === 'dark'));
    },
  };
}

export function createMenu(handlers: MenuHandlers): MenuView {
  const themeSwitch = createThemeSwitch(handlers.setTheme);
  const fileInput = createFileInput(handlers.importFile);
  const exportButton = button({
    testId: 'menu-export',
    className: 'sheet-action',
    text: 'Zálohovať do súboru',
    onClick: handlers.exportBackup,
  });
  const importButton = button({
    testId: 'menu-import',
    className: 'sheet-action',
    text: 'Obnoviť zo zálohy',
    onClick: () => fileInput.click(),
  });
  const importError = h('p', { testId: 'menu-import-error', className: 'menu-error' });
  importError.setAttribute('role', 'alert');
  const lastBackup = h('p', { testId: 'menu-last-backup', className: 'menu-note' });
  const storageStatus = h('p', { testId: 'menu-storage-status', className: 'menu-note' });
  const quarantine = button({
    testId: 'menu-quarantine-download',
    className: 'sheet-action',
    text: 'Stiahnuť poškodené dáta',
    onClick: handlers.downloadQuarantine,
  });
  const installNote = h('p', { testId: 'menu-install-hint', className: 'menu-note' });
  const install = button({
    testId: 'menu-install',
    className: 'sheet-action',
    text: 'Nainštalovať na plochu',
    onClick: handlers.install,
  });
  const version = h('p', { testId: 'menu-version', className: 'menu-version' });
  const close = button({ testId: 'menu-close', className: 'sheet-close', text: 'Zavrieť', onClick: handlers.close });

  const element = h('section', { testId: 'menu-sheet', className: 'sheet' }, [
    h('h2', { className: 'sheet-title', text: 'Nastavenia' }),
    h('div', { className: 'sheet-actions' }, [
      themeSwitch.element,
      exportButton,
      importButton,
      importError,
      lastBackup,
      storageStatus,
      installNote,
      install,
      quarantine,
    ]),
    version,
    close,
    fileInput,
  ]);
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.setAttribute('aria-label', 'Nastavenia');
  element.tabIndex = -1;
  element.hidden = true;

  // Mimo poradia klávesnice, rovnako ako pri paneli akcií.
  const backdrop = button({ testId: 'menu-backdrop', className: 'backdrop', label: 'Zavrieť', onClick: handlers.close });
  backdrop.tabIndex = -1;
  backdrop.hidden = true;

  return {
    backdrop,
    element,
    render(model) {
      element.hidden = !model.open;
      backdrop.hidden = !model.open;
      themeSwitch.render(model.theme);
      setText(importError, model.importError ?? '');
      importError.hidden = model.importError === null;
      setText(lastBackup, lastBackupText(model.lastExportAt));
      const status = model.storageStatus;
      storageStatus.hidden = status === null;
      if (status !== null) {
        storageStatus.dataset.status = status;
        setText(storageStatus, STORAGE_TEXTS[status]);
      }
      const hint = model.installHint;
      installNote.hidden = hint === null;
      setText(installNote, hint === null ? '' : INSTALL_TEXTS[hint]);
      // Tlačidlo má iba odložená výzva prehliadača.
      install.hidden = hint !== 'prompt';
      quarantine.hidden = !model.hasQuarantine;
      const shownVersion = model.version ?? '';
      setText(version, `Verzia ${shownVersion}`);
      version.hidden = shownVersion === '';
    },
    focus: () => element.focus(),
  };
}
