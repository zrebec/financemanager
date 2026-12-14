import { isoDateOf } from '../core/index';
import type { AppState, IsoDate } from '../core/index';
import { ImportError, importJson } from '../storage/index';
import type { ImportErrorCode, LocalSettings } from '../storage/index';
import { countText } from './format';
import type { WordForms } from './format';

// Pripomienka zálohy (9.4): none = ešte nebola žiadna záloha, stale = posledná je stará.
export type BackupReminder = 'none' | 'stale';

export type BackupFile =
  | { readonly ok: true; readonly state: AppState }
  | { readonly ok: false; readonly message: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const REMIND_AFTER_MS = 14 * DAY_MS;
const SNOOZE_DAYS = 7;

const ITEM_FORMS: WordForms = { one: 'položka', few: 'položky', many: 'položiek' };
const MONTH_FORMS: WordForms = { one: 'mesiac', few: 'mesiace', many: 'mesiacov' };

const NOT_BACKUP_TEXT = 'Tento súbor nie je záloha z tejto appky.';
const IMPORT_ERRORS: Record<ImportErrorCode, string> = {
  NOT_JSON: NOT_BACKUP_TEXT,
  NOT_BACKUP: NOT_BACKUP_TEXT,
  UNSUPPORTED_VERSION: 'Záloha je z novšej verzie appky.',
  INVALID_DATA: 'Záloha je poškodená a nedá sa načítať.',
};

export function backupReminder(local: LocalSettings, now: Date): BackupReminder | null {
  const ref = local.lastExportAt ?? local.firstChangeAt;
  if (local.changesSinceExport === 0 || ref === null) return null;
  // Neplatný čas dá NaN a porovnanie false: pripomienka sa neukáže.
  const due = now.getTime() - Date.parse(ref) >= REMIND_AFTER_MS;
  const snoozed = local.backupSnoozedUntil !== null && isoDateOf(now) < local.backupSnoozedUntil;
  if (!due || snoozed) return null;
  return local.lastExportAt === null ? 'none' : 'stale';
}

export function snoozeUntil(now: Date): IsoDate {
  return isoDateOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + SNOOZE_DAYS));
}

export function quarantineFileName(now: Date): string {
  return `vydavky-poskodene-${isoDateOf(now)}.json`;
}

export async function readBackup(file: Blob): Promise<BackupFile> {
  try {
    return { ok: true, state: importJson(await file.text()) };
  } catch (error) {
    // Súbor, ktorý sa nedá ani prečítať, nie je záloha.
    const code = error instanceof ImportError ? error.code : 'NOT_JSON';
    return { ok: false, message: IMPORT_ERRORS[code] };
  }
}

// Počítajú sa iba nezmazané položky (9.3).
function liveItemsText(state: AppState): string {
  return countText(state.items.filter((item) => item.deletedAt === null).length, ITEM_FORMS);
}

export function importQuestion(backup: AppState, current: AppState): string {
  return `Záloha: ${liveItemsText(backup)}, ${countText(backup.months.length, MONTH_FORMS)}. `
    + `Teraz v appke: ${liveItemsText(current)}. Nahradiť súčasné dáta zálohou?`;
}
