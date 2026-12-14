export const MAX_AMOUNT_CENTS = 999_999_999;

const NBSP = '\u00a0';

export function parseAmount(text: string): number | null {
  // \s v JS zahŕňa aj U+00A0 a U+202F.
  const compact = text.replace(/\s/g, '');
  if (!/^\d{1,7}([.,]\d{0,2})?$/.test(compact)) return null;
  const [euros = '', fraction = ''] = compact.split(/[.,]/);
  return Number(euros) * 100 + Number(fraction.padEnd(2, '0'));
}

export function formatEur(cents: number): string {
  return `${formatCents(cents, NBSP)}${NBSP}€`;
}

export function formatAmountInput(cents: number): string {
  return formatCents(cents, '');
}

function formatCents(cents: number, thousandsSeparator: string): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const euros = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, thousandsSeparator);
  const rest = abs % 100;
  return rest === 0 ? `${sign}${euros}` : `${sign}${euros},${String(rest).padStart(2, '0')}`;
}
