import { isValidIsoDate, isValidMonth } from '../core/index';
import type { IsoDate, IsoDateTime, Month, Weekday } from '../core/index';
import { isWeekday } from '../core/dates';
import { isRecord } from '../core/validate';

export interface SavedDraft {
  mode: 'new' | 'edit';
  month: Month;
  itemId: string | null;
  name: string;
  amountText: string;
  frequencyText: string;
  weekday: Weekday | null;
  isTemplate: boolean;
}

export interface LocalSettings {
  lastExportAt: IsoDateTime | null;
  firstChangeAt: IsoDateTime | null;
  changesSinceExport: number;
  backupSnoozedUntil: IsoDate | null;
  installHintDismissed: boolean;
  draft: SavedDraft | null;
}

const LOCAL_KEY = 'fm.local.v1';

export function defaultLocalSettings(): LocalSettings {
  return {
    lastExportAt: null,
    firstChangeAt: null,
    changesSinceExport: 0,
    backupSnoozedUntil: null,
    installHintDismissed: false,
    draft: null,
  };
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isSavedDraft(value: unknown): value is SavedDraft {
  return isRecord(value)
    && (value.mode === 'new' || value.mode === 'edit')
    && typeof value.month === 'string' && isValidMonth(value.month)
    && isTextOrNull(value.itemId)
    && typeof value.name === 'string'
    && typeof value.amountText === 'string'
    && typeof value.frequencyText === 'string'
    && (value.weekday === null || isWeekday(value.weekday))
    && typeof value.isTemplate === 'boolean';
}

function isLocalSettings(value: unknown): value is LocalSettings {
  return isRecord(value)
    && isTextOrNull(value.lastExportAt)
    && isTextOrNull(value.firstChangeAt)
    && typeof value.changesSinceExport === 'number'
    && Number.isInteger(value.changesSinceExport) && value.changesSinceExport >= 0
    && (value.backupSnoozedUntil === null
      || (typeof value.backupSnoozedUntil === 'string' && isValidIsoDate(value.backupSnoozedUntil)))
    && typeof value.installHintDismissed === 'boolean'
    && (value.draft === null || isSavedDraft(value.draft));
}

export function loadLocal(storage: Storage): LocalSettings {
  try {
    const text = storage.getItem(LOCAL_KEY);
    if (text === null) return defaultLocalSettings();
    const value: unknown = JSON.parse(text);
    return isLocalSettings(value) ? value : defaultLocalSettings();
  } catch {
    return defaultLocalSettings();
  }
}

export function saveLocal(storage: Storage, value: LocalSettings): boolean {
  try {
    storage.setItem(LOCAL_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
