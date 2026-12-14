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
  /** Identificador único opcional (ej. orderId o saleId) para evitar duplicados */
  trackingKey?: string | null;
  storeName: string;
  storeAddress?: string | null;
  storePhone?: string | null;
  ticketNumber: string;
  orderNumber?: number | null;
  customerName?: string | null;
  dateLabel: string;
  /** Fecha base para determinar la subcarpeta DD-MM-YYYY */
  createdAt?: string | Date | null;
  paymentMethodLabel: string;
  items: Array<{ name: string; qty: number; unitPrice: number; subtotal: number }>;
  total: number;
  isReprint?: boolean;
  isCancelled?: boolean;
  cancelledByName?: string | null;
  cancelReason?: string | null;
  cancelledAtLabel?: string | null;
}

const SETTINGS_KEY = 'sm_ticket_print_settings_v1';
const HISTORY_KEY = 'sm_ticket_history_v1';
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

export interface LocalTicketTrack {
  pdfSaved: boolean;
  pdfFileName?: string;
  dateFolder?: string;
  printCount: number;
  updatedAt: number;
}

function readHistoryMap(): Record<string, LocalTicketTrack> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeHistoryMap(map: Record<string, LocalTicketTrack>) {
  if (typeof window === 'undefined') return;
  try {
    // Mantener como máximo los últimos 400 registros para no inflar localStorage
    const entries = Object.entries(map);
    const trimmed =
      entries.length > 400
        ? Object.fromEntries(entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, 400))
        : map;
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {}
}

export function getTicketTrackKey(ticket: { trackingKey?: string | null; orderNumber?: number | null; ticketNumber?: string }): string {
  if (ticket.trackingKey) return ticket.trackingKey;
  if (ticket.orderNumber != null) return `order:${ticket.orderNumber}`;
  return `ticket:${ticket.ticketNumber ?? 'unknown'}`;
}

export function getLocalTicketTrack(key: string): LocalTicketTrack {
  const map = readHistoryMap();
  return map[key] ?? { pdfSaved: false, printCount: 0, updatedAt: 0 };
}

export function markLocalTicketPdfSaved(key: string, pdfFileName?: string, dateFolder?: string) {
  const map = readHistoryMap();
  const prev = map[key] ?? { pdfSaved: false, printCount: 0, updatedAt: 0 };
  map[key] = {
    ...prev,
    pdfSaved: true,
    pdfFileName: pdfFileName ?? prev.pdfFileName,
    dateFolder: dateFolder ?? prev.dateFolder,
    updatedAt: Date.now(),
  };
  writeHistoryMap(map);
}

export function markLocalTicketPrinted(key: string): number {
  const map = readHistoryMap();
  const prev = map[key] ?? { pdfSaved: false, printCount: 0, updatedAt: 0 };
  const nextCount = prev.printCount + 1;
  map[key] = { ...prev, printCount: nextCount, updatedAt: Date.now() };
  writeHistoryMap(map);
  return nextCount;
}

/** Devuelve la fecha en formato DD-MM-YYYY en zona horaria Argentina */
export function getDateFolderName(dateInput?: string | Date | null): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const parts = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(valid);
  const dd = parts.find((p) => p.type === 'day')?.value ?? '01';
  const mm = parts.find((p) => p.type === 'month')?.value ?? '01';
  const yyyy = parts.find((p) => p.type === 'year')?.value ?? String(valid.getFullYear());
  return `${dd}-${mm}-${yyyy}`;
}

export function getCanonicalTicketFileName(ticket: {
  orderNumber?: number | null;
  ticketNumber: string;
  isCancelled?: boolean;
}): string {
  const base =
    ticket.orderNumber != null
      ? `pedido-${String(ticket.orderNumber).padStart(3, '0')}`
      : ticket.ticketNumber.replace(/[^a-zA-Z0-9_-]/g, '');
  return ticket.isCancelled ? `ticket-${base}-CANCELADO.pdf` : `ticket-${base}.pdf`;
}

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

function centerLine(text: string, maxChars: number): string {
  if (text.length >= maxChars) return text.slice(0, maxChars);
  const pad = Math.floor((maxChars - text.length) / 2);
  return ' '.repeat(pad) + text;
}

interface PdfLineSpec {
  text: string;
  font?: 'F1' | 'F2'; // F1 = Courier, F2 = Courier-Bold
  size?: number;
}

export function buildTicketPdfBlob(ticket: PrintableTicketData, settings: TicketPrintSettings): Blob {
  const mmToPt = (mm: number) => Math.round(mm * 2.83465);
  const pageWidth =
    settings.paperSize === '58mm'
      ? mmToPt(58)
      : settings.paperSize === 'A4'
        ? 595
        : mmToPt(80);
  const margin = settings.paperSize === 'A4' ? 42 : 10;
  const fontSize = settings.paperSize === '58mm' ? 7.5 : settings.paperSize === 'A4' ? 10.5 : 8.5;
  const usableWidth = pageWidth - margin * 2;
  const maxChars = Math.max(20, Math.floor(usableWidth / (fontSize * 0.6)) - 1);
  const sep = '-'.repeat(maxChars);
  const eqSep = '='.repeat(maxChars);

  const lines: PdfLineSpec[] = [];
  const push = (text: string, font: 'F1' | 'F2' = 'F1', size = fontSize) => {
    lines.push({ text, font, size });
  };
  const pushWrapped = (text: string, font: 'F1' | 'F2' = 'F1', size = fontSize) => {
    const chars = Math.max(12, Math.floor(usableWidth / (size * 0.6)) - 1);
    for (const part of wrapLine(text, chars)) {
      lines.push({ text: part, font, size });
    }
  };

  // Encabezado grande CANCELADO o REIMPRESION
  if (ticket.isCancelled) {
    const bigSize = settings.paperSize === '58mm' ? 12 : settings.paperSize === 'A4' ? 18 : 14;
    const bigChars = Math.max(10, Math.floor(usableWidth / (bigSize * 0.6)) - 1);
    push(eqSep, 'F2');
    push(centerLine('*** CANCELADO ***', bigChars), 'F2', bigSize);
    push(eqSep, 'F2');
  } else if (ticket.isReprint) {
    push(eqSep, 'F2');
    push(centerLine('*** COPIA / REIMPRESION ***', maxChars), 'F2');
    push(eqSep, 'F2');
  }

  pushWrapped(ticket.storeName.toUpperCase(), 'F2');
  if (ticket.storeAddress) pushWrapped(ticket.storeAddress);
  if (ticket.storePhone) pushWrapped(`Tel: ${ticket.storePhone}`);
  push(sep);
  pushWrapped(`Ticket: #${ticket.ticketNumber}`);
  pushWrapped(`Fecha: ${ticket.dateLabel}`);
  if (settings.stationName.trim()) {
    pushWrapped(`Puesto: ${settings.stationName.trim()}`);
  }
  if (ticket.orderNumber != null) {
    push(`PEDIDO #${String(ticket.orderNumber).padStart(3, '0')}`, 'F2');
  }
  if (ticket.customerName?.trim()) {
    pushWrapped(`Cliente: ${ticket.customerName.trim()}`);
  }

  if (ticket.isCancelled) {
    push(sep);
    if (ticket.cancelledByName?.trim()) {
      pushWrapped(`Cancelado por: ${ticket.cancelledByName.trim()}`, 'F2');
    }
    if (ticket.cancelledAtLabel?.trim()) {
      pushWrapped(`Hora cancelacion: ${ticket.cancelledAtLabel.trim()}`);
    }
    if (ticket.cancelReason?.trim()) {
      pushWrapped(`Motivo: ${ticket.cancelReason.trim()}`);
    }
  }

  push(sep);

  for (const item of ticket.items) {
    const priceStr = fmtARS(item.subtotal);
    const left = `${item.qty}x ${item.name}`;
    const space = Math.max(1, maxChars - left.length - priceStr.length);
    if (left.length + priceStr.length + 1 <= maxChars) {
      push(`${left}${' '.repeat(space)}${priceStr}`);
    } else {
      pushWrapped(left);
      push(`${' '.repeat(Math.max(0, maxChars - priceStr.length))}${priceStr}`);
    }
  }

  push(sep);
  const totalStr = fmtARS(ticket.total);
  const totalLabel = ticket.isCancelled ? 'TOTAL ANULADO' : 'TOTAL';
  push(
    `${totalLabel}${' '.repeat(Math.max(1, maxChars - totalLabel.length - totalStr.length))}${totalStr}`,
    'F2',
  );
  pushWrapped(`Pago: ${ticket.paymentMethodLabel}`);
  push(sep);
  if (ticket.isCancelled) {
    push(centerLine('COMPROBANTE DE ANULACION', maxChars), 'F2');
  } else if (settings.footerText.trim()) {
    pushWrapped(settings.footerText.trim());
  }

  const totalTextHeight = lines.reduce((acc, l) => acc + Math.round((l.size ?? fontSize) * 1.45), 0);
  const contentHeight = totalTextHeight + margin * 2 + 14;
  const pageHeight = settings.paperSize === 'A4' ? Math.max(842, contentHeight) : Math.max(200, contentHeight);

  const streamOps: string[] = ['BT'];
  let y = pageHeight - margin;
  for (const line of lines) {
    const sz = line.size ?? fontSize;
    const lh = Math.round(sz * 1.45);
    y -= lh;
    streamOps.push(`/${line.font ?? 'F1'} ${sz} Tf`);
    streamOps.push(`1 0 0 1 ${margin} ${y} Tm (${pdfSafeText(line.text)}) Tj`);
  }
  streamOps.push('ET');
  const streamContent = streamOps.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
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
  options?: { allowDuplicate?: boolean },
): Promise<{
  ok: boolean;
  mode: 'folder' | 'download';
  fileName: string;
  relativePath: string;
  skippedDuplicate?: boolean;
  error?: string;
}> {
  const dateFolder = getDateFolderName(ticket.createdAt);
  const fileName = getCanonicalTicketFileName(ticket);
  const relativePath = `${dateFolder}/${fileName}`;
  const trackKey = getTicketTrackKey(ticket);

  // Evitar duplicados para tickets normales si ya fue guardado localmente
  if (!ticket.isCancelled && !options?.allowDuplicate) {
    const track = getLocalTicketTrack(trackKey);
    if (track.pdfSaved) {
      return {
        ok: true,
        mode: 'folder',
        fileName,
        relativePath: track.pdfFileName ?? relativePath,
        skippedDuplicate: true,
      };
    }
  }

  const blob = buildTicketPdfBlob(ticket, settings);

  // Intentar guardado silencioso en subcarpeta DD-MM-YYYY dentro de la carpeta autorizada
  const dirHandle = await getTicketDirHandle();
  if (dirHandle) {
    try {
      let perm = await dirHandle.queryPermission?.({ mode: 'readwrite' });
      if (perm !== 'granted') {
        perm = await dirHandle.requestPermission?.({ mode: 'readwrite' });
      }
      if (perm === 'granted') {
        const dayDir = await dirHandle.getDirectoryHandle(dateFolder, { create: true });

        // Verificar también si el archivo ya existe en disco para evitar sobrescritura/duplicado
        if (!ticket.isCancelled && !options?.allowDuplicate) {
          try {
            await dayDir.getFileHandle(fileName, { create: false });
            markLocalTicketPdfSaved(trackKey, relativePath, dateFolder);
            return { ok: true, mode: 'folder', fileName, relativePath, skippedDuplicate: true };
          } catch {
            // No existe aún: continuar y crearlo
          }
        }

        const fileHandle = await dayDir.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();

        if (!ticket.isCancelled) {
          markLocalTicketPdfSaved(trackKey, relativePath, dateFolder);
        }
        return { ok: true, mode: 'folder', fileName, relativePath };
      }
    } catch (err: any) {
      return {
        ok: false,
        mode: 'folder',
        fileName,
        relativePath,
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
  if (!ticket.isCancelled) {
    markLocalTicketPdfSaved(trackKey, relativePath, dateFolder);
  }
  return { ok: true, mode: 'download', fileName, relativePath };
}

/**
 * Elimina el PDF original de un ticket/pedido de la carpeta configurada al cancelarse.
 */
export async function deleteTicketPdfFromFolder(opts: {
  pdfFileName?: string | null;
  orderNumber?: number | null;
  ticketNumber?: string;
  createdAt?: string | Date | null;
}): Promise<{ ok: boolean; deleted: boolean }> {
  const dirHandle = await getTicketDirHandle();
  if (!dirHandle) return { ok: true, deleted: false };

  try {
    let perm = await dirHandle.queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') {
      perm = await dirHandle.requestPermission?.({ mode: 'readwrite' });
    }
    if (perm !== 'granted') return { ok: false, deleted: false };

    const candidates: Array<{ folder: string | null; name: string }> = [];
    const dateFolder = getDateFolderName(opts.createdAt);

    if (opts.pdfFileName) {
      if (opts.pdfFileName.includes('/')) {
        const [f, n] = opts.pdfFileName.split('/');
        if (f && n) candidates.push({ folder: f, name: n });
      } else {
        candidates.push({ folder: dateFolder, name: opts.pdfFileName });
        candidates.push({ folder: null, name: opts.pdfFileName });
      }
    }

    if (opts.orderNumber != null || opts.ticketNumber) {
      const canonical = getCanonicalTicketFileName({
        orderNumber: opts.orderNumber,
        ticketNumber: opts.ticketNumber ?? '',
        isCancelled: false,
      });
      candidates.push({ folder: dateFolder, name: canonical });
      candidates.push({ folder: null, name: canonical });
    }

    let deleted = false;
    for (const c of candidates) {
      try {
        const targetDir = c.folder
          ? await dirHandle.getDirectoryHandle(c.folder, { create: false })
          : dirHandle;
        await targetDir.removeEntry(c.name);
        deleted = true;
      } catch {
        // Puede no existir en esa ruta
      }
    }
    return { ok: true, deleted };
  } catch {
    return { ok: false, deleted: false };
  }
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

  const topBannerHtml = ticket.isCancelled
    ? `<div class="cancel-banner">CANCELADO</div>`
    : ticket.isReprint
      ? `<div class="reprint-banner">*** COPIA / REIMPRESIÓN ***</div>`
      : '';

  const cancelDetailsHtml = ticket.isCancelled
    ? `<div class="sep"></div>
       ${ticket.cancelledByName ? `<div><strong>Cancelado por:</strong> ${esc(ticket.cancelledByName)}</div>` : ''}
       ${ticket.cancelledAtLabel ? `<div>Hora cancelación: ${esc(ticket.cancelledAtLabel)}</div>` : ''}
       ${ticket.cancelReason ? `<div>Motivo: ${esc(ticket.cancelReason)}</div>` : ''}`
    : '';

  win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Ticket #${esc(ticket.ticketNumber)}${ticket.isCancelled ? ' - CANCELADO' : ''}</title><style>
    body{font-family:monospace;font-size:${fontSizeCss};width:${pageWidthCss};margin:0 auto;padding:8px;color:#000;}
    h2{margin:0 0 4px;font-size:15px;text-align:center;}
    .c{text-align:center;} .sep{border-top:1px dashed #000;margin:8px 0;}
    table{width:100%;border-collapse:collapse;}
    .tot{font-size:15px;font-weight:bold;}
    .cancel-banner{border:3px solid #000;background:#000;color:#fff;font-size:22px;font-weight:900;text-align:center;letter-spacing:2px;padding:6px 4px;margin-bottom:10px;}
    .reprint-banner{border:2px dashed #000;font-size:12px;font-weight:900;text-align:center;padding:4px;margin-bottom:8px;}
    @media print{@page{margin:0;size:${pageSizeCss};}}
  </style></head><body>
    ${topBannerHtml}
    <h2>${esc(ticket.storeName)}</h2>
    ${ticket.storeAddress ? `<div class="c">${esc(ticket.storeAddress)}</div>` : ''}
    ${ticket.storePhone ? `<div class="c">Tel: ${esc(ticket.storePhone)}</div>` : ''}
    <div class="sep"></div>
    <div>Ticket: #${esc(ticket.ticketNumber)}</div>
    <div>Fecha: ${esc(ticket.dateLabel)}</div>
    ${settings.stationName.trim() ? `<div>Puesto: ${esc(settings.stationName.trim())}</div>` : ''}
    ${ticket.orderNumber != null ? `<div><strong>Pedido: #${String(ticket.orderNumber).padStart(3, '0')}</strong></div>` : ''}
    ${ticket.customerName?.trim() ? `<div>Cliente: ${esc(ticket.customerName.trim())}</div>` : ''}
    ${cancelDetailsHtml}
    <div class="sep"></div>
    <table>${rowsHtml}</table>
    <div class="sep"></div>
    <table><tr class="tot"><td>${ticket.isCancelled ? 'TOTAL ANULADO' : 'TOTAL'}</td><td style="text-align:right;">${esc(fmtARS(ticket.total))}</td></tr></table>
    <div style="margin-top:4px;">Medio de pago: ${esc(ticket.paymentMethodLabel)}</div>
    <div class="sep"></div>
    <div class="c">${ticket.isCancelled ? '<strong>COMPROBANTE DE ANULACIÓN</strong>' : esc(settings.footerText || '¡Gracias por tu compra!')}</div>
    <script>window.onload=function(){window.print();setTimeout(function(){window.close();},400);};</script>
  </body></html>`);
  win.document.close();

  if (!ticket.isCancelled) {
    markLocalTicketPrinted(getTicketTrackKey(ticket));
  }
  return true;
}
