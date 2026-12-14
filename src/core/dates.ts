import { DomainError } from './errors';
import type { IsoDate, Month, Weekday } from './types';

const MONTH_NAMES = [
  'Január', 'Február', 'Marec', 'Apríl', 'Máj', 'Jún',
  'Júl', 'August', 'September', 'Október', 'November', 'December',
] as const;

const SHORT_MONTHS = [4, 6, 9, 11];

const WEEKDAY_SHORT: Record<Weekday, string> = {
  1: 'Po', 2: 'Ut', 3: 'St', 4: 'Št', 5: 'Pi', 6: 'So', 7: 'Ne',
};

const WEEKDAY_EVERY: Record<Weekday, string> = {
  1: 'každý pondelok',
  2: 'každý utorok',
  3: 'každú stredu',
  4: 'každý štvrtok',
  5: 'každý piatok',
  6: 'každú sobotu',
  7: 'každú nedeľu',
};

// Tvary pre počet 1, pre 2 až 4 a pre ostatné.
const WEEKDAY_FORMS: Record<Weekday, readonly [string, string, string]> = {
  1: ['pondelok', 'pondelky', 'pondelkov'],
  2: ['utorok', 'utorky', 'utorkov'],
  3: ['streda', 'stredy', 'stried'],
  4: ['štvrtok', 'štvrtky', 'štvrtkov'],
  5: ['piatok', 'piatky', 'piatkov'],
  6: ['sobota', 'soboty', 'sobôt'],
  7: ['nedeľa', 'nedele', 'nedieľ'],
};

export function isValidMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const month = value.slice(0, 7);
  const day = Number(value.slice(8));
  return isValidMonth(month) && day >= 1 && day <= daysInMonth(month);
}

export function isWeekday(value: unknown): value is Weekday {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 7;
}

export function assertMonth(value: string): void {
  if (!isValidMonth(value)) throw new DomainError('INVALID_MONTH');
}

export function assertIsoDate(value: string): void {
  if (!isValidIsoDate(value)) throw new DomainError('INVALID_DATE');
}

function assertWeekday(value: Weekday): void {
  if (!isWeekday(value)) throw new DomainError('INVALID_WEEKDAY');
}

function monthParts(month: Month): { year: number; month: number } {
  assertMonth(month);
  return { year: Number(month.slice(0, 4)), month: Number(month.slice(5)) };
}

function dateParts(date: IsoDate): { year: number; month: number; day: number } {
  assertIsoDate(date);
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8)),
  };
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

function formatMonth(year: number, month: number): string {
  return `${pad(year, 4)}-${pad(month, 2)}`;
}

export function monthOf(date: Date): Month {
  const month = formatMonth(date.getFullYear(), date.getMonth() + 1);
  // Neplatný Date dá 'NaN', rok mimo 0000 až 9999 iný počet číslic.
  if (!isValidMonth(month)) throw new DomainError('INVALID_DATE');
  return month;
}

export function isoDateOf(date: Date): IsoDate {
  return `${monthOf(date)}-${pad(date.getDate(), 2)}`;
}

export function addMonths(month: Month, delta: number): Month {
  const parts = monthParts(month);
  const index = parts.year * 12 + parts.month - 1 + delta;
  const year = Math.floor(index / 12);
  const result = formatMonth(year, index - year * 12 + 1);
  if (!isValidMonth(result)) throw new DomainError('INVALID_MONTH');
  return result;
}

export function daysInMonth(month: Month): number {
  const { year, month: monthNumber } = monthParts(month);
  if (monthNumber === 2) return isLeapYear(year) ? 29 : 28;
  return SHORT_MONTHS.includes(monthNumber) ? 30 : 31;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function countWeekdayInMonth(month: Month, weekday: Weekday): number {
  const days = daysInMonth(month);
  assertWeekday(weekday);
  // Počet dní od 1. v mesiaci po prvý výskyt hľadaného dňa.
  const offset = (weekday - firstWeekday(month) + 7) % 7;
  return Math.floor((days - 1 - offset) / 7) + 1;
}

function firstWeekday(month: Month): number {
  const { year, month: monthNumber } = monthParts(month);
  // setUTCFullYear zvládne aj roky 0 až 99 a nezávisí od časovej zóny.
  const date = new Date(0);
  date.setUTCFullYear(year, monthNumber - 1, 1);
  const day = date.getUTCDay();
  return day === 0 ? 7 : day;
}

export function monthLabel(month: Month): string {
  const { year, month: monthNumber } = monthParts(month);
  return `${MONTH_NAMES[monthNumber - 1]} ${year}`;
}

export function formatDay(date: IsoDate): string {
  const { month, day } = dateParts(date);
  return `${day}. ${month}.`;
}

export function formatDate(date: IsoDate): string {
  const { year, month, day } = dateParts(date);
  return `${day}. ${month}. ${year}`;
}

export function weekdayShort(weekday: Weekday): string {
  assertWeekday(weekday);
  return WEEKDAY_SHORT[weekday];
}

export function weekdayEvery(weekday: Weekday): string {
  assertWeekday(weekday);
  return WEEKDAY_EVERY[weekday];
}

export function weekdayCount(weekday: Weekday, count: number): string {
  assertWeekday(weekday);
  const [one, few, many] = WEEKDAY_FORMS[weekday];
  const form = count === 1 ? one : count >= 2 && count <= 4 ? few : many;
  return `${count} ${form}`;
}
