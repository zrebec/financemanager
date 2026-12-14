import { formatEur } from '../core/index';

// Tvary slova pre počet 1, pre 2 až 4 a pre 0 a 5 a viac (9.3).
export interface WordForms {
  readonly one: string;
  readonly few: string;
  readonly many: string;
}

// Počet so správnym tvarom slova, napr. „3 položky“.
export function countText(count: number, forms: WordForms): string {
  const few = count >= 2 && count <= 4;
  return `${count} ${count === 1 ? forms.one : few ? forms.few : forms.many}`;
}

// Text sumy riadku (item-amount) aj podnadpisu panelu (sheet-subtitle).
export function amountText(amountCents: number, frequency: number): string {
  const amount = formatEur(amountCents);
  return frequency === 1 ? amount : `${frequency} × ${amount}`;
}
