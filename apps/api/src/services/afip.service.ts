/**
 * Servicio de integración ARCA/AFIP — Factura Electrónica Argentina
 *
 * Soporta Factura B (tipo 6, Responsable Inscripto → Consumidor Final)
 * y Factura C (tipo 11, Monotributista → Consumidor Final / con CUIT).
 *
 * Modos de operación:
 *  ► SIMULACIÓN  — cuando no hay AfipConfig en DB para el tenant.
 *                  Genera CAE ficticio; ideal para desarrollo/demo.
 *  ► REAL        — cuando existe AfipConfig con cert/key válidos.
 *                  Llama al WSFE de ARCA usando @afipsdk/afip.js.
 */

// ── Types ─────────────────────────────────────────────────────────────────

/** Tipo de comprobante AFIP */
export type AfipInvoiceType = 'AFIP_B' | 'AFIP_C';

/** Credenciales AFIP del tenant (puede venir de DB o de vars de entorno) */
export interface AfipTenantConfig {
  cuit:        string;
  puntoVenta:  number;
  certContent: string;
  keyContent:  string;
  production:  boolean;
}

/** Resultado de emisión exitosa */
export interface AfipEmitResult {
  cae:           string;
  caeExpiry:     Date;
  invoiceNumber: number;
  invoiceType:   AfipInvoiceType;
}

/** Parámetros para emitir un comprobante */
export interface AfipEmitParams {
  saleId:       string;
  total:        number | { toString(): string };
  invoiceType:  AfipInvoiceType;
  /** CUIT del receptor (solo cuando DocTipo != 99) */
  recipientCuit?: string;
  /** Tipo doc receptor: 80=CUIT, 86=CUIL, 96=DNI, 99=Cons. Final */
  recipientDocType?: number;
  config:       AfipTenantConfig | null;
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

/** Número de comprobante AFIP por tipo:
 *  6  = Factura B (Resp. Inscripto emite a Consumidor Final / con CUIT)
 *  11 = Factura C (Monotributista emite a cualquier receptor)
 */
function cbteTypeForInvoice(type: AfipInvoiceType): number {
  return type === 'AFIP_B' ? 6 : 11;
}

// ── Mock emission ─────────────────────────────────────────────────────────

function mockEmission(type: AfipInvoiceType, saleId: string): AfipEmitResult {
  const cae = String(Math.floor(10000000000000 + Math.random() * 89999999999999));
  const caeExpiry = new Date();
  caeExpiry.setDate(caeExpiry.getDate() + 10);
  const invoiceNumber = Math.floor(Date.now() / 1000) % 100000 + 1;

  console.warn(`[AFIP] ⚠️  SIMULACIÓN — saleId=${saleId} tipo=${type} CAE=${cae}`);
  return { cae, caeExpiry, invoiceNumber, invoiceType: type };
}

// ── Real emission via WSFE (@afipsdk/afip.js) ────────────────────────────

async function realEmission(params: AfipEmitParams & { config: AfipTenantConfig }): Promise<AfipEmitResult> {
  const { config, total, invoiceType, recipientCuit, recipientDocType } = params;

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

  // Determinar doc receptor
  const docTipo = recipientDocType ?? 99;          // 99 = Consumidor final
  const docNro  = recipientCuit
    ? Number(recipientCuit.replace(/\D/g, ''))
    : 0;

  // ── Factura B: discrimina IVA 21% ────────────────────────────────────
  // ── Factura C: monto neto sin IVA ────────────────────────────────────
  const isFacturaB = invoiceType === 'AFIP_B';
  const impIVA     = isFacturaB ? parseFloat((totalNum - totalNum / 1.21).toFixed(2)) : 0;
  const impNeto    = isFacturaB ? parseFloat((totalNum / 1.21).toFixed(2)) : totalNum;

  const invoiceData: Record<string, unknown> = {
    CantReg:    1,
    PtoVta:     ptovta,
    CbteTipo:   cbteType,
    Concepto:   1,          // 1=Productos
    DocTipo:    docTipo,
    DocNro:     docNro,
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

  // Factura B requiere alícuotas de IVA
  if (isFacturaB) {
    invoiceData.Iva = {
      AlicIva: {
        Id:      5,         // 5 = 21%
        BaseImp: impNeto,
        Importe: impIVA,
      },
    };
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

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Emite un comprobante AFIP (Factura B o C) para una venta.
 * Si no hay config real del tenant → usa SIMULACIÓN automáticamente.
 */
export async function emitirComprobante(params: AfipEmitParams): Promise<AfipEmitResult> {
  if (!params.config) {
    return mockEmission(params.invoiceType, params.saleId);
  }
  return realEmission({ ...params, config: params.config });
}

/** @deprecated Alias por compatibilidad con código existente */
export async function emitirFacturaC(sale: {
  id: string; total: number | { toString(): string };
}): Promise<AfipEmitResult> {
  return emitirComprobante({
    saleId:      sale.id,
    total:       sale.total,
    invoiceType: 'AFIP_C',
    config:      null,        // siempre simulación cuando se llama por alias
  });
}
