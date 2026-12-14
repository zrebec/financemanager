import { isoDateOf, ValidationError, validateState } from '../core/index';
import type { AppState } from '../core/index';
import { isRecord } from '../core/validate';

export type ImportErrorCode = 'NOT_JSON' | 'NOT_BACKUP' | 'UNSUPPORTED_VERSION' | 'INVALID_DATA';

export class ImportError extends Error {
  readonly code: ImportErrorCode;

  constructor(code: ImportErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'ImportError';
    this.code = code;
  }
}

const APP_ID = 'financemanager';
const SCHEMA_VERSION = 1;

export function exportJson(state: AppState, now: Date): string {
  const backup = { app: APP_ID, schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), state };
  return JSON.stringify(backup, null, 2);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ImportError('NOT_JSON');
  }
}

export function importJson(text: string): AppState {
  const backup = parseJson(text);
  if (!isRecord(backup) || backup.app !== APP_ID) throw new ImportError('NOT_BACKUP');
  if (backup.schemaVersion !== SCHEMA_VERSION) throw new ImportError('UNSUPPORTED_VERSION');
  try {
    return validateState(backup.state);
  } catch (error) {
    if (error instanceof ValidationError) throw new ImportError('INVALID_DATA', error.message);
    throw error;
  }
}

export function backupFileName(now: Date): string {
  return `vydavky-${isoDateOf(now)}.json`;
}
