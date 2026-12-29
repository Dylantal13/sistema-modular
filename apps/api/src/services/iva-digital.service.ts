import { prisma } from '../lib/prisma';

/**
 * Generador oficial de Libro IVA Digital (RG AFIP 4597 / ARCA),
 * Rentas Provinciales (formato ATM Misiones SR-311 CSV / genérico)
 * y Percepción IVA (formato SICORE RG 2233).
 */

const padNum = (n: number | string, len: number) =>
  String(n).replace(/\D/g, '').slice(-len).padStart(len, '0');

const padAmt = (val: number, len = 15, signed = false) => {
  const cents = Math.round(Math.abs(val) * 100);
  if (signed && val < 0) {
    return '-' + String(cents).padStart(len - 1, '0').slice(-(len - 1));
  }
  return String(cents).padStart(len, '0').slice(-len);
};

const padText = (s: string, len: number) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .slice(0, len)
    .padEnd(len, ' ');

const fmtAfipDate = (d: Date) => {
  const ar = new Date(d.getTime() - 3 * 3600_000);
  const y = ar.getUTCFullYear();
  const m = String(ar.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ar.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
};

const fmtDashDate = (d: Date) => {
  const ar = new Date(d.getTime() - 3 * 3600_000);
  const y = ar.getUTCFullYear();
  const m = String(ar.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ar.getUTCDate()).padStart(2, '0');
  return `${day}-${m}-${y}`;
};

const fmtHumanDate = (d: Date) => {
  const ar = new Date(d.getTime() - 3 * 3600_000);
  const y = ar.getUTCFullYear();
  const m = String(ar.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ar.getUTCDate()).padStart(2, '0');
  return `${day}/${m}/${y}`;
};

const fmtCuitDashed = (digits: string) => {
  const d = digits.replace(/\D/g, '');
  if (d.length !== 11) return d;
  return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
};

const DOC_TYPE_CODE: Record<string, string> = {
  AFIP_A: '001',
  AFIP_B: '006',
  AFIP_C: '011',
  NC_A:   '003',
  NC_B:   '008',
  NC_C:   '013',
  FA:     '001',
  FB:     '006',
  FC:     '011',
};

const RENTAS_DOC_CODE: Record<string, string> = {
  AFIP_A: 'FA_A',
  AFIP_B: 'FA_B',
  AFIP_C: 'FA_C',
  NC_A:   'NC_A',
  NC_B:   'NC_B',
  NC_C:   'NC_C',
};

const CREDIT_NOTE_TYPES = new Set(['NC_A', 'NC_B', 'NC_C']);

const IVA_RATE_MAP: Record<string, { code: string; pct: number }> = {
  IVA_0:   { code: '0003', pct: 0 },
  IVA_105: { code: '0004', pct: 10.5 },
  IVA_21:  { code: '0005', pct: 21 },
  IVA_27:  { code: '0006', pct: 27 },
};

export interface IvaDigitalExportResult {
  month: string;
  from: string;
  to: string;
  type: 'ventas' | 'compras';
  province: string | null;
  taxCondition: string;
  isPerceptionAgent: boolean;
  count: number;
  rentasCount: number;
  percepcionIvaCount: number;
  warnings: string[];
  cbteFilename: string;
  alicuotasFilename: string;
  rentasFilename: string;
  percepcionIvaFilename: string;
  cbteTxt: string;
  alicuotasTxt: string;
  rentasTxt: string;
  percepcionIvaTxt: string;
  excelRows: Array<Record<string, string | number>>;
  alicuotasRows: Array<Record<string, string | number>>;
  rentasRows: Array<Record<string, string | number>>;
  percepcionIvaRows: Array<Record<string, string | number>>;
}

export async function buildIvaDigitalExport(
  tenantId: string,
  period: { month?: string; from?: string; to?: string },
  type: 'ventas' | 'compras',
): Promise<IvaDigitalExportResult> {
  const now = new Date();
  const fallbackMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let start: Date;
  let end: Date;
  let labelSlug: string;
  let fromIso: string;
  let toIso: string;

  if (period.from && period.to && /^\d{4}-\d{2}-\d{2}$/.test(period.from) && /^\d{4}-\d{2}-\d{2}$/.test(period.to)) {
    start = new Date(`${period.from}T00:00:00.000-03:00`);
    end = new Date(`${period.to}T23:59:59.999-03:00`);
    fromIso = period.from;
    toIso = period.to;
    labelSlug = `${period.from}_a_${period.to}`;
  } else {
    const m = period.month && /^\d{4}-\d{2}$/.test(period.month) ? period.month : fallbackMonth;
    const [yStr, mStr] = m.split('-');
    const year = parseInt(yStr, 10);
    const mon = parseInt(mStr, 10);
    start = new Date(Date.UTC(year, mon - 1, 1, 3, 0, 0));
    end = new Date(Date.UTC(year, mon, 0, 26, 59, 59, 999));
    fromIso = `${m}-01`;
    const lastDay = new Date(year, mon, 0).getDate();
    toIso = `${m}-${String(lastDay).padStart(2, '0')}`;
    labelSlug = m;
  }

  const [afipCfg, tenantRow] = await Promise.all([
    prisma.afipConfig.findUnique({
      where: { tenantId },
      select: { puntoVenta: true, cuit: true },
    }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { taxCondition: true, iibbRate: true, deliveryConfig: true },
    }),
  ]);

  const defaultPtoVta = afipCfg?.puntoVenta ?? 1;
  const issuerCuit = (afipCfg?.cuit ?? '').replace(/\D/g, '') || null;
  const taxCondition = tenantRow?.taxCondition ?? 'MONOTRIBUTO';
  const dCfg = (tenantRow?.deliveryConfig ?? null) as Record<string, any> | null;
  const province = typeof dCfg?.province === 'string' ? dCfg.province : null;
  const isPerceptionAgent = taxCondition === 'RESPONSABLE_INSCRIPTO' && Boolean(dCfg?.isPerceptionAgent);
  const perceptionIibbRate = isPerceptionAgent
    ? Number(dCfg?.perceptionIibbRate ?? 3.31)
    : 0;
  const perceptionIvaRate = isPerceptionAgent
    ? Number(dCfg?.perceptionIvaRate ?? 0)
    : 0;
  const useCuitPerceptionRates = isPerceptionAgent && Boolean(dCfg?.useCuitPerceptionRates);
  const cuitRateMap = new Map<string, number>();
  if (useCuitPerceptionRates && Array.isArray(dCfg?.cuitPerceptionRates)) {
    for (const entry of dCfg.cuitPerceptionRates) {
      const digits = String(entry?.cuit ?? '').replace(/\D/g, '');
      const rate = Number(entry?.rate);
      if (digits.length === 11 && Number.isFinite(rate) && rate >= 0 && rate <= 25) {
        cuitRateMap.set(digits, rate);
      }
    }
  }

  const warnings: string[] = [];
  if (!issuerCuit || issuerCuit.length !== 11) {
    warnings.push('No tenés un CUIT válido configurado en Facturación ARCA (Configuración → Integraciones).');
  }
  const cbteLines: string[] = [];
  const aliLines: string[] = [];
  const rentasLines: string[] = [];
  const percIvaLines: string[] = [];
  const excelRows: Array<Record<string, string | number>> = [];
  const alicuotasRows: Array<Record<string, string | number>> = [];
  const rentasRows: Array<Record<string, string | number>> = [];
  const percepcionIvaRows: Array<Record<string, string | number>> = [];

  if (type === 'ventas') {
    const docs = await prisma.saleDocument.findMany({
      where: {
        tenantId,
        createdAt: { gte: start, lte: end },
        docType: { in: ['AFIP_A', 'AFIP_B', 'AFIP_C', 'NC_A', 'NC_B', 'NC_C'] },
        sale: { deletedAt: null },
      },
      include: {
        sale: {
          include: {
            items: { include: { product: { select: { ivaRate: true } } } },
            documents: {
              where: { docType: { in: ['AFIP_A', 'AFIP_B', 'AFIP_C'] } },
              select: { docType: true, invoiceNumber: true, createdAt: true, recipientDoc: true },
              take: 1,
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    for (const doc of docs) {
      const isCreditNote = CREDIT_NOTE_TYPES.has(doc.docType);
      const cbteTipo = DOC_TYPE_CODE[doc.docType] ?? '006';
      const ptoVta = padNum(defaultPtoVta, 5);
      const nro = padNum(doc.invoiceNumber ?? 0, 20);
      const total = Number(doc.sale?.total ?? 0);
      const rawDoc = (doc.recipientDoc ?? '').replace(/\D/g, '');
      const docTipo = rawDoc.length === 11 ? '80' : rawDoc.length >= 7 ? '96' : '99';
      const docNro = docTipo === '99' ? padNum('0', 20) : padNum(rawDoc, 20);
      const name = padText(doc.recipientName || 'CONSUMIDOR FINAL', 30);

      const isTypeC = doc.docType === 'AFIP_C' || doc.docType === 'NC_C';
      const isTypeA = doc.docType === 'AFIP_A' || doc.docType === 'NC_A';
      const buckets = new Map<string, { code: string; pct: number; net: number; iva: number }>();

      // Si es agente de percepción y la factura tiene CUIT (80), resolver alícuota provincial (por CUIT si aplica, o general)
      const effectivePercIibbRate =
        !isTypeC && isPerceptionAgent && docTipo === '80'
          ? (useCuitPerceptionRates && cuitRateMap.has(rawDoc) ? cuitRateMap.get(rawDoc)! : perceptionIibbRate)
          : 0;
      const applyPercIibb = effectivePercIibbRate > 0;
      const applyPercIva = isTypeA && isPerceptionAgent && perceptionIvaRate > 0 && docTipo === '80';

      if (!isTypeC && doc.sale?.items?.length) {
        const itemsSum = doc.sale.items.reduce((acc, it) => acc + Number(it.subtotal), 0);
        const scaleFactor = itemsSum > 0 && total >= 0 ? total / itemsSum : 1;
        for (const it of doc.sale.items) {
          const rateKey = it.product?.ivaRate || 'IVA_21';
          const info = IVA_RATE_MAP[rateKey] ?? IVA_RATE_MAP.IVA_21;
          const lineTotal = Number(it.subtotal) * scaleFactor;
          const denom = 1 + info.pct / 100 + (applyPercIibb ? effectivePercIibbRate / 100 : 0) + (applyPercIva ? perceptionIvaRate / 100 : 0);
          const net = denom > 0 ? lineTotal / denom : lineTotal;
          const iva = net * (info.pct / 100);
          const prev = buckets.get(info.code) ?? { code: info.code, pct: info.pct, net: 0, iva: 0 };
          prev.net += net;
          prev.iva += iva;
          buckets.set(info.code, prev);
        }
      } else if (!isTypeC) {
        const denom = 1.21 + (applyPercIibb ? effectivePercIibbRate / 100 : 0) + (applyPercIva ? perceptionIvaRate / 100 : 0);
        const net = total / denom;
        buckets.set('0005', { code: '0005', pct: 21, net, iva: net * 0.21 });
      }

      // Redondeo exacto al centavo para que ARCA RG 4597 valide Total === Neto + IVA + Percepciones
      for (const b of buckets.values()) {
        b.net = Math.round(b.net * 100) / 100;
        b.iva = Math.round(b.iva * 100) / 100;
      }
      let totalNet = Math.round(Array.from(buckets.values()).reduce((a, b) => a + b.net, 0) * 100) / 100;
      const totalIva = Math.round(Array.from(buckets.values()).reduce((a, b) => a + b.iva, 0) * 100) / 100;
      let percIibbAmt = applyPercIibb ? Math.round(totalNet * (effectivePercIibbRate / 100) * 100) / 100 : 0;
      const percIvaAmt = applyPercIva ? Math.round(totalNet * (perceptionIvaRate / 100) * 100) / 100 : 0;

      if (!isTypeC && buckets.size > 0) {
        const computedSum = Math.round((totalNet + totalIva + percIibbAmt + percIvaAmt) * 100) / 100;
        const diff = Math.round((Math.round(total * 100) / 100 - computedSum) * 100) / 100;
        if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.05) {
          if (applyPercIibb && percIibbAmt + diff >= 0) {
            percIibbAmt = Math.round((percIibbAmt + diff) * 100) / 100;
          } else {
            const firstBucket = buckets.values().next().value;
            if (firstBucket && firstBucket.net + diff >= 0) {
              firstBucket.net = Math.round((firstBucket.net + diff) * 100) / 100;
              totalNet = Math.round((totalNet + diff) * 100) / 100;
            }
          }
        }
      }
      const cantAlicuotas = isTypeC ? '0' : String(Math.max(1, buckets.size));
      const codOperacion = isTypeC ? 'N' : '0';

      if (!doc.cae) {
        warnings.push(`Comprobante ${doc.docType} #${doc.invoiceNumber ?? '-'} sin CAE registrado.`);
      }

      const signedTotal = isCreditNote ? -Math.abs(total) : total;
      const signedPercIibb = isCreditNote ? -Math.abs(percIibbAmt) : percIibbAmt;
      const signedPercIva = isCreditNote ? -Math.abs(percIvaAmt) : percIvaAmt;

      // 1) Línea RG 4597 Ventas Comprobantes (266 chars)
      const cbteLine = [
        fmtAfipDate(doc.createdAt),
        cbteTipo,
        ptoVta,
        nro,
        nro,
        docTipo,
        docNro,
        name,
        padAmt(signedTotal, 15, true),
        padAmt(0),
        padAmt(0),
        padAmt(0),
        padAmt(signedPercIva, 15, true),  // percepciones impuestos nacionales (IVA)
        padAmt(signedPercIibb, 15, true), // percepciones IIBB
        padAmt(0),
        padAmt(0),
        'PES',
        '0001000000',
        cantAlicuotas,
        codOperacion,
        padAmt(0),
        fmtAfipDate(doc.createdAt),
      ].join('');
      cbteLines.push(cbteLine);

      excelRows.push({
        Fecha: fmtHumanDate(doc.createdAt),
        Tipo: doc.docType,
        'Cod. AFIP': cbteTipo,
        'Pto. Venta': defaultPtoVta,
        Numero: doc.invoiceNumber ?? 0,
        Receptor: doc.recipientName || 'Consumidor Final',
        'CUIT / DNI': rawDoc || '0',
        'Neto Gravado': Math.round((isTypeC ? total : totalNet) * 100) / 100,
        IVA: Math.round((isTypeC ? 0 : totalIva) * 100) / 100,
        'Perc. IIBB': percIibbAmt,
        'Perc. IVA': percIvaAmt,
        Total: Math.round(total * 100) / 100,
        CAE: doc.cae ?? '',
      });

      // 2) Línea RG 4597 Alícuotas (62 chars)
      if (!isTypeC) {
        for (const b of buckets.values()) {
          aliLines.push([cbteTipo, ptoVta, nro, padAmt(b.net), b.code, padAmt(b.iva)].join(''));
          alicuotasRows.push({
            Tipo: doc.docType,
            'Pto. Venta': defaultPtoVta,
            Numero: doc.invoiceNumber ?? 0,
            'Alícuota %': b.pct,
            'Neto Gravado': Math.round(b.net * 100) / 100,
            'IVA Liquidado': Math.round(b.iva * 100) / 100,
          });
        }
      }

      // 3) Línea Rentas (ATM Misiones SR-311 CSV 11 columnas exactas)
      if (applyPercIibb && percIibbAmt > 0) {
        const rentasDocCode = RENTAS_DOC_CODE[doc.docType] ?? 'FA_A';
        const compNum = `${defaultPtoVta}${doc.invoiceNumber ?? 0}`;
        const cuitDashed = fmtCuitDashed(rawDoc);
        const origDoc = isCreditNote ? doc.sale?.documents?.[0] : null;
        const origCols = origDoc
          ? [
              RENTAS_DOC_CODE[origDoc.docType] ?? 'FA_A',
              `${defaultPtoVta}${origDoc.invoiceNumber ?? 0}`,
              fmtDashDate(origDoc.createdAt),
              fmtCuitDashed(origDoc.recipientDoc || rawDoc),
            ]
          : ['', '', '', ''];

        rentasLines.push(
          [
            fmtDashDate(doc.createdAt),
            rentasDocCode,
            compNum,
            name,
            cuitDashed,
            totalNet.toFixed(2),
            effectivePercIibbRate.toFixed(2),
            ...origCols,
          ].join(','),
        );
        rentasRows.push({
          Fecha: fmtHumanDate(doc.createdAt),
          Tipo: rentasDocCode,
          Comprobante: compNum,
          Cliente: (doc.recipientName || 'Consumidor Final').trim(),
          CUIT: cuitDashed,
          'Base Imponible': Math.round(totalNet * 100) / 100,
          'Alícuota %': effectivePercIibbRate,
          'Percepción IIBB': percIibbAmt,
          ...(origDoc ? { 'Comp. Asociado': `${RENTAS_DOC_CODE[origDoc.docType] ?? 'FA_A'} ${defaultPtoVta}${origDoc.invoiceNumber ?? 0}` } : {}),
        });
      }

      // 4) Línea Percepción IVA (formato SICORE RG 2233)
      if (applyPercIva && percIvaAmt > 0) {
        const sicoreLine = [
          '01',                                    // Cód. comprobante (01=Factura)
          fmtHumanDate(doc.createdAt),             // Fecha emisión DD/MM/YYYY
          padNum(`${defaultPtoVta}${doc.invoiceNumber ?? 0}`, 16),
          padAmt(total, 16),                       // Importe comprobante
          '0767',                                  // Cód. impuesto (767 = IVA Percepciones)
          '493',                                   // Cód. régimen RG 2408/5329
          '2',                                     // Cód. operación (2 = Percepción)
          padAmt(totalNet, 14),                    // Base de cálculo
          fmtHumanDate(doc.createdAt),             // Fecha retención/percepción
          '01',                                    // Cód. condición
          '0',                                     // Retención practicada a sujetos suspendidos
          padAmt(percIvaAmt, 14),                  // Importe percepción
          '000000',                                // % exclusión
          fmtHumanDate(doc.createdAt),             // Fecha publicación
          '80',                                    // Tipo doc retenido (CUIT)
          padNum(rawDoc, 20),                      // CUIT
          padNum(0, 14),                           // Nro certificado original
        ].join('');
        percIvaLines.push(sicoreLine);
        percepcionIvaRows.push({
          Fecha: fmtHumanDate(doc.createdAt),
          Tipo: doc.docType,
          'Pto. Venta': defaultPtoVta,
          Numero: doc.invoiceNumber ?? 0,
          Cliente: (doc.recipientName || 'Consumidor Final').trim(),
          CUIT: fmtCuitDashed(rawDoc),
          'Base Imponible': Math.round(totalNet * 100) / 100,
          'Alícuota %': perceptionIvaRate,
          'Percepción IVA': percIvaAmt,
        });
      }
    }

    const rentasTag = province === 'MISIONES' ? 'RENTAS_MISIONES_ATM' : province ? `RENTAS_${province}` : 'RENTAS_IIBB';

    return {
      month: labelSlug,
      from: fromIso,
      to: toIso,
      type,
      province,
      taxCondition,
      isPerceptionAgent,
      count: docs.length,
      rentasCount: rentasLines.length,
      percepcionIvaCount: percIvaLines.length,
      warnings,
      cbteFilename: `IVA_DIGITAL_VENTAS_DETALLES_${labelSlug}.txt`,
      alicuotasFilename: `IVA_DIGITAL_VENTAS_ALICUOTAS_${labelSlug}.txt`,
      rentasFilename: `${rentasTag}_${labelSlug}.txt`,
      percepcionIvaFilename: `SICORE_PERCEPCION_IVA_${labelSlug}.txt`,
      cbteTxt: cbteLines.join('\r\n'),
      alicuotasTxt: aliLines.join('\r\n'),
      rentasTxt: rentasLines.join('\r\n'),
      percepcionIvaTxt: percIvaLines.join('\r\n'),
      excelRows,
      alicuotasRows,
      rentasRows,
      percepcionIvaRows,
    };
  }

  // ── COMPRAS (solo facturas fiscales FA / FB / FC) ──
  const purchases = await prisma.purchase.findMany({
    where: {
      tenantId,
      deletedAt: null,
      invoiceType: { in: ['FA', 'FB', 'FC'] },
      createdAt: { gte: start, lte: end },
    },
    include: { supplier: { select: { name: true, cuit: true } } },
    orderBy: { createdAt: 'asc' },
  });

  for (const pur of purchases) {
    const cbteTipo = DOC_TYPE_CODE[pur.invoiceType ?? 'FA'] ?? '001';
    const parts = (pur.invoiceNumber ?? '0001-00000000').split('-');
    const ptoVta = padNum(parts.length > 1 ? parts[0] : '1', 5);
    const nro = padNum(parts.length > 1 ? parts[1] : parts[0], 20);
    const rawCuit = (pur.supplier?.cuit ?? '').replace(/\D/g, '');
    if (!rawCuit || rawCuit.length !== 11) {
      warnings.push(`Compra a "${pur.supplier?.name ?? 'Proveedor'}" sin CUIT válido (11 dígitos).`);
    }
    const total = Number(pur.total);
    const isFA = pur.invoiceType === 'FA';
    const iva = isFA
      ? (pur.ivaAmount != null ? Number(pur.ivaAmount) : Math.round((total - total / 1.21) * 100) / 100)
      : 0;
    const net = isFA
      ? (pur.netAmount != null ? Number(pur.netAmount) : Math.round((total - iva) * 100) / 100)
      : total;

    const cbteLine = [
      fmtAfipDate(pur.createdAt),
      cbteTipo,
      ptoVta,
      nro,
      padText('', 16),
      '80',
      padNum(rawCuit || '0', 20),
      padText(pur.supplier?.name || 'PROVEEDOR', 30),
      padAmt(total),
      padAmt(0),
      padAmt(0),
      padAmt(0),
      padAmt(0),
      padAmt(0),
      padAmt(0),
      padAmt(0),
      'PES',
      '0001000000',
      isFA ? '1' : '0',
      isFA ? '0' : 'N',
      padAmt(iva),
      padAmt(0),
      padNum('0', 11),
      padText('', 30),
      padAmt(0),
    ].join('');
    cbteLines.push(cbteLine);

    excelRows.push({
      Fecha: fmtHumanDate(pur.createdAt),
      Tipo: pur.invoiceType || 'FA',
      'N° Comprobante': pur.invoiceNumber || '-',
      Proveedor: pur.supplier?.name || 'Proveedor',
      CUIT: rawCuit || '-',
      'Neto Gravado': Math.round(net * 100) / 100,
      IVA: Math.round(iva * 100) / 100,
      Total: Math.round(total * 100) / 100,
      Estado: pur.paymentStatus === 'PAID' ? 'Pagada' : pur.paymentStatus === 'PARTIAL' ? 'Parcial' : 'Pendiente',
    });

    if (isFA) {
      aliLines.push([cbteTipo, ptoVta, nro, '80', padNum(rawCuit || '0', 20), padAmt(net), '0005', padAmt(iva)].join(''));
      alicuotasRows.push({
        Tipo: pur.invoiceType || 'FA',
        'N° Comprobante': pur.invoiceNumber || '-',
        Proveedor: pur.supplier?.name || 'Proveedor',
        'Alícuota %': 21,
        'Neto Gravado': Math.round(net * 100) / 100,
        'IVA Crédito': Math.round(iva * 100) / 100,
      });
    }
  }

  return {
    month: labelSlug,
    from: fromIso,
    to: toIso,
    type,
    province,
    taxCondition,
    isPerceptionAgent,
    count: purchases.length,
    rentasCount: 0,
    percepcionIvaCount: 0,
    warnings,
    cbteFilename: `IVA_DIGITAL_COMPRAS_DETALLES_${labelSlug}.txt`,
    alicuotasFilename: `IVA_DIGITAL_COMPRAS_ALICUOTAS_${labelSlug}.txt`,
    rentasFilename: `RENTAS_COMPRAS_${labelSlug}.txt`,
    percepcionIvaFilename: `PERCEPCION_IVA_COMPRAS_${labelSlug}.txt`,
    cbteTxt: cbteLines.join('\r\n'),
    alicuotasTxt: aliLines.join('\r\n'),
    rentasTxt: '',
    percepcionIvaTxt: '',
    excelRows,
    alicuotasRows,
    rentasRows: [],
    percepcionIvaRows: [],
  };
}
