import crypto from 'crypto';

export function generateIdempotencyKey(): string {
  return `ik_${crypto.randomUUID()}`;
}

export function validateIdempotencyKey(key: string): boolean {
  return typeof key === 'string' && key.length >= 10 && key.length <= 100;
}
