/**
 * Validación estricta de archivos codificados en Base64 / Data URLs
 * Verifica prefijo MIME permitido (whitelist) y magic bytes del buffer decodificado.
 * Previene Stored XSS (SVG/HTML) y abuso de memoria.
 */

export type AllowedUploadKind = 'image' | 'image_or_pdf' | 'pdf';

const ALLOWED_MIMES: Record<AllowedUploadKind, Set<string>> = {
  image: new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']),
  image_or_pdf: new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']),
  pdf: new Set(['application/pdf']),
};

function matchesMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 4) return false;
  switch (mime) {
    case 'image/jpeg':
    case 'image/jpg':
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/png':
      return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    case 'image/webp':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'image/gif':
      return buf.subarray(0, 4).toString('ascii') === 'GIF8';
    case 'application/pdf':
      return buf.subarray(0, 5).toString('ascii') === '%PDF-';
    default:
      return false;
  }
}

export interface UploadValidationResult {
  ok: boolean;
  mime?: string;
  byteLength?: number;
  error?: string;
}

export function validateDataUrlUpload(
  input: string,
  kind: AllowedUploadKind,
  maxBytes: number = 4 * 1024 * 1024
): UploadValidationResult {
  if (!input || typeof input !== 'string') {
    return { ok: false, error: 'Archivo vacío o inválido' };
  }

  // Permitir URLs HTTPS externas seguras para logos/avatares cuando kind === 'image'
  if (kind === 'image' && /^https:\/\//i.test(input)) {
    if (input.length > 2048) return { ok: false, error: 'URL de imagen demasiado larga' };
    return { ok: true, mime: 'external/https', byteLength: 0 };
  }

  const match = input.match(/^data:([a-z0-9.+\/-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) {
    return { ok: false, error: 'Formato de archivo inválido (se esperaba Data URL Base64 válido)' };
  }

  const mime = match[1].toLowerCase();
  if (!ALLOWED_MIMES[kind].has(mime)) {
    return { ok: false, error: `Tipo de archivo no permitido (${mime}). Solo formatos seguros.` };
  }

  const rawBase64 = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.floor((rawBase64.length * 3) / 4);
  if (estimatedBytes > maxBytes) {
    return { ok: false, error: `El archivo supera el tamaño máximo permitido (${Math.round(maxBytes / (1024 * 1024))} MB)` };
  }

  const headerBuf = Buffer.from(rawBase64.slice(0, 64), 'base64');
  if (!matchesMagicBytes(headerBuf, mime)) {
    return { ok: false, error: 'El contenido del archivo no coincide con el tipo declarado' };
  }

  return { ok: true, mime, byteLength: estimatedBytes };
}

export function validateRawBase64Upload(
  rawBase64: string,
  kind: AllowedUploadKind,
  maxBytes: number = 4 * 1024 * 1024
): UploadValidationResult {
  if (!rawBase64 || typeof rawBase64 !== 'string') {
    return { ok: false, error: 'Archivo vacío o inválido' };
  }
  if (rawBase64.startsWith('data:')) {
    return validateDataUrlUpload(rawBase64, kind, maxBytes);
  }
  const clean = rawBase64.replace(/\s+/g, '');
  const estimatedBytes = Math.floor((clean.length * 3) / 4);
  if (estimatedBytes > maxBytes) {
    return { ok: false, error: `El archivo supera el límite de ${Math.round(maxBytes / (1024 * 1024))} MB` };
  }
  const headerBuf = Buffer.from(clean.slice(0, 64), 'base64');
  for (const mime of ALLOWED_MIMES[kind]) {
    if (matchesMagicBytes(headerBuf, mime)) {
      return { ok: true, mime, byteLength: estimatedBytes };
    }
  }
  return { ok: false, error: 'Contenido binario no reconocido o tipo no permitido' };
}
