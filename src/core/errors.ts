export type DomainErrorCode =
  | 'INVALID_NAME' | 'INVALID_AMOUNT' | 'INVALID_FREQUENCY' | 'INVALID_WEEKDAY'
  | 'INVALID_MONTH' | 'INVALID_DATE'
  | 'FREQUENCY_BELOW_PAID' | 'ALREADY_PAID' | 'NOTHING_TO_UNDO'
  | 'ITEM_NOT_FOUND' | 'PAYMENT_NOT_FOUND' | 'MONTH_NOT_FOUND';

export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'DomainError';
    this.code = code;
  }
}
