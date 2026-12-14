import { formatEur, leftovers, monthLabel } from '../../core/index';
import type { Month } from '../../core/index';
import type { BackupReminder } from '../backup';
import { button, h, setCents } from '../dom';
import { icon } from '../icons';
import { INSTALL_TEXTS } from '../install';
import type { InstallHint } from '../install';
import type { Screen } from '../screen';

// Poškodená kópia pri načítaní: recovered = appka použila druhú, dobrú; lost = nedalo sa prečítať nič (9.4).
export type CorruptNotice = 'recovered' | 'lost';

export interface BannerHandlers {
  open(month: Month): void;
  dismiss(month: Month): void;
  dismissCorrupt(): void;
  exportBackup(): void;
  snoozeBackup(): void;
  applyUpdate(): void;
  install(): void;
  dismissInstall(): void;
}

export interface BannerModel {
  readonly screen: Screen;
  // Pri otvorenom formulári sú upozornenia skryté (8.7).
  readonly suppressed: boolean;
  readonly saveFailed: boolean;
  readonly corrupt: CorruptNotice | null;
  readonly backup: BackupReminder | null;
  // Čaká nová verzia appky (10.2).
  readonly update: boolean;
  // Rada k inštalácii; null, ak sa nemá ukázať (10.3).
  readonly install: InstallHint | null;
}

export interface BannersView {
  readonly element: HTMLElement;
  render(model: BannerModel): void;
}

// Naraz najviac dve upozornenia; náhľad sa nepočíta (9.0).
const MAX_BANNERS = 2;
const PREVIEW_TEXT = 'Náhľad. Zoznam vznikne sám na začiatku mesiaca zo šablón.';
const SAVE_ERROR_TEXT = 'Zmenu sa nepodarilo uložiť. Urob zálohu do súboru.';
const UPDATE_TEXT = 'Je pripravená nová verzia.';
const CORRUPT_TEXTS: Record<CorruptNotice, string> = {
  recovered: 'Jedna kópia dát bola poškodená. Appka použila druhú, dobrú.',
  lost: 'Uložené dáta sa nedali prečítať. Obnov ich zo zálohy v nastaveniach.',
};
const BACKUP_TEXTS: Record<BackupReminder, string> = {
  none: 'Ešte nemáš žiadnu zálohu.',
  stale: 'Záloha je staršia ako 14 dní.',
};

function banner(testId: string, text: string, actions: readonly HTMLElement[] = []): HTMLElement {
  return h('div', { testId, className: 'banner' }, [h('p', { className: 'banner-text', text }), ...actions]);
}

function actionButton(testId: string, text: string, onClick: () => void): HTMLButtonElement {
  return button({ testId, className: 'banner-action', text, onClick });
}

function dismissButton(testId: string, onClick: () => void): HTMLButtonElement {
  return button(
    { testId, className: 'icon-button banner-dismiss', label: 'Skryť upozornenie', onClick },
    [icon('close')],
  );
}

function leftoverBanner(month: Month, remainingCents: number, handlers: BannerHandlers): HTMLElement {
  const element = banner('banner-leftover', `${monthLabel(month)}: nezaplatené ${formatEur(remainingCents)}`, [
    actionButton('banner-leftover-open', 'Otvoriť', () => handlers.open(month)),
    dismissButton('banner-leftover-dismiss', () => handlers.dismiss(month)),
  ]);
  element.dataset.month = month;
  setCents(element, remainingCents);
  return element;
}

function corruptBanner(notice: CorruptNotice, handlers: BannerHandlers): HTMLElement {
  return banner('banner-quarantine', CORRUPT_TEXTS[notice], [
    dismissButton('banner-quarantine-dismiss', handlers.dismissCorrupt),
  ]);
}

function backupBanner(reminder: BackupReminder, handlers: BannerHandlers): HTMLElement {
  return banner('banner-backup', BACKUP_TEXTS[reminder], [
    actionButton('banner-backup-export', 'Zálohovať', handlers.exportBackup),
    actionButton('banner-backup-later', 'Neskôr', handlers.snoozeBackup),
  ]);
}

function updateBanner(handlers: BannerHandlers): HTMLElement {
  return banner('banner-update', UPDATE_TEXT, [
    actionButton('banner-update-reload', 'Obnoviť', handlers.applyUpdate),
  ]);
}

// Na iPhone sa inštaluje cez menu Zdieľať: tlačidlo má iba odložená výzva prehliadača.
function installBanner(hint: InstallHint, handlers: BannerHandlers): HTMLElement {
  return banner('banner-install', INSTALL_TEXTS[hint], [
    ...(hint === 'prompt' ? [actionButton('banner-install-go', 'Nainštalovať', handlers.install)] : []),
    dismissButton('banner-install-dismiss', handlers.dismissInstall),
  ]);
}

// Všetky platné upozornenia od najdôležitejšieho (9.0). Nezaplatené mesiace sú od najnovšieho.
function rankedBanners(model: BannerModel, handlers: BannerHandlers): HTMLElement[] {
  const { screen, corrupt, backup, install } = model;
  const onCurrent = screen.viewed === screen.current;
  return [
    ...(model.saveFailed ? [banner('banner-save-error', SAVE_ERROR_TEXT)] : []),
    ...(corrupt === null ? [] : [corruptBanner(corrupt, handlers)]),
    ...(model.update ? [updateBanner(handlers)] : []),
    ...(onCurrent
      ? leftovers(screen.state, screen.current)
        .map((leftover) => leftoverBanner(leftover.month, leftover.remainingCents, handlers))
      : []),
    ...(onCurrent && backup !== null ? [backupBanner(backup, handlers)] : []),
    ...(onCurrent && install !== null ? [installBanner(install, handlers)] : []),
  ];
}

function bannersOf(model: BannerModel, handlers: BannerHandlers): HTMLElement[] {
  const shown = rankedBanners(model, handlers).slice(0, MAX_BANNERS);
  return model.screen.nav.kind === 'preview' ? [banner('banner-preview', PREVIEW_TEXT), ...shown] : shown;
}

export function createBanners(handlers: BannerHandlers): BannersView {
  const element = h('div', { className: 'banners' });
  return {
    element,
    render(model) {
      const banners = bannersOf(model, handlers);
      for (const item of banners) item.hidden = model.suppressed;
      element.replaceChildren(...banners);
      element.hidden = model.suppressed || banners.length === 0;
    },
  };
}
