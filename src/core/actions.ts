import { findItem, itemSummary, paymentsOfItem } from './calc';
import { assertIsoDate, isoDateOf, isWeekday } from './dates';
import { DomainError } from './errors';
import { MAX_AMOUNT_CENTS } from './money';
import { hasMonth } from './months';
import type { AppState, Ctx, IsoDate, Item, ItemInput, Month, Payment } from './types';

export const MAX_NAME_LENGTH = 60;
export const MAX_FREQUENCY = 31;

function isIntegerIn(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

function checkInput(input: ItemInput): ItemInput {
  const name = input.name.trim();
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) throw new DomainError('INVALID_NAME');
  if (!isIntegerIn(input.amountCents, 1, MAX_AMOUNT_CENTS)) throw new DomainError('INVALID_AMOUNT');
  if (!isIntegerIn(input.frequency, 1, MAX_FREQUENCY)) throw new DomainError('INVALID_FREQUENCY');
  if (input.weekday !== null && !isWeekday(input.weekday)) throw new DomainError('INVALID_WEEKDAY');
  return {
    name,
    amountCents: input.amountCents,
    frequency: input.frequency,
    weekday: input.weekday,
    isTemplate: input.isTemplate,
  };
}

function requireItem(state: AppState, itemId: string): Item {
  const item = findItem(state, itemId);
  if (item === null) throw new DomainError('ITEM_NOT_FOUND');
  return item;
}

function replaceItem(state: AppState, original: Item, next: Item): AppState {
  return { ...state, items: state.items.map((item) => (item === original ? next : item)) };
}

function replacePayment(state: AppState, original: Payment, next: Payment): AppState {
  return {
    ...state,
    payments: state.payments.map((payment) => (payment === original ? next : payment)),
  };
}

export function addItem(state: AppState, month: Month, input: ItemInput, ctx: Ctx): AppState {
  if (!hasMonth(state, month)) throw new DomainError('MONTH_NOT_FOUND');
  const valid = checkInput(input);
  const now = ctx.now.toISOString();
  const id = ctx.newId();
  const seriesId = ctx.newId();
  const item: Item = { id, seriesId, month, ...valid, createdAt: now, updatedAt: now, deletedAt: null };
  return { ...state, items: [...state.items, item] };
}

function hasSameValues(item: Item, input: ItemInput): boolean {
  return item.name === input.name
    && item.amountCents === input.amountCents
    && item.frequency === input.frequency
    && item.weekday === input.weekday
    && item.isTemplate === input.isTemplate;
}

export function updateItem(state: AppState, itemId: string, input: ItemInput, ctx: Ctx): AppState {
  const item = requireItem(state, itemId);
  const valid = checkInput(input);
  if (valid.frequency < paymentsOfItem(state, item.id).length) {
    throw new DomainError('FREQUENCY_BELOW_PAID');
  }
  if (hasSameValues(item, valid)) return state;
  return replaceItem(state, item, { ...item, ...valid, updatedAt: ctx.now.toISOString() });
}

export function deleteItem(state: AppState, itemId: string, ctx: Ctx): AppState {
  const item = requireItem(state, itemId);
  const now = ctx.now.toISOString();
  return replaceItem(state, item, { ...item, deletedAt: now, updatedAt: now });
}

export function restoreItem(state: AppState, itemId: string, ctx: Ctx): AppState {
  const item = state.items.find((candidate) => candidate.id === itemId);
  if (item === undefined) throw new DomainError('ITEM_NOT_FOUND');
  if (item.deletedAt === null) return state;
  return replaceItem(state, item, { ...item, deletedAt: null, updatedAt: ctx.now.toISOString() });
}

export function setTemplate(state: AppState, itemId: string, isTemplate: boolean, ctx: Ctx): AppState {
  const item = requireItem(state, itemId);
  if (item.isTemplate === isTemplate) return state;
  return replaceItem(state, item, { ...item, isTemplate, updatedAt: ctx.now.toISOString() });
}

export function payItem(
  state: AppState,
  itemId: string,
  ctx: Ctx,
  paidOn: IsoDate = isoDateOf(ctx.now),
): AppState {
  const item = requireItem(state, itemId);
  assertIsoDate(paidOn);
  if (itemSummary(state, item).fullyPaid) throw new DomainError('ALREADY_PAID');
  const now = ctx.now.toISOString();
  const payment: Payment = {
    id: ctx.newId(),
    itemId: item.id,
    paidOn,
    amountCents: item.amountCents,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  return { ...state, payments: [...state.payments, payment] };
}

export function undoLastPayment(state: AppState, itemId: string, ctx: Ctx): AppState {
  const item = requireItem(state, itemId);
  const last = paymentsOfItem(state, item.id).at(-1);
  if (last === undefined) throw new DomainError('NOTHING_TO_UNDO');
  const now = ctx.now.toISOString();
  return replacePayment(state, last, { ...last, deletedAt: now, updatedAt: now });
}

export function setPaymentDate(state: AppState, paymentId: string, paidOn: IsoDate, ctx: Ctx): AppState {
  const payment = state.payments.find((candidate) => candidate.id === paymentId && candidate.deletedAt === null);
  if (payment === undefined) throw new DomainError('PAYMENT_NOT_FOUND');
  assertIsoDate(paidOn);
  if (payment.paidOn === paidOn) return state;
  return replacePayment(state, payment, { ...payment, paidOn, updatedAt: ctx.now.toISOString() });
}
