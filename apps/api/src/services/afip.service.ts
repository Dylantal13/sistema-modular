/**
 * Servicio de integración ARCA/AFIP — Factura Electrónica Argentina (WSFEv1)
 *
 * Soporta:
 *  - Factura A (1), Factura B (6), Factura C (11)
 *  - Nota de Crédito A (3), Nota de Crédito B (8), Nota de Crédito C (13) con CbtesAsoc
 *  - Alícuotas de IVA: 21%, 10.5%, 27% y 0% (exento) por producto
 *  - CondicionIVAReceptorId obligatorio (RG ARCA 5616)
 *  - Generación de URL de Código QR oficial (RG AFIP 4892)
 *
 * Modos de operación:
 *  ► SIMULACIÓN  — cuando no hay AfipConfig en DB para el tenant.
 *  ► REAL        — cuando existe AfipConfig con cert/key válidos.
 */

// ── Types ─────────────────────────────────────────────────────────────────

export type AfipInvoiceType = 'AFIP_A' | 'AFIP_B' | 'AFIP_C' | 'NC_A' | 'NC_B' | 'NC_C';

export interface AfipTenantConfig {
  cuit:        string;
  puntoVenta:  number;
  certContent: string;
  keyContent:  string;
  production:  boolean;
}

export interface AfipEmitResult {
  cae:           string;
  caeExpiry:     Date;
  invoiceNumber: number;
  invoiceType:   AfipInvoiceType;
  cbteType:      number;
}

export interface AfipAssociatedVoucher {
  tipo:   number;
  ptoVta: number;
  nro:    number;
}

export interface AfipEmitParams {
  saleId:                string;
  total:                 number | { toString(): string };
  invoiceType:           AfipInvoiceType;
  recipientCuit?:        string;
  recipientDocType?:     number;
  condicionIvaReceptor?: number;
  associatedVoucher?:    AfipAssociatedVoucher;
  config:                AfipTenantConfig | null;
  ivaBreakdown?:         Array<{ rate: number; baseAmount: number; taxAmount: number }>;
}

// ── Helpers ───────────────────────────────────────────────────────────────

function parseAfipDate(dateStr: string): Date {
  const year  = parseInt(dateStr.substring(0, 4), 10);
  const month = parseInt(dateStr.substring(4, 6), 10) - 1;
  const day   = parseInt(dateStr.substring(6, 8), 10);
  return new Date(year, month, day);
}

function getArgentinaDateParts(date: Date = new Date()): { y: string; m: string; d: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? String(date.getUTCFullYear());
  const m = parts.find((p) => p.type === 'month')?.value ?? String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = parts.find((p) => p.type === 'day')?.value ?? String(date.getUTCDate()).padStart(2, '0');
  return { y, m, d };
}

export function todayAfipInt(date: Date = new Date()): number {
  const { y, m, d } = getArgentinaDateParts(date);
  return parseInt(`${y}${m}${d}`, 10);
}

/** Valida formato y dígito verificador Módulo 11 de CUIT/CUIL argentino */
export function isValidArgentineCuit(raw: string): boolean {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length !== 11) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * weights[i];
  }
  const mod = 11 - (sum % 11);
  const expected = mod === 11 ? 0 : mod === 10 ? 9 : mod;
  return Number(digits[10]) === expected;
}

export function cbteTypeForInvoice(type: AfipInvoiceType): number {
  switch (type) {
    case 'AFIP_A': return 1;
    case 'AFIP_B': return 6;
    case 'AFIP_C': return 11;
    case 'NC_A':   return 3;
    case 'NC_B':   return 8;
    case 'NC_C':   return 13;
  }
}

export function creditNoteTypeFor(docType: string): AfipInvoiceType | null {
  if (docType === 'AFIP_A') return 'NC_A';
  if (docType === 'AFIP_B') return 'NC_B';
  if (docType === 'AFIP_C') return 'NC_C';
  return null;
}

function afipIvaId(rate: number): number {
  if (rate === 21) return 5;
  if (rate === 10.5) return 4;
  if (rate === 27) return 6;
  return 3;
}

/**
 * Construye la URL oficial del Código QR de ARCA/AFIP (RG 4892).
 */
export function buildAfipQrUrl(params: {
  cuit:          string | number;
  puntoVenta:    number;
  cbteType:      number;
  invoiceNumber: number;
  total:         number;
  date:          Date;
  cae:           string;
  recipientDocType?: number;
  recipientDoc?:     string | null;
}): string {
  const { y, m, d } = getArgentinaDateParts(params.date);

  const payload: Record<string, unknown> = {
    ver:      1,
    fecha:    `${y}-${m}-${d}`,
    cuit:     Number(String(params.cuit).replace(/\D/g, '')),
    ptoVta:   params.puntoVenta,
    tipoCmp:  params.cbteType,
    nroCmp:   params.invoiceNumber,
    importe:  Number(params.total.toFixed(2)),
    moneda:   'PES',
    ctz:      1,
    tipoCodAut: 'E',
    codAut:   Number(params.cae),
  };

  if (params.recipientDoc) {
    const cleanDoc = Number(params.recipientDoc.replace(/\D/g, ''));
    if (cleanDoc > 0) {
      payload.tipoDocRec = params.recipientDocType ?? (String(cleanDoc).length === 11 ? 80 : 96);
      payload.nroDocRec  = cleanDoc;
    }
  }

  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64');
  return `https://www.afip.gob.ar/fe/qr/?p=${encoded}`;
}

// ── Mock emission ─────────────────────────────────────────────────────────

function mockEmission(type: AfipInvoiceType, saleId: string): AfipEmitResult {
  const cae = String(Math.floor(10000000000000 + Math.random() * 89999999999999));
  const caeExpiry = new Date();
  caeExpiry.setDate(caeExpiry.getDate() + 10);
  const invoiceNumber = Math.floor(Date.now() / 1000) % 100000 + 1;

  console.warn(`[AFIP] SIMULACIÓN — saleId=${saleId} tipo=${type} CAE=${cae}`);
  return { cae, caeExpiry, invoiceNumber, invoiceType: type, cbteType: cbteTypeForInvoice(type) };
}

// ── Real emission via WSFE (@afipsdk/afip.js) ────────────────────────────

async function realEmission(params: AfipEmitParams & { config: AfipTenantConfig }): Promise<AfipEmitResult> {
  const {
    config, total, invoiceType, recipientCuit, recipientDocType,
    condicionIvaReceptor, associatedVoucher, ivaBreakdown,
  } = params;

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const AfipLib = require('@afipsdk/afip.js');

  const afip = new AfipLib({
    CUIT:       Number(config.cuit),
    cert:       config.certContent,
    key:        config.keyContent,
    production: config.production,
  });

  const cbteType    = cbteTypeForInvoice(invoiceType);
  const ptovta      = config.puntoVenta;
  const lastVoucher = await afip.ElectronicBilling.getLastVoucher(ptovta, cbteType) as number;
  const nextVoucher = lastVoucher + 1;
  const totalNum    = parseFloat(Number(total.toString()).toFixed(2));

  const isTypeA = invoiceType === 'AFIP_A' || invoiceType === 'NC_A';
  const isTypeB = invoiceType === 'AFIP_B' || invoiceType === 'NC_B';
  const discriminaIVA = isTypeA || isTypeB;

  const cleanDocNro = recipientCuit ? Number(recipientCuit.replace(/\D/g, '')) : 0;
  const docTipo = recipientDocType ?? (
    isTypeA ? 80 : (cleanDocNro > 0 ? (String(cleanDocNro).length === 11 ? 80 : 96) : 99)
  );
  const docNro = docTipo === 99 ? 0 : cleanDocNro;

  // RG ARCA 5616 — CondicionIVAReceptorId obligatorio (1=RI, 4=Exento, 5=Consumidor Final, 6=Monotributo)
  const condIvaRec = condicionIvaReceptor ?? (isTypeA ? 1 : 5);

  let impNeto = 0;
  let impIVA = 0;
  let impOpEx = 0;
  let ivaArray: Array<{ Id: number; BaseImp: number; Importe: number }> | undefined;

  if (discriminaIVA && ivaBreakdown && ivaBreakdown.length > 0) {
    ivaArray = [];

    for (const group of ivaBreakdown) {
      if (group.rate === 0) {
        impOpEx += group.baseAmount;
      } else {
        ivaArray.push({
          Id:      afipIvaId(group.rate),
          BaseImp: parseFloat(group.baseAmount.toFixed(2)),
          Importe: parseFloat(group.taxAmount.toFixed(2)),
        });
        impNeto += group.baseAmount;
        impIVA  += group.taxAmount;
      }
    }

    impNeto = parseFloat(impNeto.toFixed(2));
    impIVA  = parseFloat(impIVA.toFixed(2));
    impOpEx = parseFloat(impOpEx.toFixed(2));

    // Compensar diferencia de centavos por redondeo para cumplir ImpTotal == ImpNeto + ImpIVA + ImpOpEx
    const diff = parseFloat((totalNum - (impNeto + impIVA + impOpEx)).toFixed(2));
    if (diff !== 0) {
      if (ivaArray.length > 0) {
        impNeto = parseFloat((impNeto + diff).toFixed(2));
        ivaArray[0].BaseImp = parseFloat((ivaArray[0].BaseImp + diff).toFixed(2));
      } else {
        impOpEx = parseFloat((impOpEx + diff).toFixed(2));
      }
    }

    if (ivaArray.length === 0) {
      ivaArray = undefined;
    }
  } else if (discriminaIVA) {
    impNeto = parseFloat((totalNum / 1.21).toFixed(2));
    impIVA  = parseFloat((totalNum - impNeto).toFixed(2));
    ivaArray = [{
      Id:      5,
      BaseImp: impNeto,
      Importe: impIVA,
    }];
  } else {
    // Factura C / NC C (Monotributo): no discrimina IVA
    impNeto = totalNum;
    impIVA  = 0;
    impOpEx = 0;
    ivaArray = undefined;
  }

  const invoiceData: Record<string, unknown> = {
    CantReg:               1,
    PtoVta:                ptovta,
    CbteTipo:              cbteType,
    Concepto:              1,
    DocTipo:               docTipo,
    DocNro:                docNro,
    CondicionIVAReceptorId: condIvaRec,
    CbteDesde:             nextVoucher,
    CbteHasta:             nextVoucher,
    CbteFch:               todayAfipInt(),
    ImpTotal:              totalNum,
    ImpTotConc:            0,
    ImpNeto:               impNeto,
    ImpOpEx:               impOpEx,
    ImpIVA:                impIVA,
    ImpTrib:               0,
    MonId:                 'PES',
    MonCotiz:              1,
  };

  if (ivaArray) {
    invoiceData.Iva = ivaArray;
  }

  if (associatedVoucher) {
    invoiceData.CbtesAsoc = [{
      Tipo:   associatedVoucher.tipo,
      PtoVta: associatedVoucher.ptoVta,
      Nro:    associatedVoucher.nro,
    }];
  }

  const result = await afip.ElectronicBilling.createVoucher(invoiceData) as {
    CAE: string; CAEFchVto: string;
  };

  return {
    cae:           result.CAE,
    caeExpiry:     parseAfipDate(result.CAEFchVto),
    invoiceNumber: nextVoucher,
    invoiceType,
    cbteType,
  };
}

// ── Retry wrapper ─────────────────────────────────────────────────────────

async function realEmissionWithRetry(
  params: AfipEmitParams & { config: AfipTenantConfig },
  maxRetries = 3,
): Promise<AfipEmitResult> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await realEmission(params);
    } catch (err: any) {
      lastError = err;
      // Solo reintentar errores previos a la autorización (evita emitir doble CAE ante ETIMEDOUT/socket hang up)
      const isRetryable =
        err?.message?.includes('ECONNREFUSED') ||
        err?.message?.includes('ENOTFOUND') ||
        err?.message?.includes('502') ||
        err?.message?.includes('503');

      if (!isRetryable || attempt === maxRetries) throw lastError;

      const delay = Math.min(1000 * Math.pow(2, attempt), 8000);
      console.warn(`[AFIP] Reintento ${attempt + 1}/${maxRetries} en ${delay}ms...`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  throw lastError;
}

// ── Public API ────────────────────────────────────────────────────────────

export async function emitirComprobante(params: AfipEmitParams): Promise<AfipEmitResult> {
  if (!params.config) {
    return mockEmission(params.invoiceType, params.saleId);
  }
  return realEmissionWithRetry({ ...params, config: params.config });
}

export async function validateAfipCredentials(config: AfipTenantConfig): Promise<{
  valid: boolean;
  lastVoucherC?: number;
  lastVoucherB?: number;
  error?: string;
}> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const AfipLib = require('@afipsdk/afip.js');
    const afip = new AfipLib({
      CUIT:       Number(config.cuit),
      cert:       config.certContent,
      key:        config.keyContent,
      production: config.production,
    });
    const [lastB, lastC] = await Promise.all([
      afip.ElectronicBilling.getLastVoucher(config.puntoVenta, 6).catch(() => undefined),
      afip.ElectronicBilling.getLastVoucher(config.puntoVenta, 11).catch(() => undefined),
    ]);
    if (lastB === undefined && lastC === undefined) {
      throw new Error('No se pudo consultar el último comprobante en ARCA');
    }
    return { valid: true, lastVoucherB: lastB, lastVoucherC: lastC };
  } catch (err: any) {
    return { valid: false, error: err?.message || 'Error al validar credenciales con ARCA' };
  }
}

/**
 * Calcula el IVA de los items de una venta y devuelve el breakdown para AFIP.
 * Agrupa items por alícuota de IVA.
 */
export function calculateIvaBreakdown(items: Array<{
  subtotal: number;
  ivaRate?: string | null;
}>): Array<{ rate: number; baseAmount: number; taxAmount: number }> {
  const groups = new Map<number, { baseAmount: number; taxAmount: number }>();

  for (const item of items) {
    const rate = item.ivaRate === 'IVA_105' ? 10.5
      : item.ivaRate === 'IVA_27' ? 27
      : item.ivaRate === 'IVA_0' ? 0
      : 21;

    let base: number;
    let tax: number;

    if (rate === 0) {
      base = item.subtotal;
      tax = 0;
    } else {
      base = item.subtotal / (1 + rate / 100);
      tax = item.subtotal - base;
    }

    const existing = groups.get(rate) || { baseAmount: 0, taxAmount: 0 };
    groups.set(rate, {
      baseAmount: parseFloat((existing.baseAmount + base).toFixed(2)),
      taxAmount: parseFloat((existing.taxAmount + tax).toFixed(2)),
    });
  }

  return Array.from(groups.entries()).map(([rate, data]) => ({
    rate,
    baseAmount: data.baseAmount,
    taxAmount: data.taxAmount,
  }));
}

/** @deprecated Alias por compatibilidad */
export async function emitirFacturaC(sale: {
  id: string; total: number | { toString(): string };
}): Promise<AfipEmitResult> {
  return emitirComprobante({
    saleId:      sale.id,
    total:       sale.total,
    invoiceType: 'AFIP_C',
    config:      null,
  });
}
