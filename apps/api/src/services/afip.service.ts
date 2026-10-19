/**
 * Servicio de integración ARCA/AFIP — Factura Electrónica Argentina
 *
 * Soporta Factura A (tipo 1, B2B), Factura B (tipo 6, Consumidor Final)
 * y Factura C (tipo 11, Monotributista).
 *
 * Soporta IVA 21%, 10.5%, 27%, 0% (exento) por producto.
 *
 * Modos de operación:
 *  ► SIMULACIÓN  — cuando no hay AfipConfig en DB para el tenant.
 *  ► REAL        — cuando existe AfipConfig con cert/key válidos.
 */

// ── Types ─────────────────────────────────────────────────────────────────

export type AfipInvoiceType = 'AFIP_A' | 'AFIP_B' | 'AFIP_C';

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
}

export interface AfipEmitParams {
  saleId:      string;
  total:       number | { toString(): string };
  invoiceType: AfipInvoiceType;
  recipientCuit?: string;
  recipientDocType?: number;
  config:      AfipTenantConfig | null;
  ivaBreakdown?: Array<{ rate: number; baseAmount: number; taxAmount: number }>;
}

// ── Helpers ───────────────────────────────────────────────────────────────

function parseAfipDate(dateStr: string): Date {
  const year  = parseInt(dateStr.substring(0, 4), 10);
  const month = parseInt(dateStr.substring(4, 6), 10) - 1;
  const day   = parseInt(dateStr.substring(6, 8), 10);
  return new Date(year, month, day);
}

function todayAfipInt(): number {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return parseInt(`${y}${m}${dd}`, 10);
}

function cbteTypeForInvoice(type: AfipInvoiceType): number {
  if (type === 'AFIP_A') return 1;
  if (type === 'AFIP_B') return 6;
  return 11;
}

function afipIvaId(rate: number): number {
  if (rate === 21) return 5;
  if (rate === 10.5) return 4;
  if (rate === 27) return 6;
  return 3;
}

// ── Mock emission ─────────────────────────────────────────────────────────

function mockEmission(type: AfipInvoiceType, saleId: string): AfipEmitResult {
  const cae = String(Math.floor(10000000000000 + Math.random() * 89999999999999));
  const caeExpiry = new Date();
  caeExpiry.setDate(caeExpiry.getDate() + 10);
  const invoiceNumber = Math.floor(Date.now() / 1000) % 100000 + 1;

  console.warn(`[AFIP] SIMULACIÓN — saleId=${saleId} tipo=${type} CAE=${cae}`);
  return { cae, caeExpiry, invoiceNumber, invoiceType: type };
}

// ── Real emission via WSFE (@afipsdk/afip.js) ────────────────────────────

async function realEmission(params: AfipEmitParams & { config: AfipTenantConfig }): Promise<AfipEmitResult> {
  const { config, total, invoiceType, recipientCuit, recipientDocType, ivaBreakdown } = params;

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
  const totalNum    = Number(total.toString());

  const isFacturaA = invoiceType === 'AFIP_A';
  const isFacturaB = invoiceType === 'AFIP_B';
  const discriminaIVA = isFacturaA || isFacturaB;

  // Receptor: Factura A requiere CUIT obligatorio
  const docTipo = isFacturaA
    ? (recipientDocType ?? 80)
    : (recipientDocType ?? 99);
  const docNro = recipientCuit
    ? Number(recipientCuit.replace(/\D/g, ''))
    : (isFacturaA ? 0 : 0);

  let impNeto: number;
  let impIVA: number;
  let ivaArray: any;

  if (discriminaIVA && ivaBreakdown && ivaBreakdown.length > 0) {
    impNeto = 0;
    impIVA = 0;
    ivaArray = [];

    for (const group of ivaBreakdown) {
      if (group.taxAmount > 0) {
        ivaArray.push({
          AlicIva: {
            Id:      afipIvaId(group.rate),
            BaseImp: group.baseAmount,
            Importe: group.taxAmount,
          },
        });
      }
      impNeto += group.baseAmount + group.taxAmount;
      impIVA += group.taxAmount;
    }

    impNeto = parseFloat(impNeto.toFixed(2));
    impIVA = parseFloat(impIVA.toFixed(2));

    if (ivaArray.length === 0) {
      impNeto = totalNum;
      impIVA = 0;
    }
  } else if (discriminaIVA) {
    impIVA  = parseFloat((totalNum - totalNum / 1.21).toFixed(2));
    impNeto = parseFloat((totalNum / 1.21).toFixed(2));
    ivaArray = [{
      AlicIva: {
        Id: 5,
        BaseImp: impNeto,
        Importe: impIVA,
      },
    }];
  } else {
    impNeto = totalNum;
    impIVA = 0;
    ivaArray = undefined;
  }

  const invoiceData: Record<string, unknown> = {
    CantReg:    1,
    PtoVta:     ptovta,
    CbteTipo:   cbteType,
    Concepto:   1,
    DocTipo:    docTipo,
    DocNro:     docNro,
    // parche: 5 = Consumidor Final solo si DocTipo es 99; con otro DocTipo falta la condición frente al IVA del cliente
    ...(Number(docTipo) === 99 ? { CondicionIVAReceptorId: 5 } : {}),
    CbteDesde:  nextVoucher,
    CbteHasta:  nextVoucher,
    CbteFch:    todayAfipInt(),
    ImpTotal:   totalNum,
    ImpTotConc: 0,
    ImpNeto:    impNeto,
    ImpOpEx:    0,
    ImpIVA:     impIVA,
    ImpTrib:    0,
    MonId:      'PES',
    MonCotiz:   1,
  };

  if (ivaArray) {
    invoiceData.Iva = ivaArray;
  }

  const result = await afip.ElectronicBilling.createVoucher(invoiceData) as {
    CAE: string; CAEFchVto: string;
  };

  return {
    cae:           result.CAE,
    caeExpiry:     parseAfipDate(result.CAEFchVto),
    invoiceNumber: nextVoucher,
    invoiceType,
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
      const isRetryable =
        err?.message?.includes('ECONNREFUSED') ||
        err?.message?.includes('ETIMEDOUT') ||
        err?.message?.includes('ENOTFOUND') ||
        err?.message?.includes('500') ||
        err?.message?.includes('502') ||
        err?.message?.includes('503') ||
        err?.message?.includes('timeout') ||
        err?.message?.includes('socket hang up');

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

export async function validateAfipCredentials(config: AfipTenantConfig): Promise<{ valid: boolean; error?: string }> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const AfipLib = require('@afipsdk/afip.js');
    const afip = new AfipLib({
      CUIT:       Number(config.cuit),
      cert:       config.certContent,
      key:        config.keyContent,
      production: config.production,
    });
    await afip.ElectronicBilling.getLastVoucher(config.puntoVenta, 6);
    return { valid: true };
  } catch (err: any) {
    return { valid: false, error: err.message || 'Error al validar credenciales' };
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
