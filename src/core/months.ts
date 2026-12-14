import { findItem, itemsOfMonth, monthSummary } from './calc';
import { addMonths, assertMonth, countWeekdayInMonth } from './dates';
import { DomainError } from './errors';
import type { AppState, Ctx, Item, Month, MonthNav, PreviewItem, Summary } from './types';

// Reťazce 'YYYY-MM' sa dajú triediť a porovnávať priamo.
function recordedMonths(state: AppState): Month[] {
  return state.months.map((record) => record.month).sort();
}

function latestBefore(state: AppState, month: Month): Month | null {
  return recordedMonths(state).filter((recorded) => recorded < month).at(-1) ?? null;
}

export function hasMonth(state: AppState, month: Month): boolean {
  return state.months.some((record) => record.month === month);
}

export function latestMonth(state: AppState): Month | null {
  return recordedMonths(state).at(-1) ?? null;
}

export function previewItems(state: AppState, month: Month): PreviewItem[] {
  assertMonth(month);
  const source = latestBefore(state, month);
  if (source === null) return [];
  return itemsOfMonth(state, source)
    .filter((item) => item.isTemplate)
    .map((item) => ({
      seriesId: item.seriesId,
      name: item.name,
      amountCents: item.amountCents,
      frequency: item.weekday === null ? item.frequency : countWeekdayInMonth(month, item.weekday),
      weekday: item.weekday,
    }));
}

export function ensureMonth(state: AppState, month: Month, ctx: Ctx): AppState {
  assertMonth(month);
  if (hasMonth(state, month)) return state;
  const now = ctx.now.toISOString();
  const copies = previewItems(state, month).map((preview): Item => ({
    id: ctx.newId(),
    seriesId: preview.seriesId,
    month,
    name: preview.name,
    amountCents: preview.amountCents,
    frequency: preview.frequency,
    weekday: preview.weekday,
    isTemplate: true,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }));
  return {
    ...state,
    items: [...state.items, ...copies],
    months: [...state.months, { month, createdAt: now, updatedAt: now, leftoverDismissed: false }],
  };
}

export function previewSummary(state: AppState, month: Month): Summary {
  const total = previewItems(state, month)
    .reduce((sum, item) => sum + item.amountCents * item.frequency, 0);
  return { totalCents: total, paidCents: 0, remainingCents: total };
}

export function monthNav(state: AppState, viewed: Month): MonthNav {
  assertMonth(viewed);
  const months = recordedMonths(state);
  const latest = months.at(-1);
  if (latest === undefined) return { kind: 'preview', prev: null, next: null };
  if (months.includes(viewed)) {
    return {
      kind: 'real',
      prev: months.filter((month) => month < viewed).at(-1) ?? null,
      next: months.find((month) => month > viewed) ?? addMonths(viewed, 1),
    };
  }
  if (viewed < latest) throw new DomainError('MONTH_NOT_FOUND');
  const before = addMonths(viewed, -1);
  return {
    kind: 'preview',
    prev: before > latest ? before : latest,
    next: viewed < addMonths(latest, 12) ? addMonths(viewed, 1) : null,
  };
}

export function leftovers(
  state: AppState,
  current: Month,
): Array<{ month: Month; remainingCents: number }> {
  assertMonth(current);
  return state.months
    .filter((record) => record.month < current && !record.leftoverDismissed)
    .map((record) => record.month)
    .sort()
    .reverse()
    .map((month) => ({ month, remainingCents: monthSummary(state, month).remainingCents }))
    .filter((leftover) => leftover.remainingCents > 0);
}

export function dismissLeftover(state: AppState, month: Month, ctx: Ctx): AppState {
  const record = state.months.find((candidate) => candidate.month === month);
  if (record === undefined) throw new DomainError('MONTH_NOT_FOUND');
  if (record.leftoverDismissed) return state;
  const next = { ...record, leftoverDismissed: true, updatedAt: ctx.now.toISOString() };
  return { ...state, months: state.months.map((candidate) => (candidate === record ? next : candidate)) };
}

export function canToggleTemplate(state: AppState, itemId: string): boolean {
  const item = findItem(state, itemId);
  return item !== null && item.month === latestMonth(state);
}
