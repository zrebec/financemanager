import { MAX_FREQUENCY, MAX_NAME_LENGTH } from './actions';
import { isValidIsoDate, isValidMonth, isWeekday } from './dates';
import { MAX_AMOUNT_CENTS } from './money';
import type { AppState, Item, MonthRecord, Payment } from './types';

export class ValidationError extends Error {
  readonly path: string;

  constructor(path: string, message?: string) {
    super(message ?? `Neplatná hodnota: ${path}`);
    this.name = 'ValidationError';
    this.path = path;
  }
}

// Kontrola jednej hodnoty; `path` hovorí, kde v stave leží (napr. 'items[0].name').
type Check = (value: unknown, path: string) => void;
// Každé pole typu musí mať kontrolu; iné polia sa neprijmú.
type Fields<T> = Readonly<Record<keyof T, Check>>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fieldPath(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

function rule(test: (value: unknown) => boolean): Check {
  return (value, path) => {
    if (!test(value)) throw new ValidationError(path);
  };
}

function integerIn(min: number, max: number): Check {
  return rule((value) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max);
}

function listOf(check: Check): Check {
  return (value, path) => {
    if (!Array.isArray(value)) throw new ValidationError(path);
    const list: readonly unknown[] = value;
    // Cyklus cez index prejde aj diery v poli (forEach ich preskočí).
    for (let index = 0; index < list.length; index += 1) check(list[index], `${path}[${index}]`);
  };
}

function recordOf<T>(fields: Fields<T>): Check {
  const entries = Object.entries<Check>(fields);
  const allowed = new Set(entries.map(([key]) => key));
  return (value, path) => {
    if (!isRecord(value)) throw new ValidationError(path);
    for (const key of Object.keys(value)) {
      if (!allowed.has(key)) throw new ValidationError(fieldPath(path, key), `Neznáme pole: ${fieldPath(path, key)}`);
    }
    for (const [key, check] of entries) check(value[key], fieldPath(path, key));
  };
}

const text = rule((value) => typeof value === 'string');
const textOrNull = rule((value) => value === null || typeof value === 'string');
const flag = rule((value) => typeof value === 'boolean');
const month = rule((value) => typeof value === 'string' && isValidMonth(value));
const isoDate = rule((value) => typeof value === 'string' && isValidIsoDate(value));
const weekday = rule((value) => value === null || isWeekday(value));
const amount = integerIn(1, MAX_AMOUNT_CENTS);
const name = rule((value) =>
  typeof value === 'string' && value === value.trim() && value.length >= 1 && value.length <= MAX_NAME_LENGTH);

const ITEM_FIELDS: Fields<Item> = {
  id: text,
  seriesId: text,
  month,
  name,
  amountCents: amount,
  frequency: integerIn(1, MAX_FREQUENCY),
  weekday,
  isTemplate: flag,
  createdAt: text,
  updatedAt: text,
  deletedAt: textOrNull,
};

const PAYMENT_FIELDS: Fields<Payment> = {
  id: text,
  itemId: text,
  paidOn: isoDate,
  amountCents: amount,
  createdAt: text,
  updatedAt: text,
  deletedAt: textOrNull,
};

const MONTH_FIELDS: Fields<MonthRecord> = {
  month,
  createdAt: text,
  updatedAt: text,
  leftoverDismissed: flag,
};

const checkShape = recordOf<AppState>({
  schemaVersion: rule((value) => value === 1),
  rev: integerIn(0, Number.POSITIVE_INFINITY),
  items: listOf(recordOf(ITEM_FIELDS)),
  payments: listOf(recordOf(PAYMENT_FIELDS)),
  months: listOf(recordOf(MONTH_FIELDS)),
});

function assertShape(value: unknown): asserts value is AppState {
  checkShape(value, '');
}

function checkUnique(values: string[], path: (index: number) => string): void {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value)) throw new ValidationError(path(index), `Opakuje sa: ${path(index)}`);
    seen.add(value);
  });
}

function checkKnown(values: string[], known: Set<string>, path: (index: number) => string): void {
  values.forEach((value, index) => {
    if (!known.has(value)) throw new ValidationError(path(index), `Odkaz nikam: ${path(index)}`);
  });
}

function checkReferences(state: AppState): void {
  const itemIds = state.items.map((item) => item.id);
  const months = state.months.map((record) => record.month);
  checkUnique(itemIds, (index) => `items[${index}].id`);
  checkUnique(state.payments.map((payment) => payment.id), (index) => `payments[${index}].id`);
  checkUnique(months, (index) => `months[${index}].month`);
  // Zaplatenie smie ukazovať aj na zmazanú položku.
  checkKnown(state.payments.map((payment) => payment.itemId), new Set(itemIds), (index) => `payments[${index}].itemId`);
  checkKnown(state.items.map((item) => item.month), new Set(months), (index) => `items[${index}].month`);
}

export function validateState(value: unknown): AppState {
  assertShape(value);
  checkReferences(value);
  return value;
}
