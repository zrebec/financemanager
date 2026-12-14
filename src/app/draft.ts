import {
  countWeekdayInMonth,
  findItem,
  formatAmountInput,
  hasMonth,
  itemSummary,
  latestMonth,
  monthLabel,
  parseAmount,
  weekdayCount,
} from '../core/index';
import type { AppState, Draft, Item, ItemInput, Month, Weekday } from '../core/index';
import type { SavedDraft } from '../storage/index';

// Hodnoty polí formulára tak, ako ich zadal používateľ (8.1).
export interface EditorFields {
  name: string;
  amountText: string;
  frequencyText: string;
  weekday: Weekday | null;
  isTemplate: boolean;
}

// Čo formulár upravuje. Počíta sa pri otvorení.
export interface EditorSession {
  readonly mode: 'new' | 'edit';
  readonly month: Month;
  readonly itemId: string | null;
  readonly paidCount: number;
  readonly templateVisible: boolean;
}

export interface Editing {
  readonly session: EditorSession;
  readonly fields: EditorFields;
}

export type EditorField = 'name' | 'amount' | 'frequency';

export type FieldCheck =
  | { readonly ok: true; readonly input: ItemInput }
  | { readonly ok: false; readonly field: EditorField; readonly message: string };

const MAX_FREQUENCY = 31;

function integerOf(text: string): number | null {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

function parseFrequency(text: string): number | null {
  const value = integerOf(text);
  return value !== null && value >= 1 && value <= MAX_FREQUENCY ? value : null;
}

// Suma 0 sa berie ako neplatná (8.3, 8.5).
function positiveAmount(text: string): number | null {
  const cents = parseAmount(text);
  return cents === 0 ? null : cents;
}

export function draftOf(fields: EditorFields, itemId: string | null): Draft {
  return {
    itemId,
    amountCents: positiveAmount(fields.amountText),
    frequency: parseFrequency(fields.frequencyText) ?? 1,
  };
}

export function checkFields(fields: EditorFields, paidCount: number): FieldCheck {
  if (fields.name.trim() === '') return { ok: false, field: 'name', message: 'Zadaj názov.' };
  const amountCents = positiveAmount(fields.amountText);
  if (amountCents === null) {
    return { ok: false, field: 'amount', message: 'Zadaj sumu väčšiu ako 0, napríklad 40 alebo 21,99.' };
  }
  const frequency = parseFrequency(fields.frequencyText);
  if (frequency === null) return { ok: false, field: 'frequency', message: 'Počet musí byť 1 až 31.' };
  if (frequency < paidCount) {
    return {
      ok: false,
      field: 'frequency',
      message: `Počet nemôže byť menší, ako je už zaplatené (${paidCount}).`,
    };
  }
  return {
    ok: true,
    input: { name: fields.name, amountCents, frequency, weekday: fields.weekday, isTemplate: fields.isTemplate },
  };
}

export function minFrequency(session: EditorSession): number {
  return Math.max(1, session.paidCount);
}

// Neplatný text sa berie ako 1, rovnako ako pri živej sume.
export function stepFrequency(text: string, delta: number, min: number): number {
  return Math.min(MAX_FREQUENCY, Math.max(min, (integerOf(text) ?? 1) + delta));
}

export function weekdayFrequency(month: Month, weekday: Weekday, min: number): number {
  return Math.max(min, countWeekdayInMonth(month, weekday));
}

export function weekdayHint(month: Month, weekday: Weekday): string {
  return `${monthLabel(month)} má ${weekdayCount(weekday, countWeekdayInMonth(month, weekday))}.`;
}

function sessionOf(state: AppState, month: Month, item: Item | null): EditorSession {
  return {
    mode: item === null ? 'new' : 'edit',
    month,
    itemId: item?.id ?? null,
    paidCount: item === null ? 0 : itemSummary(state, item).paidCount,
    templateVisible: latestMonth(state) === month,
  };
}

// Skryté pole šablóny: nová položka nie je šablóna, upravovaná si hodnotu ponechá (8.2).
function editingOf(state: AppState, month: Month, item: Item | null, fields: EditorFields): Editing {
  const session = sessionOf(state, month, item);
  const isTemplate = session.templateVisible ? fields.isTemplate : (item?.isTemplate ?? false);
  return { session, fields: { ...fields, isTemplate } };
}

export function newEditing(state: AppState, month: Month): Editing {
  return editingOf(state, month, null, {
    name: '',
    amountText: '',
    frequencyText: '1',
    weekday: null,
    isTemplate: false,
  });
}

export function itemEditing(state: AppState, item: Item): Editing {
  return editingOf(state, item.month, item, {
    name: item.name,
    amountText: formatAmountInput(item.amountCents),
    frequencyText: String(item.frequency),
    weekday: item.weekday,
    isTemplate: item.isTemplate,
  });
}

// Uložený draft sa otvorí, iba ak jeho mesiac má záznam a upravovaná položka ešte existuje (8.6).
export function restoredEditing(state: AppState, saved: SavedDraft): Editing | null {
  if (!hasMonth(state, saved.month)) return null;
  const fields: EditorFields = {
    name: saved.name,
    amountText: saved.amountText,
    frequencyText: saved.frequencyText,
    weekday: saved.weekday,
    isTemplate: saved.isTemplate,
  };
  if (saved.mode === 'new') return editingOf(state, saved.month, null, fields);
  const item = saved.itemId === null ? null : findItem(state, saved.itemId);
  if (item === null || item.month !== saved.month) return null;
  return editingOf(state, saved.month, item, fields);
}

export function savedDraftOf(session: EditorSession, fields: EditorFields): SavedDraft {
  return { mode: session.mode, month: session.month, itemId: session.itemId, ...fields };
}
