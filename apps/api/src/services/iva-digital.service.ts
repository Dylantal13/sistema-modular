import { prisma } from '../lib/prisma';

/**
 * Generador oficial de Libro IVA Digital (RG AFIP 4597 / ARCA)
 * Devuelve tanto los .txt de ancho fijo listos para subir a ARCA
 * como las filas estructuradas para exportar a Excel (.xlsx).
 */

const padNum = (n: number | string, len: number) =>
  String(n).replace(/\D/g, '').slice(-len).padStart(len, '0');

const padAmt = (val: number, len = 15) => {
  const cents = Math.round(Math.abs(val) * 100);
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

const fmtHumanDate = (d: Date) => {
  const ar = new Date(d.getTime() - 3 * 3600_000);
  const y = ar.getUTCFullYear();
  const m = String(ar.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ar.getUTCDate()).padStart(2, '0');
  return `${day}/${m}/${y}`;
};

// Códigos de comprobante AFIP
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

const IVA_RATE_MAP: Record<string, { code: string; pct: number }> = {
  IVA_0:   { code: '0003', pct: 0 },
  IVA_105: { code: '0004', pct: 10.5 },
  IVA_21:  { code: '0005', pct: 21 },
  IVA_27:  { code: '0006', pct: 27 },
};

export interface IvaDigitalExportResult {
  month: string;
  type: 'ventas' | 'compras';
  count: number;
  warnings: string[];
  cbteFilename: string;
  alicuotasFilename: string;
  cbteTxt: string;
  alicuotasTxt: string;
  excelRows: Array<Record<string, string | number>>;
  alicuotasRows: Array<Record<string, string | number>>;
}

export async function buildIvaDigitalExport(
  tenantId: string,
  month: string, // YYYY-MM
  type: 'ventas' | 'compras',
): Promise<IvaDigitalExportResult> {
  const [yStr, mStr] = month.split('-');
  const year = parseInt(yStr, 10);
  const mon = parseInt(mStr, 10);
  const start = new Date(Date.UTC(year, mon - 1, 1, 3, 0, 0));
  const end = new Date(Date.UTC(year, mon, 1, 3, 0, 0));

  const afipCfg = await prisma.afipConfig.findUnique({
    where: { tenantId },
    select: { puntoVenta: true },
  });
  const defaultPtoVta = afipCfg?.puntoVenta ?? 1;

  const warnings: string[] = [];
  const cbteLines: string[] = [];
  const aliLines: string[] = [];
  const excelRows: Array<Record<string, string | number>> = [];
  const alicuotasRows: Array<Record<string, string | number>> = [];

  if (type === 'ventas') {
    const docs = await prisma.saleDocument.findMany({
      where: {
        tenantId,
        createdAt: { gte: start, lt: end },
        docType: { in: ['AFIP_A', 'AFIP_B', 'AFIP_C', 'NC_A', 'NC_B', 'NC_C'] },
        sale: { deletedAt: null },
      },
      include: {
        sale: {
          include: {
            items: { include: { product: { select: { ivaRate: true } } } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    for (const doc of docs) {
      const cbteTipo = DOC_TYPE_CODE[doc.docType] ?? '006';
      const ptoVta = padNum(defaultPtoVta, 5);
      const nro = padNum(doc.invoiceNumber ?? 0, 20);
      const total = Number(doc.sale?.total ?? 0);
      const rawDoc = (doc.recipientDoc ?? '').replace(/\D/g, '');
      const docTipo = rawDoc.length === 11 ? '80' : rawDoc.length >= 7 ? '96' : '99';
      const docNro = padNum(rawDoc || '0', 20);
      const name = padText(doc.recipientName || 'CONSUMIDOR FINAL', 30);

      // Desglose por alícuota (en Factura C no se discrimina IVA)
      const isTypeC = doc.docType === 'AFIP_C' || doc.docType === 'NC_C';
      const buckets = new Map<string, { code: string; pct: number; net: number; iva: number }>();

      if (!isTypeC && doc.sale?.items?.length) {
        const itemsSum = doc.sale.items.reduce((acc, it) => acc + Number(it.subtotal), 0);
        const scaleFactor = itemsSum > 0 && total >= 0 ? total / itemsSum : 1;
        for (const it of doc.sale.items) {
          const rateKey = it.product?.ivaRate || 'IVA_21';
          const info = IVA_RATE_MAP[rateKey] ?? IVA_RATE_MAP.IVA_21;
          const lineTotal = Number(it.subtotal) * scaleFactor;
          const net = info.pct > 0 ? lineTotal / (1 + info.pct / 100) : lineTotal;
          const iva = lineTotal - net;
          const prev = buckets.get(info.code) ?? { code: info.code, pct: info.pct, net: 0, iva: 0 };
          prev.net += net;
          prev.iva += iva;
          buckets.set(info.code, prev);
        }
      } else if (!isTypeC) {
        const net = total / 1.21;
        buckets.set('0005', { code: '0005', pct: 21, net, iva: total - net });
      }

      const totalNet = Array.from(buckets.values()).reduce((a, b) => a + b.net, 0);
      const totalIva = Array.from(buckets.values()).reduce((a, b) => a + b.iva, 0);
      const cantAlicuotas = isTypeC ? '0' : String(Math.max(1, buckets.size));
      const codOperacion = isTypeC ? 'N' : '0';

      if (!doc.cae) {
        warnings.push(`Comprobante ${doc.docType} #${doc.invoiceNumber ?? '-'} sin CAE registrado.`);
      }

      // Línea RG 4597 Ventas Comprobantes (266 chars)
      const cbteLine = [
        fmtAfipDate(doc.createdAt),
        cbteTipo,
        ptoVta,
        nro,
        nro, // nro hasta
        docTipo,
        docNro,
        name,
        padAmt(total),
        padAmt(0), // conceptos no gravados
        padAmt(0), // percepción no categorizados
        padAmt(0), // exentas
        padAmt(0), // impuestos nacionales
        padAmt(0), // IIBB
        padAmt(0), // municipales
        padAmt(0), // impuestos internos
        'PES',
        '0001000000', // tipo cambio 1.000000
        cantAlicuotas,
        codOperacion,
        padAmt(0), // otros tributos
        fmtAfipDate(doc.createdAt), // fecha vto pago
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
        'IVA': Math.round((isTypeC ? 0 : totalIva) * 100) / 100,
        Total: Math.round(total * 100) / 100,
        CAE: doc.cae ?? '',
      });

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
    }

    return {
      month,
      type,
      count: docs.length,
      warnings,
      cbteFilename: `LIBRO_IVA_DIGITAL_VENTAS_CBTE_${month}.txt`,
      alicuotasFilename: `LIBRO_IVA_DIGITAL_VENTAS_ALICUOTAS_${month}.txt`,
      cbteTxt: cbteLines.join('\r\n'),
      alicuotasTxt: aliLines.join('\r\n'),
      excelRows,
      alicuotasRows,
    };
  }

  // ── COMPRAS ──
  const purchases = await prisma.purchase.findMany({
    where: { tenantId, deletedAt: null, createdAt: { gte: start, lt: end } },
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
    const isC = pur.invoiceType === 'FC';
    const iva = isC ? 0 : (pur.ivaAmount != null ? Number(pur.ivaAmount) : Math.round((total - total / 1.21) * 100) / 100);
    const net = isC ? total : (pur.netAmount != null ? Number(pur.netAmount) : Math.round((total - iva) * 100) / 100);

    const cbteLine = [
      fmtAfipDate(pur.createdAt),
      cbteTipo,
      ptoVta,
      nro,
      padText('', 16), // despacho importación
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
      isC ? '0' : '1',
      isC ? 'N' : '0',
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

    if (!isC) {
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
    month,
    type,
    count: purchases.length,
    warnings,
    cbteFilename: `LIBRO_IVA_DIGITAL_COMPRAS_CBTE_${month}.txt`,
    alicuotasFilename: `LIBRO_IVA_DIGITAL_COMPRAS_ALICUOTAS_${month}.txt`,
    cbteTxt: cbteLines.join('\r\n'),
    alicuotasTxt: aliLines.join('\r\n'),
    excelRows,
    alicuotasRows,
  };
}
