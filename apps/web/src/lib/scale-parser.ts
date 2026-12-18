'use client';

/**
 * Parser de etiquetas EAN-13 de balanzas electrónicas (Systel, Kretz, Toledo, etc.)
 * y lector opcional en vivo por Web Serial API.
 *
 * Formato estándar Argentina:
 * - Prefijo `20`: 20 + PLU(5 dígitos) + Peso en gramos(5 dígitos) + dígito verificador
 *   Ej: `2000123002504` -> PLU `00123`, peso `0.250 kg`
 * - Prefijo `21`: 21 + PLU(5 dígitos) + Importe en centavos(5 dígitos) + dígito verificador
 *   Ej: `2100123035008` -> PLU `00123`, importe `$ 35.00` (o en pesos según balanza)
 */

export interface ParsedScaleBarcode {
  raw: string;
  mode: 'WEIGHT' | 'PRICE';
  plu: string;
  /** Peso en kg si mode === 'WEIGHT' */
  weightKg?: number;
  /** Importe total en ARS si mode === 'PRICE' */
  totalPrice?: number;
}

export function parseScaleBarcode(rawCode: string): ParsedScaleBarcode | null {
  const digits = rawCode.replace(/\D/g, '');
  if (digits.length !== 13) return null;
  const prefix = digits.slice(0, 2);
  if (prefix !== '20' && prefix !== '21') return null;

  const plu = digits.slice(2, 7);
  const valuePart = parseInt(digits.slice(7, 12), 10);
  if (Number.isNaN(valuePart) || valuePart <= 0) return null;

  if (prefix === '20') {
    return {
      raw: digits,
      mode: 'WEIGHT',
      plu,
      weightKg: Math.round((valuePart / 1000) * 1000) / 1000,
    };
  }

  return {
    raw: digits,
    mode: 'PRICE',
    plu,
    totalPrice: Math.round((valuePart / 100) * 100) / 100,
  };
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

/**
 * Lee una muestra de peso desde una balanza conectada por USB/RS-232 (Web Serial API).
 * Soporta tramas estándar Systel/Kretz/Toledo (ej: "ST,GS,+00.250kg", "0.250", "00250").
 */
export async function readScaleWeightWebSerial(baudRate = 9600): Promise<number> {
  if (!isWebSerialSupported()) {
    throw new Error('Tu navegador no soporta Web Serial. Usá Chrome o Edge de escritorio.');
  }
  const navSerial = (navigator as unknown as {
    serial: {
      getPorts: () => Promise<Array<{ open: (o: { baudRate: number }) => Promise<void>; close: () => Promise<void>; readable?: ReadableStream<Uint8Array> }>>;
      requestPort: () => Promise<{ open: (o: { baudRate: number }) => Promise<void>; close: () => Promise<void>; readable?: ReadableStream<Uint8Array> }>;
    };
  }).serial;

  const ports = await navSerial.getPorts();
  const port = ports[0] ?? (await navSerial.requestPort());
  await port.open({ baudRate });

  const reader = port.readable?.getReader();
  if (!reader) {
    await port.close().catch(() => {});
    throw new Error('No se pudo abrir el stream de lectura de la balanza.');
  }

  try {
    const decoder = new TextDecoder();
    let buffer = '';
    const deadline = Date.now() + 3500;
    while (Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        buffer += decoder.decode(value, { stream: true });
        const match = buffer.match(/(\d+[.,]\d{1,3})/);
        if (match) {
          const parsed = parseFloat(match[1].replace(',', '.'));
          if (!Number.isNaN(parsed) && parsed > 0) {
            return Math.round(parsed * 1000) / 1000;
          }
        }
      }
    }
    throw new Error('No se recibió un peso válido de la balanza. Verificá que haya mercadería en el plato.');
  } finally {
    try { await reader.cancel(); } catch {}
    try { reader.releaseLock(); } catch {}
    try { await port.close(); } catch {}
  }
}
