'use client';

export type TicketPaperSize = '58mm' | '80mm' | 'A4';

export interface TicketPrintSettings {
  paperSize: TicketPaperSize;
  footerText: string;
  autoSavePdf: boolean;
  autoPrint: boolean;
  folderName: string | null;
  stationName: string;
}

export interface PrintableTicketData {
  storeName: string;
  storeAddress?: string | null;
  storePhone?: string | null;
  ticketNumber: string;
  orderNumber?: number | null;
  dateLabel: string;
  paymentMethodLabel: string;
  items: Array<{ name: string; qty: number; unitPrice: number; subtotal: number }>;
  total: number;
}

const SETTINGS_KEY = 'sm_ticket_print_settings_v1';
const IDB_NAME = 'sm_ticket_fs_db';
const IDB_STORE = 'handles';
const IDB_DIR_KEY = 'tickets_dir';

const DEFAULT_SETTINGS: TicketPrintSettings = {
  paperSize: '80mm',
  footerText: '¡Gracias por tu compra!',
  autoSavePdf: false,
  autoPrint: false,
  folderName: null,
  stationName: '',
};

export function getTicketSettings(): TicketPrintSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      paperSize: parsed.paperSize === '58mm' || parsed.paperSize === 'A4' ? parsed.paperSize : '80mm',
      footerText: typeof parsed.footerText === 'string' ? parsed.footerText : DEFAULT_SETTINGS.footerText,
      autoSavePdf: Boolean(parsed.autoSavePdf),
      autoPrint: Boolean(parsed.autoPrint),
      folderName: typeof parsed.folderName === 'string' ? parsed.folderName : null,
      stationName: typeof parsed.stationName === 'string' ? parsed.stationName : '',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/**
 * Combina la configuración compartida del comercio (BD: tamaño de hoja, pie, auto-PDF)
 * con la configuración local de esta PC (nombre de puesto y carpeta de PDFs).
 */
export function resolveTicketSettings(tenant?: {
  ticketPaperSize?: '58mm' | '80mm' | 'A4' | string | null;
  ticketFooterText?: string | null;
  ticketAutoSavePdf?: boolean | null;
} | null): TicketPrintSettings {
  const local = getTicketSettings();
  const dbPaper = tenant?.ticketPaperSize;
  return {
    ...local,
    paperSize: dbPaper === '58mm' || dbPaper === 'A4' || dbPaper === '80mm' ? dbPaper : local.paperSize,
    footerText: tenant?.ticketFooterText !== undefined && tenant.ticketFooterText !== null ? tenant.ticketFooterText : local.footerText,
    autoSavePdf: typeof tenant?.ticketAutoSavePdf === 'boolean' ? tenant.ticketAutoSavePdf : local.autoSavePdf,
  };
}

export function saveTicketSettings(partial: Partial<TicketPrintSettings>): TicketPrintSettings {
  const next = { ...getTicketSettings(), ...partial };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

// ── IndexedDB para persistir la carpeta elegida por el usuario ───────────────

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveTicketDirHandle(handle: any): Promise<void> {
  const db = await openHandlesDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, IDB_DIR_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getTicketDirHandle(): Promise<any | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return null;
  try {
    const db = await openHandlesDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_DIR_KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearTicketDirHandle(): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
  saveTicketSettings({ folderName: null, autoSavePdf: false });
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';
}

export async function pickTicketDirectory(): Promise<{ ok: boolean; folderName?: string; error?: string }> {
  if (!isDirectoryPickerSupported()) {
    return {
      ok: false,
      error: 'Tu navegador no soporta selección directa de carpetas. Usá Chrome, Edge o Brave en PC.',
    };
  }
  try {
    const handle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
    const perm = await handle.requestPermission?.({ mode: 'readwrite' });
    if (perm && perm !== 'granted') {
      return { ok: false, error: 'Se necesita autorización de escritura en la carpeta elegida.' };
    }
    await saveTicketDirHandle(handle);
    saveTicketSettings({ folderName: handle.name || 'Carpeta seleccionada' });
    return { ok: true, folderName: handle.name || 'Carpeta seleccionada' };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: 'Selección cancelada. Elegí una carpeta para guardar los tickets automáticamente.' };
    }
    return { ok: false, error: err?.message ?? 'No se pudo acceder a la carpeta' };
  }
}

// ── Generador liviano de PDF 1.4 válido (58mm / 80mm / A4) ───────────────────

function fmtARS(n: number): string {
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);
}

/** Normaliza caracteres acentuados a WinAnsi / ASCII seguro para Courier PDF */
function pdfSafeText(input: string): string {
  const cleaned = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
  return cleaned.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > maxChars) {
    out.push(rest.slice(0, maxChars));
    rest = rest.slice(maxChars);
  }
  if (rest) out.push(rest);
  return out;
}

export function buildTicketPdfBlob(ticket: PrintableTicketData, settings: TicketPrintSettings): Blob {
  // Dimensiones en puntos PDF (1 mm = 2.83465 pt)
  const mmToPt = (mm: number) => Math.round(mm * 2.83465);
  const pageWidth =
    settings.paperSize === '58mm'
      ? mmToPt(58)
      : settings.paperSize === 'A4'
        ? 595
        : mmToPt(80);
  const margin = settings.paperSize === 'A4' ? 42 : 10;
  const fontSize = settings.paperSize === '58mm' ? 7.5 : settings.paperSize === 'A4' ? 10.5 : 8.5;
  const lineHeight = Math.round(fontSize * 1.45);
  // En PDF estándar (Courier), cada carácter ocupa exactamente 0.6 * fontSize puntos.
  const usableWidth = pageWidth - margin * 2;
  const maxChars = Math.max(20, Math.floor(usableWidth / (fontSize * 0.6)) - 1);
  const sep = '-'.repeat(maxChars);

  const lines: string[] = [];
  lines.push(...wrapLine(ticket.storeName.toUpperCase(), maxChars));
  if (ticket.storeAddress) lines.push(...wrapLine(ticket.storeAddress, maxChars));
  if (ticket.storePhone) lines.push(...wrapLine(`Tel: ${ticket.storePhone}`, maxChars));
  lines.push(sep);
  lines.push(...wrapLine(`Ticket: #${ticket.ticketNumber}`, maxChars));
  lines.push(...wrapLine(`Fecha: ${ticket.dateLabel}`, maxChars));
  if (settings.stationName.trim()) {
    lines.push(...wrapLine(`Puesto: ${settings.stationName.trim()}`, maxChars));
  }
  if (ticket.orderNumber != null) {
    lines.push(`PEDIDO #${String(ticket.orderNumber).padStart(3, '0')}`);
  }
  lines.push(sep);

  for (const item of ticket.items) {
    const priceStr = fmtARS(item.subtotal);
    const left = `${item.qty}x ${item.name}`;
    const space = Math.max(1, maxChars - left.length - priceStr.length);
    if (left.length + priceStr.length + 1 <= maxChars) {
      lines.push(`${left}${' '.repeat(space)}${priceStr}`);
    } else {
      lines.push(...wrapLine(left, maxChars));
      lines.push(`${' '.repeat(Math.max(0, maxChars - priceStr.length))}${priceStr}`);
    }
  }

  lines.push(sep);
  const totalStr = fmtARS(ticket.total);
  const totalLabel = 'TOTAL';
  lines.push(`${totalLabel}${' '.repeat(Math.max(1, maxChars - totalLabel.length - totalStr.length))}${totalStr}`);
  lines.push(...wrapLine(`Pago: ${ticket.paymentMethodLabel}`, maxChars));
  lines.push(sep);
  if (settings.footerText.trim()) {
    lines.push(...wrapLine(settings.footerText.trim(), maxChars));
  }

  const contentHeight = lines.length * lineHeight + margin * 2 + 12;
  const pageHeight = settings.paperSize === 'A4' ? Math.max(842, contentHeight) : Math.max(200, contentHeight);

  const streamOps: string[] = ['BT', `/F1 ${fontSize} Tf`];
  let y = pageHeight - margin - fontSize;
  for (const raw of lines) {
    streamOps.push(`1 0 0 1 ${margin} ${y} Tm (${pdfSafeText(raw)}) Tj`);
    y -= lineHeight;
  }
  streamOps.push('ET');
  const streamContent = streamOps.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
    `5 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}

export async function saveTicketPdfToFolder(
  ticket: PrintableTicketData,
  settings = getTicketSettings(),
): Promise<{ ok: boolean; mode: 'folder' | 'download'; fileName: string; error?: string }> {
  const safeNum = (ticket.orderNumber != null ? `pedido-${ticket.orderNumber}` : ticket.ticketNumber)
    .replace(/[^a-zA-Z0-9_-]/g, '');
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
  const fileName = `ticket-${safeNum}-${stamp}.pdf`;
  const blob = buildTicketPdfBlob(ticket, settings);

  // Intentar guardado silencioso en carpeta autorizada
  const dirHandle = await getTicketDirHandle();
  if (dirHandle) {
    try {
      let perm = await dirHandle.queryPermission?.({ mode: 'readwrite' });
      if (perm !== 'granted') {
        perm = await dirHandle.requestPermission?.({ mode: 'readwrite' });
      }
      if (perm === 'granted') {
        const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        return { ok: true, mode: 'folder', fileName };
      }
    } catch (err: any) {
      return {
        ok: false,
        mode: 'folder',
        fileName,
        error: err?.message ?? 'No se pudo escribir en la carpeta configurada',
      };
    }
  }

  // Fallback: descarga directa del PDF
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { ok: true, mode: 'download', fileName };
}

// ── Detección de impresoras USB autorizadas (WebUSB) ─────────────────────────

export interface ConnectedPrinterInfo {
  name: string;
  manufacturer?: string;
  vendorId: number;
  productId: number;
}

export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as any).usb);
}

export async function getConnectedPrinters(): Promise<ConnectedPrinterInfo[]> {
  if (!isWebUsbSupported()) return [];
  try {
    const devices: any[] = await (navigator as any).usb.getDevices();
    return devices.map((d) => ({
      name: d.productName || `Impresora USB (${d.vendorId.toString(16)}:${d.productId.toString(16)})`,
      manufacturer: d.manufacturerName || undefined,
      vendorId: d.vendorId,
      productId: d.productId,
    }));
  } catch {
    return [];
  }
}

export async function requestPrinterAuthorization(): Promise<{
  ok: boolean;
  printer?: ConnectedPrinterInfo;
  denied?: boolean;
  error?: string;
}> {
  if (!isWebUsbSupported()) {
    return {
      ok: false,
      error: 'Tu navegador no soporta detección directa de impresoras USB. Usá Chrome o Edge en PC.',
    };
  }
  try {
    const device = await (navigator as any).usb.requestDevice({ filters: [] });
    return {
      ok: true,
      printer: {
        name: device.productName || `Impresora USB (${device.vendorId.toString(16)}:${device.productId.toString(16)})`,
        manufacturer: device.manufacturerName || undefined,
        vendorId: device.vendorId,
        productId: device.productId,
      },
    };
  } catch (err: any) {
    if (err?.name === 'NotFoundError' || err?.name === 'SecurityError' || err?.name === 'AbortError') {
      return {
        ok: false,
        denied: true,
        error: 'Debés otorgar autorización en el navegador para detectar tu impresora conectada.',
      };
    }
    return { ok: false, error: err?.message ?? 'No se pudo autorizar la impresora' };
  }
}

// ── Impresión estándar respetando el tamaño de hoja configurado ──────────────

export function openBrowserPrintTicket(ticket: PrintableTicketData, settings = getTicketSettings()): boolean {
  const win = window.open('', '_blank', 'width=420,height=640');
  if (!win) return false;

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pageWidthCss =
    settings.paperSize === '58mm' ? '54mm' : settings.paperSize === 'A4' ? '180mm' : '72mm';
  const pageSizeCss =
    settings.paperSize === '58mm' ? '58mm auto' : settings.paperSize === 'A4' ? 'A4 portrait' : '80mm auto';
  const fontSizeCss = settings.paperSize === '58mm' ? '10px' : settings.paperSize === 'A4' ? '13px' : '12px';

  const rowsHtml = ticket.items
    .map(
      (i) =>
        `<tr><td style="padding:3px 0;">${i.qty}x ${esc(i.name)}</td><td style="text-align:right;white-space:nowrap;">${esc(fmtARS(i.subtotal))}</td></tr>`,
    )
    .join('');

  win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Ticket #${esc(ticket.ticketNumber)}</title><style>
    body{font-family:monospace;font-size:${fontSizeCss};width:${pageWidthCss};margin:0 auto;padding:8px;color:#000;}
    h2{margin:0 0 4px;font-size:15px;text-align:center;}
    .c{text-align:center;} .sep{border-top:1px dashed #000;margin:8px 0;}
    table{width:100%;border-collapse:collapse;}
    .tot{font-size:15px;font-weight:bold;}
    @media print{@page{margin:0;size:${pageSizeCss};}}
  </style></head><body>
    <h2>${esc(ticket.storeName)}</h2>
    ${ticket.storeAddress ? `<div class="c">${esc(ticket.storeAddress)}</div>` : ''}
    ${ticket.storePhone ? `<div class="c">Tel: ${esc(ticket.storePhone)}</div>` : ''}
    <div class="sep"></div>
    <div>Ticket: #${esc(ticket.ticketNumber)}</div>
    <div>Fecha: ${esc(ticket.dateLabel)}</div>
    ${settings.stationName.trim() ? `<div>Puesto: ${esc(settings.stationName.trim())}</div>` : ''}
    ${ticket.orderNumber != null ? `<div><strong>Pedido: #${String(ticket.orderNumber).padStart(3, '0')}</strong></div>` : ''}
    <div class="sep"></div>
    <table>${rowsHtml}</table>
    <div class="sep"></div>
    <table><tr class="tot"><td>TOTAL</td><td style="text-align:right;">${esc(fmtARS(ticket.total))}</td></tr></table>
    <div style="margin-top:4px;">Medio de pago: ${esc(ticket.paymentMethodLabel)}</div>
    <div class="sep"></div>
    <div class="c">${esc(settings.footerText || '¡Gracias por tu compra!')}</div>
    <script>window.onload=function(){window.print();setTimeout(function(){window.close();},400);};</script>
  </body></html>`);
  win.document.close();
  return true;
}
