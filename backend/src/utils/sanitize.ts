import { AppError } from './errors.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'newpassword',
  'token',
  'refreshtoken',
  'accesstoken',
  'refresh_hash',
  'token_hash',
  'secret',
  'apikey',
  'credential',
  'credentialhash',
  'credential_hash',
  'authorization',
  'x-device-key',
]);

/**
 * Recursively reject keys starting with '$' or containing '.' to prevent
 * MongoDB operator injection even if a caller passes nested objects into
 * scalar or body fields.
 */
export function assertNoMongoOperators(value: unknown, path = 'body'): void {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoMongoOperators(item, `${path}[${idx}]`));
    return;
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.')) {
        throw new AppError(
          400,
          'INVALID_INPUT',
          `Disallowed key syntax in ${path}`
        );
      }
      assertNoMongoOperators(val, `${path}.${key}`);
    }
  }
}

/**
 * Redacts sensitive fields before writing audit logs or diagnostic logs.
 */
export function redactSecrets(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) return input.map(redactSecrets);
  if (typeof input === 'object' && !(input instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSecrets(v);
      }
    }
    return out;
  }
  return input;
}

/**
 * Protects CSV cell values against spreadsheet formula injection (Section 21).
 */
export function csvSafeCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

