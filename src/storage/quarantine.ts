import type { IsoDateTime } from '../core/index';
import { isRecord } from '../core/validate';

// Poškodená kópia stavu, odložená skôr, než ju prvé uloženie prepíše (9.4).
export interface QuarantineEntry {
  savedAt: IsoDateTime;
  backend: string;
  text: string;
}

const QUARANTINE_KEY = 'fm.quarantine.v1';
const QUARANTINE_LIMIT = 3;

function isEntry(value: unknown): value is QuarantineEntry {
  return isRecord(value)
    && typeof value.savedAt === 'string'
    && typeof value.backend === 'string'
    && typeof value.text === 'string';
}

// Poškodený alebo chýbajúci zoznam → prázdny.
export function loadQuarantine(storage: Storage): QuarantineEntry[] {
  try {
    const text = storage.getItem(QUARANTINE_KEY);
    if (text === null) return [];
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) && value.every(isEntry) ? value : [];
  } catch {
    return [];
  }
}

function isSameCopy(a: QuarantineEntry, b: QuarantineEntry): boolean {
  return a.backend === b.backend && a.text === b.text;
}

// Rovnaká kópia (backend aj text), aká už v karanténe je, sa nepridá druhý raz.
function withoutDuplicates(stored: QuarantineEntry[], entries: QuarantineEntry[]): QuarantineEntry[] {
  return entries.reduce(
    (all, entry) => (all.some((kept) => isSameCopy(kept, entry)) ? all : [...all, entry]),
    stored,
  );
}

// Pridá nové záznamy na koniec a nechá najviac tri najnovšie. Chyba zápisu appku nezastaví.
export function addToQuarantine(storage: Storage, entries: QuarantineEntry[]): void {
  const kept = withoutDuplicates(loadQuarantine(storage), entries).slice(-QUARANTINE_LIMIT);
  try {
    storage.setItem(QUARANTINE_KEY, JSON.stringify(kept));
  } catch {
    // Plné úložisko: karanténa sa nezapíše, appka beží ďalej.
  }
}
