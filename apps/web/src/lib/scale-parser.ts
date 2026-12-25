'use client';

/**
 * Parser de etiquetas EAN-13 de balanzas electrónicas (Systel, Kretz, Toledo, Moretti, etc.),
 * detección de tramas USB HID / Keyboard Wedge y lector continuo por Web Serial API.
 *
 * Formato estándar Argentina:
 * - Prefijo `20`: 20 + PLU(5 dígitos) + Peso en gramos(5 dígitos) + dígito verificador
 *   Ej: `2000123002504` -> PLU `00123`, peso `0.250 kg`
 * - Prefijo `21`: 21 + PLU(5 dígitos) + Importe en centavos(5 dígitos) + dígito verificador
 *   Ej: `2100123035008` -> PLU `00123`, importe `$ 35.00`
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

export interface DetectedScaleReading {
  raw: string;
  source: 'BARCODE' | 'SCALE_TEXT' | 'WEB_SERIAL';
  /** Peso en la unidad detectada (por defecto kg) */
  weight: number;
  unit: 'kg' | 'g';
  /** PLU de 5 dígitos si provino de etiqueta EAN-13 */
  plu?: string;
  /** Importe total si provino de etiqueta prefijo 21 */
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

/**
 * Detecta si una cadena proveniente de un dispositivo HID (balanza USB teclado o lector de etiquetas)
 * corresponde a una lectura de balanza:
 * - Etiqueta EAN-13 de balanza (`20xxxxx...` o `21xxxxx...`)
 * - Trama estándar de balanza (`ST,GS,+00.450kg`, `WT:0.450`, `0.450kg`, `450g`, `+00.450`, `00.450`)
 */
export function parseScaleTextInput(raw: string): DetectedScaleReading | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 48) return null;

  // 1) Etiqueta EAN-13 de balanza (20 = peso, 21 = precio)
  const barcode = parseScaleBarcode(trimmed);
  if (barcode) {
    if (barcode.mode === 'WEIGHT' && barcode.weightKg && barcode.weightKg > 0) {
      return {
        raw: barcode.raw,
        source: 'BARCODE',
        weight: barcode.weightKg,
        unit: 'kg',
        plu: barcode.plu,
      };
    }
    if (barcode.mode === 'PRICE' && barcode.totalPrice && barcode.totalPrice > 0) {
      return {
        raw: barcode.raw,
        source: 'BARCODE',
        weight: 0,
        unit: 'kg',
        plu: barcode.plu,
        totalPrice: barcode.totalPrice,
      };
    }
  }

  // 2) Trama con unidad explícita (ej: "ST,GS,+00.450kg", "0.450 kg", "450g", "WT 1,250 kg")
  const explicitUnitMatch = trimmed.match(/(?:^|[\s,:+])(\d+[.,]\d{1,3}|\d+)\s*(kg|kgs|kilo|kilos|g|gr|grs)\b/i);
  if (explicitUnitMatch) {
    const val = parseFloat(explicitUnitMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0) {
      const unitToken = explicitUnitMatch[2].toLowerCase();
      const isGrams = unitToken === 'g' || unitToken === 'gr' || unitToken === 'grs';
      return {
        raw: trimmed,
        source: 'SCALE_TEXT',
        weight: Math.round(val * 1000) / 1000,
        unit: isGrams ? 'g' : 'kg',
      };
    }
  }

  // 3) Trama estándar de protocolo serial/HID sin unidad (ej: "ST,GS,+00.450", "WT:+0.350", "+00.450", "00.450")
  const protocolMatch = trimmed.match(/^(?:(?:ST|US|GS|NT|WT)[\s,:;=]*)*[+-]?\s*(\d{1,4}[.,]\d{2,3})$/i);
  if (protocolMatch) {
    const val = parseFloat(protocolMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0) {
      return {
        raw: trimmed,
        source: 'SCALE_TEXT',
        weight: Math.round(val * 1000) / 1000,
        unit: 'kg',
      };
    }
  }

  return null;
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

type SerialPortLike = {
  open: (o: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable?: ReadableStream<Uint8Array>;
};

type NavigatorSerialLike = {
  getPorts: () => Promise<SerialPortLike[]>;
  requestPort: () => Promise<SerialPortLike>;
};

/**
 * Lee una muestra puntual de peso desde una balanza conectada por USB/RS-232 (Web Serial API).
 * Soporta tramas estándar Systel/Kretz/Toledo (ej: "ST,GS,+00.250kg", "0.250", "00250").
 */
export async function readScaleWeightWebSerial(baudRate = 9600): Promise<number> {
  if (!isWebSerialSupported()) {
    throw new Error('Tu navegador no soporta Web Serial. Usá Chrome o Edge de escritorio.');
  }
  const navSerial = (navigator as unknown as { serial: NavigatorSerialLike }).serial;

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

export interface LiveScaleHandle {
  disconnect: () => Promise<void>;
}

/**
 * Abre una conexión continua por Web Serial API para Inventario/Mostrador.
 * Emite el peso en vivo (`onLiveWeight`) y dispara `onStableWeight` cuando el peso
 * se estabiliza en un valor > 0 distinto al último emitido (ideal para crear/cargar productos automáticamente).
 */
export async function connectLiveScaleWebSerial(opts: {
  baudRate?: number;
  requestNewPort?: boolean;
  onLiveWeight?: (kg: number) => void;
  onStableWeight: (kg: number) => void;
  onDisconnect?: (reason?: string) => void;
}): Promise<LiveScaleHandle> {
  if (!isWebSerialSupported()) {
    throw new Error('Tu navegador no soporta Web Serial. Usá Chrome o Edge de escritorio.');
  }
  const navSerial = (navigator as unknown as { serial: NavigatorSerialLike }).serial;
  const ports = await navSerial.getPorts();
  const port = opts.requestNewPort || ports.length === 0
    ? await navSerial.requestPort()
    : ports[0];

  await port.open({ baudRate: opts.baudRate ?? 9600 });
  const reader = port.readable?.getReader();
  if (!reader) {
    await port.close().catch(() => {});
    throw new Error('No se pudo iniciar la lectura de la balanza.');
  }

  let closed = false;
  let lastCandidate = 0;
  let stableHits = 0;
  let lastEmittedWeight = 0;
  let lastEmitAt = 0;

  const loop = async () => {
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (!closed) {
        const { value, done } = await reader.read();
        if (done || closed) break;
        if (!value) continue;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/[\r\n]+/);
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          const match = line.match(/(\d+[.,]\d{1,3})/);
          if (!match) continue;
          const kg = Math.round(parseFloat(match[1].replace(',', '.')) * 1000) / 1000;
          if (!Number.isFinite(kg) || kg < 0) continue;

          opts.onLiveWeight?.(kg);

          // Si el plato volvió a 0, reseteamos para permitir una nueva pesada del mismo peso
          if (kg <= 0.002) {
            lastCandidate = 0;
            stableHits = 0;
            lastEmittedWeight = 0;
            continue;
          }

          if (Math.abs(kg - lastCandidate) <= 0.003) {
            stableHits += 1;
          } else {
            lastCandidate = kg;
            stableHits = 1;
          }

          const isExplicitStable = /^ST\b/i.test(line);
          const now = Date.now();
          const changedEnough = Math.abs(kg - lastEmittedWeight) > 0.005 || now - lastEmitAt > 4000;

          if ((stableHits >= 2 || isExplicitStable) && changedEnough) {
            lastEmittedWeight = kg;
            lastEmitAt = now;
            opts.onStableWeight(kg);
          }
        }
      }
    } catch (err) {
      if (!closed) {
        opts.onDisconnect?.(err instanceof Error ? err.message : 'Balanza desconectada');
      }
    } finally {
      try { reader.releaseLock(); } catch {}
      try { await port.close(); } catch {}
      if (!closed) {
        closed = true;
        opts.onDisconnect?.();
      }
    }
  };

  void loop();

  return {
    disconnect: async () => {
      if (closed) return;
      closed = true;
      try { await reader.cancel(); } catch {}
      try { reader.releaseLock(); } catch {}
      try { await port.close(); } catch {}
    },
  };
}
