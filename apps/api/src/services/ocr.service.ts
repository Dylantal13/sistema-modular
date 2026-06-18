import { createWorker, PSM } from 'tesseract.js';
import sharp from 'sharp';

let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

async function getWorker(): Promise<Awaited<ReturnType<typeof createWorker>>> {
  if (!worker) {
    worker = await createWorker('spa');
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
    });
  }
  return worker;
}

export async function preprocessImage(base64: string): Promise<Buffer> {
  const img = Buffer.from(base64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
  return sharp(img)
    .grayscale()
    .normalize()
    .sharpen()
    .toBuffer();
}

export async function recognizeText(imageBase64: string): Promise<{
  text: string;
  confidence: number;
}> {
  const w = await getWorker();
  const imgBuffer = Buffer.from(
    imageBase64.replace(/^data:image\/\w+;base64,/, ''),
    'base64',
  );

  let result;
  try {
    result = await w.recognize(imgBuffer);
  } catch {
    const processedImg = await preprocessImage(imageBase64);
    result = await w.recognize(processedImg);
  }

  return {
    text: result.data.text,
    confidence: result.data.confidence,
  };
}

export interface OcrParsedInvoice {
  supplierName: string | null;
  cuit: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  total: number | null;
  items: Array<{
    description: string;
    quantity: number | null;
    unitPrice: number | null;
    subtotal: number | null;
  }>;
}

const AFIP_PATTERNS = {
  cuit: /CUIT[:\s]*(\d{2}-?\d{8}-?\d{1})/i,
  invoiceNumber: /(?:FACTURA|COMPROBANTE|N[°º])\s*(?:N[°º])?\s*[:]?\s*(\d{4}-?\d{8})/i,
  date: /(?:FECHA|DATE)[:\s]*(\d{2}[/-]\d{2}[/-]\d{2,4})/i,
  total: /(?:TOTAL|IMPORTE TOTAL)\s*[:$]*\s*([\d.,]+)/i,
  itemLine: /^(\d+)\s+(.+?)\s+(\d+[,.]?\d*)\s+(\d+[,.]?\d*)\s+(\d+[,.]?\d*)/gm,
  itemSimple: /(.+?)\s+x\s*(\d+)\s*(?:x\s*\$?(\d+[,.]?\d*))?/gi,
};

export function parseInvoiceOcr(rawText: string): OcrParsedInvoice {
  const text = rawText.trim();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  const cuit = text.match(AFIP_PATTERNS.cuit)?.[1]?.replace(/\D/g, '') || null;
  const invoiceNumber = text.match(AFIP_PATTERNS.invoiceNumber)?.[1] || null;
  const dateStr = text.match(AFIP_PATTERNS.date)?.[1] || null;
  const totalStr = text.match(AFIP_PATTERNS.total)?.[1] || null;

  const items: OcrParsedInvoice['items'] = [];

  const itemLines = [...text.matchAll(AFIP_PATTERNS.itemLine)];
  if (itemLines.length > 0) {
    for (const match of itemLines) {
      items.push({
        description: match[2].trim(),
        quantity: parseFloat(match[3].replace(',', '.')) || null,
        unitPrice: parseFloat(match[4].replace(',', '.')) || null,
        subtotal: parseFloat(match[5].replace(',', '.')) || null,
      });
    }
  } else {
    for (const match of text.matchAll(AFIP_PATTERNS.itemSimple)) {
      items.push({
        description: match[1].trim(),
        quantity: parseInt(match[2]) || null,
        unitPrice: match[3] ? parseFloat(match[3].replace(',', '.')) : null,
        subtotal: null,
      });
    }
  }

  const priceLines = lines.filter((l) => /^\s*\$?\s*\d+[,.]\d{2}\s*$/.test(l) && l.length < 15);
  if (items.length === 0 && priceLines.length > 0) {
    const descLines = lines
      .filter((l) => l.length > 3 && !/^(CUIT|FECHA|TOTAL|IVA|SUBTOTAL|N[°º]|COMPROBANTE)/i.test(l))
      .slice(0, priceLines.length);

    for (let i = 0; i < descLines.length; i++) {
      items.push({
        description: descLines[i],
        quantity: 1,
        unitPrice: parseFloat(priceLines[i]?.replace(/[$,\s]/g, '').replace(',', '.')) || null,
        subtotal: null,
      });
    }
  }

  let supplierName: string | null = null;
  const supplierMatch = text.match(/(.+?)(?:\s+CUIT|\s+\d{2}-?\d{8})/);
  if (supplierMatch) {
    supplierName = supplierMatch[1].trim();
  } else {
    for (const line of lines.slice(0, 5)) {
      if (line.length > 3 && !/^(CUIT|FECHA|FACTURA|COMPROBANTE|IVA|TOTAL)/i.test(line)) {
        supplierName = line;
        break;
      }
    }
  }

  return {
    supplierName,
    cuit,
    invoiceNumber,
    invoiceDate: dateStr ? parseDate(dateStr) : null,
    total: totalStr ? parseFloat(totalStr.replace(/[$,\s]/g, '').replace(',', '.')) : null,
    items,
  };
}

function parseDate(dateStr: string): string {
  const parts = dateStr.split(/[/\-]/);
  if (parts.length === 3) {
    const [d1, d2, d3] = parts.map(Number);
    if (d1 > 12 && d2 <= 12) return `${d3}-${String(d2).padStart(2, '0')}-${String(d1).padStart(2, '0')}`;
    if (d1 <= 12) return `${d3 > 99 ? d3 : 2000 + d3}-${String(d1).padStart(2, '0')}-${String(d2).padStart(2, '0')}`;
  }
  return '';
}

export async function cleanupWorker(): Promise<void> {
  if (worker) {
    await worker.terminate();
    worker = null;
  }
}
