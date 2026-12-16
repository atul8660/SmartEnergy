import crypto from 'crypto';

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateShortId(prefix = 'req'): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

