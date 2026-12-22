import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const SEPARATOR = ':';

let cachedSecret: string | null = null;
let cachedKey: Buffer | null = null;

function deriveKey(): Buffer {
  const secret = process.env.API_SECRET_KEY;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('API_SECRET_KEY no configurada o demasiado corta para cifrado');
    }
  }
  const effective = secret || 'dev-only-insecure-secret-key-min-32-chars!!';
  if (cachedKey && cachedSecret === effective) {
    return cachedKey;
  }
  cachedSecret = effective;
  cachedKey = crypto.pbkdf2Sync(effective, 'sistema-modular-salt', 100000, 32, 'sha512');
  return cachedKey;
}

export function encryptSecret(plaintext: string): string {
  const key = deriveKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    iv.toString('hex'),
    encrypted.toString('hex'),
    authTag.toString('hex'),
  ].join(SEPARATOR);
}

export function decryptSecret(encoded: string): string {
  const key = deriveKey();
  const parts = encoded.split(SEPARATOR);
  if (parts.length !== 3) {
    throw new Error('Formato de dato encriptado inválido');
  }

  const [ivHex, encryptedHex, authTagHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const encrypted = Buffer.from(encryptedHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}
