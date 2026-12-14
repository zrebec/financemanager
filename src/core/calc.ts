import type { AppState, Draft, Item, ItemSummary, Month, Payment, Summary } from './types';

export function emptyState(): AppState {
  return { schemaVersion: 1, rev: 0, items: [], payments: [], months: [] };
}

export function findItem(state: AppState, itemId: string): Item | null {
  return state.items.find((item) => item.id === itemId && item.deletedAt === null) ?? null;
}

export function itemsOfMonth(state: AppState, month: Month): Item[] {
  return state.items.filter((item) => item.month === month && item.deletedAt === null);
}

export function paymentsOfItem(state: AppState, itemId: string): Payment[] {
  return state.payments.filter((payment) => payment.itemId === itemId && payment.deletedAt === null);
}

function remainingOf(amountCents: number, frequency: number, paidCount: number): number {
  return amountCents * Math.max(0, frequency - paidCount);
}

export function itemSummary(state: AppState, item: Item): ItemSummary {
  const payments = paymentsOfItem(state, item.id);
  const paidCount = payments.length;
  const paidCents = payments.reduce((total, payment) => total + payment.amountCents, 0);
  const remainingCents = remainingOf(item.amountCents, item.frequency, paidCount);
  return {
    totalCents: paidCents + remainingCents,
    paidCents,
    remainingCents,
    paidCount,
    fullyPaid: paidCount >= item.frequency,
  };
}

function draftRemaining(draft: Draft, paidCount: number): number {
  return remainingOf(draft.amountCents ?? 0, draft.frequency, paidCount);
}

export function monthSummary(state: AppState, month: Month, draft?: Draft): Summary {
  let paidCents = 0;
  let remainingCents = 0;
  for (const item of itemsOfMonth(state, month)) {
    const summary = itemSummary(state, item);
    paidCents += summary.paidCents;
    remainingCents += draft?.itemId === item.id
      ? draftRemaining(draft, summary.paidCount)
      : summary.remainingCents;
  }
  if (draft?.itemId === null) remainingCents += draftRemaining(draft, 0);
  return { totalCents: paidCents + remainingCents, paidCents, remainingCents };
}

export function sortedItems(state: AppState, month: Month): Item[] {
  const open: Item[] = [];
  const done: Item[] = [];
  for (const item of itemsOfMonth(state, month)) {
    (itemSummary(state, item).fullyPaid ? done : open).push(item);
  }
  return [...open, ...done];
}
