'use client';

import QRCode from 'qrcode';

/**
 * Genera un SVG inline local del Código QR oficial de ARCA/AFIP (RG 4892)
 * sin enviar datos fiscales (CUIT, importe, CAE) a servicios de terceros.
 */
export function renderAfipQrSvg(url: string, sizePx = 96): string {
  try {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const quiet = 2;
    const total = count + quiet * 2;
    const rects: string[] = [];
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) {
          rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" fill="#000"/>`);
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="QR ARCA"><rect width="${total}" height="${total}" fill="#fff"/>${rects.join('')}</svg>`;
  } catch {
    return '';
  }
}

function buildAfipQrPdfOps(url: string, originX: number, originY: number, sizePt: number): string[] {
  try {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const cell = sizePt / count;
    const ops: string[] = ['q', '0 0 0 rg'];
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) {
          const x = (originX + c * cell).toFixed(2);
          const y = (originY + (count - 1 - r) * cell).toFixed(2);
          const w = (cell + 0.05).toFixed(2);
          ops.push(`${x} ${y} ${w} ${w} re f`);
        }
      }
    }
    ops.push('Q');
    return ops;
  } catch {
    return [];
  }
}

export type TicketPaperSize = '58mm' | '80mm' | 'A4';

export interface TicketPrintSettings {
  paperSize: TicketPaperSize;
  footerText: string;
  copies?: 1 | 2;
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
  loyaltySummary?: {
    pointsEarned: number;
    pointsRedeemed: number;
    newBalance: number;
    rewardName?: string | null;
    pointsLabel?: string;
  } | null;
}

const SETTINGS_KEY = 'sm_ticket_print_settings_v1';
const PAPER_OVERRIDE_KEY = 'sm_ticket_paper_override_v1';
const HISTORY_KEY = 'sm_ticket_history_v1';
const IDB_NAME = 'sm_ticket_fs_db';
const IDB_STORE = 'handles';
const IDB_DIR_KEY = 'tickets_dir';

const DEFAULT_SETTINGS: TicketPrintSettings = {
  paperSize: '80mm',
  footerText: '¡Gracias por tu compra!',
  copies: 1,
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
  return ticket.isCancelled ? `cancelado-${base}.pdf` : `ticket-${base}.pdf`;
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
      copies: parsed.copies === 2 ? 2 : 1,
      autoSavePdf: Boolean(parsed.autoSavePdf),
      autoPrint: Boolean(parsed.autoPrint),
      folderName: typeof parsed.folderName === 'string' ? parsed.folderName : null,
      stationName: typeof parsed.stationName === 'string' ? parsed.stationName : '',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function getDevicePaperSizeOverride(): TicketPaperSize | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PAPER_OVERRIDE_KEY);
    return raw === '58mm' || raw === '80mm' || raw === 'A4' ? raw : null;
  } catch {
    return null;
  }
}

export function saveDevicePaperSizeOverride(paperSize: TicketPaperSize): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PAPER_OVERRIDE_KEY, paperSize);
    saveTicketSettings({ paperSize });
  } catch {}
}

/**
 * Combina la configuración compartida del comercio (BD: tamaño de hoja, pie, copias, auto-PDF)
 * con la configuración local de esta PC (último tamaño elegido, nombre de puesto y carpeta de PDFs).
 */
export function resolveTicketSettings(tenant?: {
  ticketPaperSize?: '58mm' | '80mm' | 'A4' | string | null;
  ticketFooterText?: string | null;
  ticketAutoSavePdf?: boolean | null;
  ticketCopies?: number | null;
} | null): TicketPrintSettings {
  const local = getTicketSettings();
  const devicePaper = getDevicePaperSizeOverride();
  const dbPaper = tenant?.ticketPaperSize;
  const resolvedPaper: TicketPaperSize =
    devicePaper
      ?? (dbPaper === '58mm' || dbPaper === 'A4' || dbPaper === '80mm' ? dbPaper : local.paperSize);
  return {
    ...local,
    paperSize: resolvedPaper,
    footerText: tenant?.ticketFooterText !== undefined && tenant.ticketFooterText !== null ? tenant.ticketFooterText : local.footerText,
    copies: tenant?.ticketCopies === 2 ? 2 : tenant?.ticketCopies === 1 ? 1 : local.copies,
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

/** Detecta si el dispositivo actual es un teléfono/tablet móvil (donde no existe acceso directo a carpetas locales) */
export function isMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}

const DEVICE_ID_KEY = 'sm_local_device_id';
const FOLDER_SYNC_AT_KEY = 'sm_local_folder_last_sync_at';

/** Identificador persistente por dispositivo para separar configuración de carpetas entre PCs y teléfonos */
export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'unknown';
  }
}

export function getLocalFolderLastSyncAt(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(FOLDER_SYNC_AT_KEY);
  } catch {
    return null;
  }
}

export function setLocalFolderLastSyncAt(iso: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(FOLDER_SYNC_AT_KEY, iso);
  } catch {
    /* ignore */
  }
}

export async function pickTicketDirectory(options?: {
  commit?: boolean;
}): Promise<{ ok: boolean; folderName?: string; handle?: any; error?: string }> {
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
    const folderName = handle.name || 'Carpeta seleccionada';
    if (options?.commit !== false) {
      await saveTicketDirHandle(handle);
      saveTicketSettings({ folderName });
    }
    return { ok: true, folderName, handle };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: 'Selección cancelada. Elegí una carpeta para guardar los tickets automáticamente.' };
    }
    return { ok: false, error: err?.message ?? 'No se pudo acceder a la carpeta' };
  }
}

// ── Auto-verificación silenciosa, salud de carpeta y mudanza ─────────────────

const DAY_META_FILE = '.tickets-meta.json';
const DATE_FOLDER_RE = /^\d{2}-\d{2}-\d{4}$/;
const TICKET_PDF_RE = /^(ticket|cancelado)-[a-zA-Z0-9_-]+\.pdf$/i;
const INVOICE_PDF_RE = /^(factura|nota-credito)-[a-zA-Z0-9_-]+\.pdf$/i;
const FACTURAS_ROOT = 'facturas';
const PROFORMAS_ROOT = 'proformas';
let lastVerifyAt = 0;

async function ensureDayFolderMeta(dayDir: any, dateFolder: string): Promise<void> {
  try {
    const fh = await dayDir.getFileHandle(DAY_META_FILE, { create: true });
    const writable = await fh.createWritable();
    await writable.write(JSON.stringify({ app: 'sistema-modular', dateFolder }));
    await writable.close();
  } catch {
    /* ignore */
  }
}

async function readDayFolderMeta(subDir: any): Promise<string | null> {
  try {
    const fh = await subDir.getFileHandle(DAY_META_FILE, { create: false });
    const file = await fh.getFile();
    const parsed = JSON.parse(await file.text());
    if (parsed?.app === 'sistema-modular' && typeof parsed?.dateFolder === 'string' && DATE_FOLDER_RE.test(parsed.dateFolder)) {
      return parsed.dateFolder;
    }
    return null;
  } catch {
    return null;
  }
}

async function copyFileHandleToDir(fileHandle: any, targetDir: any, fileName: string, skipIfExists = true): Promise<boolean> {
  if (skipIfExists) {
    try {
      await targetDir.getFileHandle(fileName, { create: false });
      return false; // ya existe
    } catch {
      // continuar y copiar
    }
  }
  const file = await fileHandle.getFile();
  const dest = await targetDir.getFileHandle(fileName, { create: true });
  const writable = await dest.createWritable();
  await writable.write(file);
  await writable.close();
  return true;
}

export type TicketFolderHealthStatus = 'ok' | 'unconfigured' | 'needs_permission' | 'missing';

export async function checkTicketFolderHealth(): Promise<{
  status: TicketFolderHealthStatus;
  folderName: string | null;
}> {
  const dirHandle = await getTicketDirHandle();
  if (!dirHandle) return { status: 'unconfigured', folderName: null };
  const folderName = dirHandle.name || getTicketSettings().folderName || 'Carpeta de tickets';

  try {
    const perm = await dirHandle.queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') {
      return { status: 'needs_permission', folderName };
    }
    // Comprobar que la carpeta raíz sigue existiendo en disco
    for await (const _ of dirHandle.keys()) {
      break;
    }
    return { status: 'ok', folderName };
  } catch (err: any) {
    if (err?.name === 'NotFoundError') {
      return { status: 'missing', folderName };
    }
    return { status: 'needs_permission', folderName };
  }
}

/** Reactiva el permiso de la carpeta con 1 clic (o abre el selector si fue eliminada/movida) */
export async function reactivateTicketFolderPermission(): Promise<{
  ok: boolean;
  status: TicketFolderHealthStatus;
  folderName?: string;
  error?: string;
}> {
  const dirHandle = await getTicketDirHandle();
  if (!dirHandle) {
    const picked = await pickTicketDirectory({ commit: true });
    return picked.ok
      ? { ok: true, status: 'ok', folderName: picked.folderName }
      : { ok: false, status: 'unconfigured', error: picked.error };
  }
  try {
    const perm = await dirHandle.requestPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') {
      return { ok: false, status: 'needs_permission', error: 'Permiso no otorgado para la carpeta.' };
    }
    for await (const _ of dirHandle.keys()) {
      break;
    }
    // Aprovechar el permiso recién otorgado para auto-verificar en segundo plano
    verifyAndRepairTicketFolder({ force: true }).catch(() => {});
    return { ok: true, status: 'ok', folderName: dirHandle.name || getTicketSettings().folderName || undefined };
  } catch (err: any) {
    if (err?.name === 'NotFoundError') {
      const picked = await pickTicketDirectory({ commit: true });
      return picked.ok
        ? { ok: true, status: 'ok', folderName: picked.folderName }
        : { ok: false, status: 'missing', error: picked.error ?? 'La carpeta anterior ya no existe.' };
    }
    return { ok: false, status: 'needs_permission', error: err?.message ?? 'No se pudo reactivar la carpeta' };
  }
}

/**
 * Verificación y auto-reparación silenciosa (sin interrumpir al usuario):
 * - Si alguien renombró una subcarpeta DD-MM-YYYY (detectada por .tickets-meta.json o por contener
 *   exclusivamente archivos ticket-*.pdf), restaura la subcarpeta DD-MM-YYYY y mueve los PDFs allí.
 * - Si alguien arrastró archivos ticket-*.pdf sueltos a la raíz, los reubica en su DD-MM-YYYY.
 * - NUNCA toca carpetas o archivos ajenos al sistema.
 */
export async function verifyAndRepairTicketFolder(options?: {
  force?: boolean;
}): Promise<{
  status: TicketFolderHealthStatus;
  repairedFolders: number;
  repairedFiles: number;
}> {
  const now = Date.now();
  if (!options?.force && now - lastVerifyAt < 30_000) {
    return { status: 'ok', repairedFolders: 0, repairedFiles: 0 };
  }

  const dirHandle = await getTicketDirHandle();
  if (!dirHandle) return { status: 'unconfigured', repairedFolders: 0, repairedFiles: 0 };

  try {
    const perm = await dirHandle.queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') {
      return { status: 'needs_permission', repairedFolders: 0, repairedFiles: 0 };
    }
  } catch {
    return { status: 'needs_permission', repairedFolders: 0, repairedFiles: 0 };
  }

  lastVerifyAt = now;
  let repairedFolders = 0;
  let repairedFiles = 0;

  try {
    const entries: Array<[string, any]> = [];
    for await (const pair of dirHandle.entries()) {
      entries.push(pair);
    }

    for (const [name, handle] of entries) {
      // 1. PDFs de ticket sueltos en la carpeta raíz -> reubicar en su DD-MM-YYYY
      if (handle.kind === 'file' && TICKET_PDF_RE.test(name)) {
        try {
          const file = await handle.getFile();
          const dateFolder = getDateFolderName(file.lastModified || Date.now());
          const dayDir = await dirHandle.getDirectoryHandle(dateFolder, { create: true });
          await ensureDayFolderMeta(dayDir, dateFolder);
          await copyFileHandleToDir(handle, dayDir, name, true);
          await dirHandle.removeEntry(name);
          repairedFiles += 1;
        } catch {
          /* ignore */
        }
        continue;
      }

      // 2. Subcarpetas con nombre válido DD-MM-YYYY -> asegurar marca .tickets-meta.json si tiene PDFs nuestros
      if (handle.kind === 'directory' && DATE_FOLDER_RE.test(name)) {
        const existingMeta = await readDayFolderMeta(handle);
        if (!existingMeta) {
          let hasOurPdf = false;
          for await (const [childName, childHandle] of handle.entries()) {
            if (childHandle.kind === 'file' && TICKET_PDF_RE.test(childName)) {
              hasOurPdf = true;
              break;
            }
          }
          if (hasOurPdf) {
            await ensureDayFolderMeta(handle, name);
          }
        }
        continue;
      }

      // 3. Subcarpetas que NO matchean DD-MM-YYYY -> chequear si fueron renombradas por error
      if (handle.kind === 'directory' && !DATE_FOLDER_RE.test(name)) {
        if (name === FACTURAS_ROOT || name === PROFORMAS_ROOT) {
          // También auto-verificar subcarpetas DD-MM-YYYY dentro de /facturas
          try {
            for await (const [subName, subHandle] of handle.entries()) {
              if (subHandle.kind === 'file' && INVOICE_PDF_RE.test(subName)) {
                const file = await subHandle.getFile();
                const df = getDateFolderName(file.lastModified || Date.now());
                const dayDir = await handle.getDirectoryHandle(df, { create: true });
                await ensureDayFolderMeta(dayDir, df);
                await copyFileHandleToDir(subHandle, dayDir, subName, true);
                await handle.removeEntry(subName);
                repairedFiles += 1;
              } else if (subHandle.kind === 'directory' && !DATE_FOLDER_RE.test(subName)) {
                const subMeta = await readDayFolderMeta(subHandle);
                const subFiles: Array<{ name: string; handle: any }> = [];
                let foreign = false;
                for await (const [cn, ch] of subHandle.entries()) {
                  if (cn === DAY_META_FILE) continue;
                  if (ch.kind === 'file' && INVOICE_PDF_RE.test(cn)) {
                    subFiles.push({ name: cn, handle: ch });
                  } else {
                    foreign = true;
                  }
                }
                if (!foreign && (subMeta || subFiles.length > 0)) {
                  const target =
                    subMeta ||
                    getDateFolderName((await subFiles[0].handle.getFile()).lastModified || Date.now());
                  if (DATE_FOLDER_RE.test(target)) {
                    const dayDir = await handle.getDirectoryHandle(target, { create: true });
                    await ensureDayFolderMeta(dayDir, target);
                    for (const sf of subFiles) {
                      await copyFileHandleToDir(sf.handle, dayDir, sf.name, true);
                      repairedFiles += 1;
                    }
                    await handle.removeEntry(subName, { recursive: true });
                    repairedFolders += 1;
                  }
                }
              }
            }
          } catch {
            /* ignore */
          }
          continue;
        }
        const metaDate = await readDayFolderMeta(handle);
        const childFiles: Array<{ name: string; handle: any }> = [];
        let hasForeignContent = false;

        for await (const [childName, childHandle] of handle.entries()) {
          if (childName === DAY_META_FILE) continue;
          if (childHandle.kind === 'file' && TICKET_PDF_RE.test(childName)) {
            childFiles.push({ name: childName, handle: childHandle });
          } else {
            hasForeignContent = true;
          }
        }

        // Regla de seguridad: nunca tocar carpetas que contengan archivos ajenos
        if (hasForeignContent) continue;
        if (!metaDate && childFiles.length === 0) continue;

        let targetDate = metaDate;
        if (!targetDate && childFiles.length > 0) {
          try {
            const firstFile = await childFiles[0].handle.getFile();
            targetDate = getDateFolderName(firstFile.lastModified || Date.now());
          } catch {
            continue;
          }
        }
        if (!targetDate || !DATE_FOLDER_RE.test(targetDate)) continue;

        try {
          const dayDir = await dirHandle.getDirectoryHandle(targetDate, { create: true });
          await ensureDayFolderMeta(dayDir, targetDate);
          for (const cf of childFiles) {
            await copyFileHandleToDir(cf.handle, dayDir, cf.name, true);
            repairedFiles += 1;
          }
          await dirHandle.removeEntry(name, { recursive: true });
          repairedFolders += 1;
        } catch {
          /* ignore */
        }
      }
    }

    return { status: 'ok', repairedFolders, repairedFiles };
  } catch (err: any) {
    if (err?.name === 'NotFoundError') {
      return { status: 'missing', repairedFolders: 0, repairedFiles: 0 };
    }
    return { status: 'ok', repairedFolders, repairedFiles };
  }
}

/** Inspecciona una carpeta anterior para saber cuántos tickets nuestros hay para mudar */
export async function inspectTicketFolderForMigration(oldDirHandle: any): Promise<{
  ok: boolean;
  folderName: string;
  dayFolders: number;
  totalFiles: number;
}> {
  if (!oldDirHandle) return { ok: false, folderName: '', dayFolders: 0, totalFiles: 0 };
  const folderName = oldDirHandle.name || 'Carpeta anterior';
  try {
    let perm = await oldDirHandle.queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') {
      perm = await oldDirHandle.requestPermission?.({ mode: 'readwrite' });
    }
    if (perm !== 'granted') return { ok: false, folderName, dayFolders: 0, totalFiles: 0 };

    let dayFolders = 0;
    let totalFiles = 0;

    for await (const [name, handle] of oldDirHandle.entries()) {
      if (handle.kind === 'file' && TICKET_PDF_RE.test(name)) {
        totalFiles += 1;
      } else if (handle.kind === 'directory') {
        if (name === FACTURAS_ROOT || name === PROFORMAS_ROOT) {
          for await (const [subName, subHandle] of handle.entries()) {
            if (subHandle.kind === 'file' && INVOICE_PDF_RE.test(subName)) {
              totalFiles += 1;
            } else if (subHandle.kind === 'directory') {
              let cnt = 0;
              for await (const [cn, ch] of subHandle.entries()) {
                if (ch.kind === 'file' && INVOICE_PDF_RE.test(cn)) cnt += 1;
              }
              if (cnt > 0) {
                dayFolders += 1;
                totalFiles += cnt;
              }
            }
          }
          continue;
        }
        const metaDate = await readDayFolderMeta(handle);
        if (DATE_FOLDER_RE.test(name) || metaDate) {
          let folderPdfs = 0;
          for await (const [cn, ch] of handle.entries()) {
            if (ch.kind === 'file' && TICKET_PDF_RE.test(cn)) folderPdfs += 1;
          }
          if (folderPdfs > 0) {
            dayFolders += 1;
            totalFiles += folderPdfs;
          }
        }
      }
    }

    return { ok: true, folderName, dayFolders, totalFiles };
  } catch {
    return { ok: false, folderName, dayFolders: 0, totalFiles: 0 };
  }
}

/** Muda (copia o mueve) todos los tickets y subcarpetas DD-MM-YYYY de una carpeta vieja a una nueva */
export async function migrateTicketFolder(
  oldDirHandle: any,
  newDirHandle: any,
  mode: 'copy' | 'move',
  onProgress?: (done: number, total: number) => void,
): Promise<{ ok: boolean; migratedFiles: number; error?: string }> {
  try {
    const isSame = await oldDirHandle.isSameEntry?.(newDirHandle);
    if (isSame) return { ok: true, migratedFiles: 0 };

    const tasks: Array<{
      srcDir: any;
      srcSubfolderName: string | null;
      isInvoice: boolean;
      targetDateFolder: string;
      fileName: string;
      fileHandle: any;
    }> = [];

    for await (const [name, handle] of oldDirHandle.entries()) {
      if (handle.kind === 'file' && TICKET_PDF_RE.test(name)) {
        const file = await handle.getFile();
        tasks.push({
          srcDir: oldDirHandle,
          srcSubfolderName: null,
          isInvoice: false,
          targetDateFolder: getDateFolderName(file.lastModified || Date.now()),
          fileName: name,
          fileHandle: handle,
        });
      } else if (handle.kind === 'directory') {
        if (name === FACTURAS_ROOT || name === PROFORMAS_ROOT) {
          for await (const [subName, subHandle] of handle.entries()) {
            if (subHandle.kind === 'file' && INVOICE_PDF_RE.test(subName)) {
              const file = await subHandle.getFile();
              tasks.push({
                srcDir: handle,
                srcSubfolderName: null,
                isInvoice: true,
                targetDateFolder: getDateFolderName(file.lastModified || Date.now()),
                fileName: subName,
                fileHandle: subHandle,
              });
            } else if (subHandle.kind === 'directory') {
              const subMeta = await readDayFolderMeta(subHandle);
              const tDate = subMeta ?? (DATE_FOLDER_RE.test(subName) ? subName : null);
              if (!tDate) continue;
              for await (const [cn, ch] of subHandle.entries()) {
                if (ch.kind === 'file' && INVOICE_PDF_RE.test(cn)) {
                  tasks.push({
                    srcDir: subHandle,
                    srcSubfolderName: `${FACTURAS_ROOT}/${subName}`,
                    isInvoice: true,
                    targetDateFolder: tDate,
                    fileName: cn,
                    fileHandle: ch,
                  });
                }
              }
            }
          }
          continue;
        }
        const metaDate = await readDayFolderMeta(handle);
        const targetDate = metaDate ?? (DATE_FOLDER_RE.test(name) ? name : null);
        if (!targetDate) continue;
        for await (const [cn, ch] of handle.entries()) {
          if (ch.kind === 'file' && TICKET_PDF_RE.test(cn)) {
            tasks.push({
              srcDir: handle,
              srcSubfolderName: name,
              isInvoice: false,
              targetDateFolder: targetDate,
              fileName: cn,
              fileHandle: ch,
            });
          }
        }
      }
    }

    let done = 0;
    const total = tasks.length;
    onProgress?.(0, total);
    const touchedSubfolders = new Set<string>();

    for (const t of tasks) {
      const destParent = t.isInvoice
        ? await newDirHandle.getDirectoryHandle(FACTURAS_ROOT, { create: true })
        : newDirHandle;
      const destDayDir = await destParent.getDirectoryHandle(t.targetDateFolder, { create: true });
      await ensureDayFolderMeta(destDayDir, t.targetDateFolder);
      await copyFileHandleToDir(t.fileHandle, destDayDir, t.fileName, true);
      if (mode === 'move') {
        try {
          await t.srcDir.removeEntry(t.fileName);
          if (t.srcSubfolderName) touchedSubfolders.add(t.srcSubfolderName);
        } catch {
          /* ignore */
        }
      }
      done += 1;
      onProgress?.(done, total);
    }

    // Si fue 'move', limpiar subcarpetas vacías (o que solo tengan .tickets-meta.json) en la carpeta vieja
    if (mode === 'move') {
      for (const subName of touchedSubfolders) {
        try {
          const subDir = await oldDirHandle.getDirectoryHandle(subName, { create: false });
          let remaining = 0;
          for await (const [cn] of subDir.entries()) {
            if (cn !== DAY_META_FILE) remaining += 1;
          }
          if (remaining === 0) {
            await oldDirHandle.removeEntry(subName, { recursive: true });
          }
        } catch {
          /* ignore */
        }
      }
    }

    return { ok: true, migratedFiles: done };
  } catch (err: any) {
    return { ok: false, migratedFiles: 0, error: err?.message ?? 'Error al mudar los tickets' };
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
  if (ticket.loyaltySummary && !ticket.isCancelled) {
    const lbl = ticket.loyaltySummary.pointsLabel || 'pts';
    push(sep);
    if (ticket.loyaltySummary.pointsRedeemed > 0) {
      pushWrapped(`Canje: ${ticket.loyaltySummary.rewardName || 'Premio'} (-${ticket.loyaltySummary.pointsRedeemed} ${lbl})`);
    }
    if (ticket.loyaltySummary.pointsEarned > 0) {
      pushWrapped(`Puntos ganados: +${ticket.loyaltySummary.pointsEarned} ${lbl}`);
    }
    pushWrapped(`Nuevo saldo: ${ticket.loyaltySummary.newBalance} ${lbl}`, 'F2');
  }
  push(sep);
  if (ticket.isCancelled) {
    push(centerLine('COMPROBANTE DE ANULACION', maxChars), 'F2');
  } else {
    push(centerLine('DOCUMENTO NO VALIDO COMO FACTURA', maxChars), 'F2');
    if (settings.footerText.trim()) {
      pushWrapped(settings.footerText.trim());
    }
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
        // Verificación silenciosa en segundo plano (repara carpetas renombradas o PDFs sueltos)
        verifyAndRepairTicketFolder().catch(() => {});

        const dayDir = await dirHandle.getDirectoryHandle(dateFolder, { create: true });
        await ensureDayFolderMeta(dayDir, dateFolder);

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
      // Si la carpeta raíz fue borrada/movida, no perder el ticket: caer a descarga directa
      if (err?.name !== 'NotFoundError') {
        return {
          ok: false,
          mode: 'folder',
          fileName,
          relativePath,
          error: err?.message ?? 'No se pudo escribir en la carpeta configurada',
        };
      }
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

  const copyLabels = settings.copies === 2 && !ticket.isCancelled
    ? ['ORIGINAL — CLIENTE', 'DUPLICADO — COMERCIO']
    : [null];

  const buildTicketBody = (copyLabel: string | null) => `
    ${topBannerHtml}
    ${copyLabel ? `<div class="copy-banner">${esc(copyLabel)}</div>` : ''}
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
    ${ticket.loyaltySummary && !ticket.isCancelled ? `<div class="sep"></div>
      ${ticket.loyaltySummary.pointsRedeemed > 0 ? `<div>Canje: ${esc(ticket.loyaltySummary.rewardName || 'Premio')} (-${ticket.loyaltySummary.pointsRedeemed} ${esc(ticket.loyaltySummary.pointsLabel || 'pts')})</div>` : ''}
      ${ticket.loyaltySummary.pointsEarned > 0 ? `<div>Puntos ganados: <strong>+${ticket.loyaltySummary.pointsEarned} ${esc(ticket.loyaltySummary.pointsLabel || 'pts')}</strong></div>` : ''}
      <div><strong>Nuevo saldo: ${ticket.loyaltySummary.newBalance} ${esc(ticket.loyaltySummary.pointsLabel || 'pts')}</strong></div>` : ''}
    <div class="sep"></div>
    <div class="c">${ticket.isCancelled ? '<strong>COMPROBANTE DE ANULACIÓN</strong>' : `<div style="font-size:10px;font-weight:bold;margin-bottom:4px;">DOCUMENTO NO VÁLIDO COMO FACTURA</div>${esc(settings.footerText || '¡Gracias por tu compra!')}`}</div>
  `;

  const allCopiesHtml = copyLabels
    .map((lbl, idx) => `<div class="${idx < copyLabels.length - 1 ? 'ticket-copy-break' : ''}">${buildTicketBody(lbl)}</div>`)
    .join('');

  win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Ticket #${esc(ticket.ticketNumber)}${ticket.isCancelled ? ' - CANCELADO' : ''}</title><style>
    *{box-sizing:border-box;}
    html,body{margin:0;padding:0;background:#fff;color:#000;}
    body{font-family:monospace;font-size:${fontSizeCss};width:100%;max-width:${pageWidthCss};margin:0 auto;padding:${settings.paperSize === 'A4' ? '12mm' : '3mm'};}
    h2{margin:0 0 4px;font-size:15px;text-align:center;}
    .c{text-align:center;} .sep{border-top:1px dashed #000;margin:8px 0;}
    table{width:100%;border-collapse:collapse;}
    .tot{font-size:15px;font-weight:bold;}
    .cancel-banner{border:3px solid #000;background:#000;color:#fff;font-size:22px;font-weight:900;text-align:center;letter-spacing:2px;padding:6px 4px;margin-bottom:10px;}
    .reprint-banner{border:2px dashed #000;font-size:12px;font-weight:900;text-align:center;padding:4px;margin-bottom:8px;}
    .copy-banner{border:1px solid #000;font-size:10px;font-weight:900;text-align:center;padding:2px 4px;margin-bottom:6px;letter-spacing:0.5px;}
    .ticket-copy-break{page-break-after:always;break-after:page;margin-bottom:16px;padding-bottom:12px;border-bottom:2px dotted #999;}
    @media print{
      @page{margin:${settings.paperSize === 'A4' ? '10mm' : '0'};size:${pageSizeCss};}
      body{width:100%;max-width:100%;margin:0;padding:${settings.paperSize === 'A4' ? '0' : '2mm'};}
      .ticket-copy-break{border-bottom:none;margin-bottom:0;padding-bottom:0;}
    }
  </style></head><body>
    ${allCopiesHtml}
    <script>window.onload=function(){window.print();setTimeout(function(){window.close();},400);};</script>
  </body></html>`);
  win.document.close();

  if (!ticket.isCancelled) {
    markLocalTicketPrinted(getTicketTrackKey(ticket));
  }
  return true;
}

// ── Facturas Electrónicas ARCA / AFIP (PDF + Impresión + Subcarpeta facturas/DD-MM-YYYY) ──

export interface PrintableInvoiceData {
  documentId: string;
  invoiceType: 'AFIP_A' | 'AFIP_B' | 'AFIP_C' | 'CREDIT_NOTE_A' | 'CREDIT_NOTE_B' | 'CREDIT_NOTE_C' | string;
  docNumber: string; // ej: "0001-00000123"
  storeName: string;
  storeAddress?: string | null;
  storePhone?: string | null;
  emitterCuit?: string | null;
  puntoVenta?: number | null;
  dateLabel: string;
  createdAt?: string | Date | null;
  recipientName?: string | null;
  recipientDoc?: string | null;
  paymentMethodLabel: string;
  items: Array<{ name: string; qty: number; unitPrice: number; subtotal: number }>;
  netAmount?: number | null;
  ivaAmount?: number | null;
  total: number;
  cae?: string | null;
  caeExpiry?: string | null;
  afipQrUrl?: string | null;
  simulated?: boolean;
  pendingArca?: boolean;
}

function getInvoiceLetterAndMeta(type: string): { letter: string; code: string; title: string; isCreditNote: boolean } {
  switch (type) {
    case 'AFIP_A':        return { letter: 'A', code: 'Cod. 01', title: 'FACTURA A', isCreditNote: false };
    case 'AFIP_B':        return { letter: 'B', code: 'Cod. 06', title: 'FACTURA B', isCreditNote: false };
    case 'AFIP_C':        return { letter: 'C', code: 'Cod. 11', title: 'FACTURA C', isCreditNote: false };
    case 'NC_A':
    case 'CREDIT_NOTE_A': return { letter: 'A', code: 'Cod. 03', title: 'NOTA DE CREDITO A', isCreditNote: true };
    case 'NC_B':
    case 'CREDIT_NOTE_B': return { letter: 'B', code: 'Cod. 08', title: 'NOTA DE CREDITO B', isCreditNote: true };
    case 'NC_C':
    case 'CREDIT_NOTE_C': return { letter: 'C', code: 'Cod. 13', title: 'NOTA DE CREDITO C', isCreditNote: true };
    case 'PROFORMA':      return { letter: 'X', code: 'Sin validez fiscal', title: 'PREFACTURA / PROFORMA', isCreditNote: false };
    default:              return { letter: 'C', code: 'Cod. 11', title: 'FACTURA ELECTRONICA', isCreditNote: false };
  }
}

export function getCanonicalInvoiceFileName(inv: Pick<PrintableInvoiceData, 'invoiceType' | 'docNumber'>): string {
  const meta = getInvoiceLetterAndMeta(inv.invoiceType);
  const cleanNum = inv.docNumber.replace(/[^a-zA-Z0-9_-]/g, '');
  if (inv.invoiceType === 'PROFORMA') {
    return `proforma-${cleanNum}.pdf`;
  }
  const prefix = meta.isCreditNote ? 'nota-credito' : 'factura';
  return `${prefix}-${meta.letter}-${cleanNum}.pdf`;
}

export function buildInvoicePdfBlob(inv: PrintableInvoiceData, settings: TicketPrintSettings): Blob {
  const meta = getInvoiceLetterAndMeta(inv.invoiceType);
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
  const push = (text: string, font: 'F1' | 'F2' = 'F1', size = fontSize) => lines.push({ text, font, size });
  const pushWrapped = (text: string, font: 'F1' | 'F2' = 'F1', size = fontSize) => {
    const chars = Math.max(12, Math.floor(usableWidth / (size * 0.6)) - 1);
    for (const part of wrapLine(text, chars)) lines.push({ text: part, font, size });
  };
  const pushCenteredWrapped = (text: string, font: 'F1' | 'F2' = 'F1', size = fontSize) => {
    const chars = Math.max(12, Math.floor(usableWidth / (size * 0.6)) - 1);
    for (const part of wrapLine(text, chars)) {
      lines.push({ text: centerLine(part, chars), font, size });
    }
  };

  push(eqSep, 'F2');
  pushCenteredWrapped(meta.title, 'F2', fontSize + 1);
  if (meta.code) pushCenteredWrapped(`(${meta.code})`, 'F2', fontSize);
  pushCenteredWrapped(`Nro: ${inv.docNumber}`, 'F2');
  if (inv.pendingArca) {
    pushCenteredWrapped('[PENDIENTE DE FACTURAR EN ARCA]', 'F2');
    pushCenteredWrapped('COMPROBANTE PROVISORIO - SIN CAE', 'F2');
  } else if (inv.simulated) {
    pushCenteredWrapped('[COMPROBANTE DE PRUEBA - SIN VALIDEZ FISCAL]', 'F2');
  }
  push(eqSep, 'F2');

  pushWrapped(inv.storeName.toUpperCase(), 'F2');
  if (inv.emitterCuit) pushWrapped(`CUIT Emisor: ${inv.emitterCuit}`);
  if (inv.storeAddress) pushWrapped(inv.storeAddress);
  if (inv.storePhone) pushWrapped(`Tel: ${inv.storePhone}`);
  push(sep);
  pushWrapped(`Fecha: ${inv.dateLabel}`);
  pushWrapped(`Cliente: ${inv.recipientName?.trim() || 'Consumidor Final'}`);
  if (inv.recipientDoc?.trim()) pushWrapped(`Doc/CUIT: ${inv.recipientDoc.trim()}`);
  push(sep);

  for (const item of inv.items) {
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
  if (inv.netAmount != null && inv.ivaAmount != null && inv.ivaAmount > 0) {
    const netStr = fmtARS(inv.netAmount);
    const ivaStr = fmtARS(inv.ivaAmount);
    push(`Subtotal Neto${' '.repeat(Math.max(1, maxChars - 13 - netStr.length))}${netStr}`);
    push(`IVA${' '.repeat(Math.max(1, maxChars - 3 - ivaStr.length))}${ivaStr}`);
  }
  const totalStr = fmtARS(inv.total);
  push(`TOTAL${' '.repeat(Math.max(1, maxChars - 5 - totalStr.length))}${totalStr}`, 'F2');
  pushWrapped(`Pago: ${inv.paymentMethodLabel}`);
  push(sep);

  if (inv.invoiceType === 'PROFORMA') {
    pushCenteredWrapped('Documento no valido como factura', 'F2');
  } else if (inv.pendingArca) {
    pushCenteredWrapped('PENDIENTE DE FACTURAR EN ARCA', 'F2');
    pushCenteredWrapped('Se enviara automaticamente al volver internet', 'F1');
  } else {
    if (inv.cae) {
      pushWrapped(`CAE: ${inv.cae}`, 'F2');
      if (inv.caeExpiry) pushWrapped(`Vto. CAE: ${inv.caeExpiry}`);
    }
    pushCenteredWrapped('Comprobante Autorizado ARCA / AFIP', 'F2');
  }

  const hasQr = Boolean(inv.afipQrUrl);
  const qrSizePt = settings.paperSize === '58mm' ? 76 : settings.paperSize === 'A4' ? 96 : 86;
  const qrSpacePt = hasQr ? qrSizePt + 16 : 0;

  const totalTextHeight = lines.reduce((acc, l) => acc + Math.round((l.size ?? fontSize) * 1.45), 0);
  const contentHeight = totalTextHeight + qrSpacePt + margin * 2 + 14;
  const pageHeight = settings.paperSize === 'A4' ? Math.max(842, contentHeight) : Math.max(240, contentHeight);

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
  if (hasQr && inv.afipQrUrl) {
    const qrX = Math.max(margin, Math.round((pageWidth - qrSizePt) / 2));
    const qrY = Math.max(margin, y - qrSizePt - 10);
    streamOps.push(...buildAfipQrPdfOps(inv.afipQrUrl, qrX, qrY, qrSizePt));
  }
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

/**
 * Guarda una Factura / Nota de Crédito ARCA en su propia subcarpeta `facturas/DD-MM-YYYY/factura-...pdf`
 * (sin duplicados y con fallback a descarga si no hay carpeta configurada).
 */
export async function saveInvoicePdfToFolder(
  inv: PrintableInvoiceData,
  settings = getTicketSettings(),
  options?: { skipDownloadFallback?: boolean },
): Promise<{
  ok: boolean;
  mode: 'folder' | 'download' | 'skipped';
  fileName: string;
  relativePath: string;
  skippedDuplicate?: boolean;
  error?: string;
}> {
  const isProforma = inv.invoiceType === 'PROFORMA';
  const rootFolder = isProforma ? PROFORMAS_ROOT : FACTURAS_ROOT;
  const dateFolder = getDateFolderName(inv.createdAt);
  const fileName = getCanonicalInvoiceFileName(inv);
  const relativePath = `${rootFolder}/${dateFolder}/${fileName}`;
  const trackKey = `${isProforma ? 'proforma' : 'invoice'}:${inv.documentId}`;

  const track = getLocalTicketTrack(trackKey);
  if (track.pdfSaved && !options?.skipDownloadFallback) {
    return { ok: true, mode: 'folder', fileName, relativePath, skippedDuplicate: true };
  }

  const blob = buildInvoicePdfBlob(inv, settings);
  const dirHandle = await getTicketDirHandle();
  if (dirHandle) {
    try {
      let perm = await dirHandle.queryPermission?.({ mode: 'readwrite' });
      if (perm !== 'granted' && !options?.skipDownloadFallback) {
        perm = await dirHandle.requestPermission?.({ mode: 'readwrite' });
      }
      if (perm === 'granted') {
        const rootDir = await dirHandle.getDirectoryHandle(rootFolder, { create: true });
        const dayDir = await rootDir.getDirectoryHandle(dateFolder, { create: true });
        await ensureDayFolderMeta(dayDir, dateFolder);

        try {
          await dayDir.getFileHandle(fileName, { create: false });
          markLocalTicketPdfSaved(trackKey, relativePath, dateFolder);
          return { ok: true, mode: 'folder', fileName, relativePath, skippedDuplicate: true };
        } catch {
          // No existe aún: crearlo
        }

        const fh = await dayDir.getFileHandle(fileName, { create: true });
        const writable = await fh.createWritable();
        await writable.write(blob);
        await writable.close();
        markLocalTicketPdfSaved(trackKey, relativePath, dateFolder);
        return { ok: true, mode: 'folder', fileName, relativePath };
      }
    } catch (err: any) {
      if (err?.name !== 'NotFoundError') {
        return { ok: false, mode: 'folder', fileName, relativePath, error: err?.message ?? 'Error al guardar PDF' };
      }
    }
  }

  if (options?.skipDownloadFallback) {
    return { ok: false, mode: 'skipped', fileName, relativePath };
  }

  // Fallback: descarga directa
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  markLocalTicketPdfSaved(trackKey, relativePath, dateFolder);
  return { ok: true, mode: 'download', fileName, relativePath };
}

export async function saveProformaPdfToFolder(
  proforma: PrintableInvoiceData,
  settings = getTicketSettings(),
  options?: { skipDownloadFallback?: boolean },
) {
  return saveInvoicePdfToFolder({ ...proforma, invoiceType: 'PROFORMA' }, settings, options);
}

export interface LocalFolderDocumentEntry {
  kind: 'FACTURA' | 'PROFORMA';
  dateFolder: string;
  fileName: string;
  relativePath: string;
  size: number;
  lastModified: number;
}

/** Lista los PDFs guardados en las subcarpetas `facturas/` y `proformas/` de la carpeta local del usuario */
export async function listLocalFolderDocuments(): Promise<{
  supported: boolean;
  hasFolder: boolean;
  folderName: string | null;
  documents: LocalFolderDocumentEntry[];
}> {
  if (!isDirectoryPickerSupported() || isMobileDevice()) {
    return { supported: false, hasFolder: false, folderName: null, documents: [] };
  }
  const dirHandle = await getTicketDirHandle();
  if (!dirHandle) {
    return { supported: true, hasFolder: false, folderName: null, documents: [] };
  }
  try {
    const perm = await dirHandle.queryPermission?.({ mode: 'read' });
    if (perm !== 'granted') {
      return { supported: true, hasFolder: false, folderName: dirHandle.name ?? null, documents: [] };
    }
    const docs: LocalFolderDocumentEntry[] = [];
    const scanRoot = async (rootName: string, kind: 'FACTURA' | 'PROFORMA') => {
      try {
        const rootDir = await dirHandle.getDirectoryHandle(rootName, { create: false });
        for await (const [dayName, dayEntry] of rootDir.entries()) {
          if (dayEntry.kind !== 'directory') continue;
          for await (const [fileName, fileEntry] of dayEntry.entries()) {
            if (fileEntry.kind !== 'file' || !fileName.toLowerCase().endsWith('.pdf')) continue;
            try {
              const f = await fileEntry.getFile();
              docs.push({
                kind,
                dateFolder: dayName,
                fileName,
                relativePath: `${rootName}/${dayName}/${fileName}`,
                size: f.size,
                lastModified: f.lastModified,
              });
            } catch {
              /* ignore unreadable file */
            }
          }
        }
      } catch {
        /* subfolder doesn't exist yet */
      }
    };
    await scanRoot(FACTURAS_ROOT, 'FACTURA');
    await scanRoot(PROFORMAS_ROOT, 'PROFORMA');
    docs.sort((a, b) => b.lastModified - a.lastModified);
    return {
      supported: true,
      hasFolder: true,
      folderName: dirHandle.name ?? null,
      documents: docs,
    };
  } catch {
    return { supported: true, hasFolder: false, folderName: dirHandle.name ?? null, documents: [] };
  }
}

/** Abre un PDF directamente desde la carpeta local del usuario (sin descargarlo del servidor) */
export async function openLocalFolderDocument(relativePath: string): Promise<boolean> {
  const dirHandle = await getTicketDirHandle();
  if (!dirHandle) return false;
  try {
    const parts = relativePath.split('/').filter(Boolean);
    if (parts.length < 2) return false;
    let cur = dirHandle;
    for (let i = 0; i < parts.length - 1; i++) {
      cur = await cur.getDirectoryHandle(parts[i], { create: false });
    }
    const fh = await cur.getFileHandle(parts[parts.length - 1], { create: false });
    const file = await fh.getFile();
    const url = URL.createObjectURL(file);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  } catch {
    return false;
  }
}

/** Imprime 1 o múltiples Prefacturas / Facturas ARCA juntas en un solo documento multipágina */
export function openBrowserPrintBatchDocuments(
  docs: PrintableInvoiceData[],
  settings = getTicketSettings(),
): boolean {
  if (docs.length === 0) return false;
  if (docs.length === 1) return openBrowserPrintInvoice(docs[0], settings);
  const win = window.open('', '_blank', settings.paperSize === 'A4' ? 'width=860,height=920' : 'width=440,height=720');
  if (!win) return false;

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pageWidthCss =
    settings.paperSize === '58mm' ? '54mm' : settings.paperSize === 'A4' ? '185mm' : '72mm';
  const pageSizeCss =
    settings.paperSize === '58mm' ? '58mm auto' : settings.paperSize === 'A4' ? 'A4 portrait' : '80mm auto';
  const fontSizeCss = settings.paperSize === '58mm' ? '10px' : settings.paperSize === 'A4' ? '13px' : '12px';

  const pagesHtml = docs.map((inv, idx) => {
    const meta = getInvoiceLetterAndMeta(inv.invoiceType);
    const itemsHtml = inv.items
      .map(
        (it) => `<tr>
          <td>${esc(it.name)}</td>
          <td style="text-align:right">${it.qty}</td>
          <td style="text-align:right">$${Math.round(it.unitPrice).toLocaleString('es-AR')}</td>
          <td style="text-align:right"><strong>$${Math.round(it.subtotal).toLocaleString('es-AR')}</strong></td>
        </tr>`,
      )
      .join('');
    const qrHtml = inv.afipQrUrl
      ? `<div style="text-align:center;margin-top:8px;"><img src="https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${encodeURIComponent(inv.afipQrUrl)}" style="width:96px;height:96px;" /></div>`
      : '';
    return `<div class="doc-page"${idx < docs.length - 1 ? ' style="page-break-after:always;"' : ''}>
      <div class="head">
        <div class="letter">${esc(meta.letter)}</div>
        <div>
          <div class="title">${esc(meta.title)}</div>
          <div class="sub">${esc(meta.code)} · Nro: ${esc(inv.docNumber)}</div>
          <div class="sub">${esc(inv.storeName)} · ${esc(inv.dateLabel)}</div>
          ${inv.storeAddress ? `<div class="sub">${esc(inv.storeAddress)}</div>` : ''}
        </div>
      </div>
      <div class="meta">
        <div><strong>Cliente:</strong> ${esc(inv.recipientName || 'Consumidor Final')}${inv.recipientDoc ? ` · Doc: ${esc(inv.recipientDoc)}` : ''}</div>
        <div><strong>Forma de pago:</strong> ${esc(inv.paymentMethodLabel)}</div>
      </div>
      <table>
        <thead><tr><th>Producto</th><th style="text-align:right">Cant.</th><th style="text-align:right">Unit.</th><th style="text-align:right">Subt.</th></tr></thead>
        <tbody>${itemsHtml}</tbody>
      </table>
      <div class="tot">TOTAL: $${Math.round(inv.total).toLocaleString('es-AR')}</div>
      ${inv.cae ? `<div class="cae">CAE: <strong>${esc(inv.cae)}</strong>${inv.caeExpiry ? ` · Vto: ${esc(inv.caeExpiry)}` : ''}</div>` : `<div class="cae">Documento no válido como factura fiscal</div>`}
      ${qrHtml}
    </div>`;
  }).join('');

  win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Comprobantes (${docs.length})</title><style>
    @page { size: ${pageSizeCss}; margin: 8mm; }
    body { font-family: system-ui, -apple-system, sans-serif; font-size: ${fontSizeCss}; color: #111; margin: 0 auto; width: ${pageWidthCss}; }
    .doc-page { padding: 8px 0; }
    .head { display: flex; align-items: center; gap: 10px; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 8px; }
    .letter { width: 34px; height: 34px; border: 2px solid #111; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 18px; flex-shrink: 0; }
    .title { font-weight: 900; font-size: 1.15em; }
    .sub { font-size: 0.85em; color: #444; }
    .meta { font-size: 0.9em; margin-bottom: 8px; line-height: 1.4; }
    table { width: 100%; border-collapse: collapse; margin: 6px 0; }
    th, td { border-bottom: 1px solid #d1d5db; padding: 4px 3px; text-align: left; }
    th { font-size: 0.85em; text-transform: uppercase; color: #555; }
    .tot { font-size: 1.25em; font-weight: 900; text-align: right; margin-top: 8px; border-top: 2px solid #111; padding-top: 6px; }
    .cae { font-size: 0.82em; color: #444; text-align: center; margin-top: 8px; }
  </style></head><body>${pagesHtml}<script>window.onload=function(){window.print();};</script></body></html>`);
  win.document.close();
  return true;
}

/** Imprime una Factura Electrónica ARCA respetando el tamaño de hoja configurado (58mm, 80mm o A4) con QR oficial */
export function openBrowserPrintInvoice(inv: PrintableInvoiceData, settings = getTicketSettings()): boolean {
  const win = window.open('', '_blank', settings.paperSize === 'A4' ? 'width=820,height=900' : 'width=420,height=680');
  if (!win) return false;

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const meta = getInvoiceLetterAndMeta(inv.invoiceType);
  const pageWidthCss =
    settings.paperSize === '58mm' ? '54mm' : settings.paperSize === 'A4' ? '185mm' : '72mm';
  const pageSizeCss =
    settings.paperSize === '58mm' ? '58mm auto' : settings.paperSize === 'A4' ? 'A4 portrait' : '80mm auto';
  const fontSizeCss = settings.paperSize === '58mm' ? '10px' : settings.paperSize === 'A4' ? '13px' : '12px';

  const qrImgHtml = inv.afipQrUrl
    ? `<div class="c" style="margin:8px 0;">${renderAfipQrSvg(inv.afipQrUrl, 96)}</div>`
    : '';

  const rowsHtml = inv.items
    .map(
      (i) =>
        `<tr><td style="padding:3px 0;">${i.qty}x ${esc(i.name)}</td><td style="text-align:right;white-space:nowrap;">${esc(fmtARS(i.subtotal))}</td></tr>`,
    )
    .join('');

  win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${esc(meta.title)} ${esc(inv.docNumber)}</title><style>
    *{box-sizing:border-box;}
    html,body{margin:0;padding:0;background:#fff;color:#000;}
    body{font-family:monospace;font-size:${fontSizeCss};width:100%;max-width:${pageWidthCss};margin:0 auto;padding:${settings.paperSize === 'A4' ? '12mm' : '3mm'};}
    .c{text-align:center;} .sep{border-top:1px dashed #000;margin:8px 0;}
    .letter-box{display:inline-block;border:2px solid #000;font-size:22px;font-weight:900;padding:2px 10px;margin-bottom:4px;}
    table{width:100%;border-collapse:collapse;}
    .tot{font-size:15px;font-weight:bold;}
    @media print{
      @page{margin:${settings.paperSize === 'A4' ? '10mm' : '0'};size:${pageSizeCss};}
      body{width:100%;max-width:100%;margin:0;padding:${settings.paperSize === 'A4' ? '0' : '2mm'};}
    }
  </style></head><body>
    <div class="c">
      <div class="letter-box">${esc(meta.letter)}</div>
      <div style="font-size:10px;font-weight:bold;">${esc(meta.code)} · ${esc(meta.title)}</div>
      <div style="font-weight:bold;margin-top:2px;">Nro: ${esc(inv.docNumber)}</div>
      ${inv.pendingArca ? '<div style="font-size:10px;font-weight:bold;border:1px solid #000;padding:3px 4px;margin-top:4px;">PENDIENTE DE FACTURAR EN ARCA<br/>COMPROBANTE PROVISORIO (SIN CAE)</div>' : inv.simulated ? '<div style="font-size:10px;border:1px solid #000;padding:2px;margin-top:4px;">COMPROBANTE DE PRUEBA</div>' : ''}
    </div>
    <div class="sep"></div>
    <div style="font-weight:bold;text-align:center;">${esc(inv.storeName)}</div>
    ${inv.emitterCuit ? `<div class="c">CUIT: ${esc(inv.emitterCuit)}</div>` : ''}
    ${inv.storeAddress ? `<div class="c">${esc(inv.storeAddress)}</div>` : ''}
    <div class="sep"></div>
    <div>Fecha: ${esc(inv.dateLabel)}</div>
    <div>Cliente: ${esc(inv.recipientName?.trim() || 'Consumidor Final')}</div>
    ${inv.recipientDoc?.trim() ? `<div>Doc/CUIT: ${esc(inv.recipientDoc.trim())}</div>` : ''}
    <div class="sep"></div>
    <table>${rowsHtml}</table>
    <div class="sep"></div>
    ${inv.netAmount != null && inv.ivaAmount != null && inv.ivaAmount > 0 ? `<table><tr><td>Neto</td><td style="text-align:right;">${esc(fmtARS(inv.netAmount))}</td></tr><tr><td>IVA</td><td style="text-align:right;">${esc(fmtARS(inv.ivaAmount))}</td></tr></table>` : ''}
    <table><tr class="tot"><td>TOTAL</td><td style="text-align:right;">${esc(fmtARS(inv.total))}</td></tr></table>
    <div style="margin-top:4px;">Pago: ${esc(inv.paymentMethodLabel)}</div>
    <div class="sep"></div>
    ${inv.pendingArca ? '<div class="c" style="font-size:10px;font-weight:bold;border:1px dashed #000;padding:4px;margin-top:4px;">PENDIENTE DE FACTURAR EN ARCA<br/>Se enviará automáticamente al recuperar conexión</div>' : `${inv.cae ? `<div><strong>CAE:</strong> ${esc(inv.cae)}</div>` : ''}${inv.caeExpiry ? `<div><strong>Vto. CAE:</strong> ${esc(inv.caeExpiry)}</div>` : ''}${qrImgHtml}<div class="c" style="font-size:10px;font-weight:bold;">Comprobante Autorizado ARCA / AFIP</div>`}
    <script>window.onload=function(){window.print();setTimeout(function(){window.close();},450);};</script>
  </body></html>`);
  win.document.close();
  return true;
}

/**
 * Envía el pulso ESC/POS estándar (ESC p 0 25 250 = 0x1B 0x70 0x00 0x19 0xFA)
 * a la impresora térmica WebUSB autorizada para abrir el cajón de dinero conectado por RJ11.
 */
export async function openCashDrawerWebUsb(): Promise<{ ok: boolean; message: string }> {
  if (!isWebUsbSupported()) {
    return { ok: false, message: 'Tu navegador no soporta WebUSB (usá Chrome o Edge en escritorio).' };
  }
  try {
    const usb = (navigator as any).usb;
    let devices: any[] = await usb.getDevices();
    if (!devices || devices.length === 0) {
      return { ok: false, message: 'No hay impresora térmica USB vinculada. Conectala en Configuración → Hardware.' };
    }
    const device = devices[0];
    if (!device.opened) await device.open();
    if (device.configuration === null) await device.selectConfiguration(1);
    const iface = device.configuration?.interfaces?.[0];
    if (!iface) return { ok: false, message: 'No se encontró interfaz USB en la impresora.' };
    await device.claimInterface(iface.interfaceNumber);
    const alt = iface.alternates?.[0];
    const outEp = alt?.endpoints?.find((ep: any) => ep.direction === 'out');
    if (!outEp) return { ok: false, message: 'La impresora no expone un endpoint de salida USB.' };
    const kickCommand = new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]);
    await device.transferOut(outEp.endpointNumber, kickCommand);
    try { await device.releaseInterface(iface.interfaceNumber); } catch {}
    return { ok: true, message: 'Pulso de apertura enviado al cajón de dinero.' };
  } catch (err: any) {
    return { ok: false, message: err?.message || 'No se pudo enviar el pulso al cajón de dinero.' };
  }
}

function toAsciiEscPos(str: string): string {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e\n]/g, ' ');
}

function padTwoCol(left: string, right: string, cols: number): string {
  const l = toAsciiEscPos(left);
  const r = toAsciiEscPos(right);
  const maxLeft = Math.max(4, cols - r.length - 1);
  const trimmedLeft = l.length > maxLeft ? l.slice(0, maxLeft) : l;
  const spaces = Math.max(1, cols - trimmedLeft.length - r.length);
  return `${trimmedLeft}${' '.repeat(spaces)}${r}`;
}

function buildEscPosTicketBytes(ticket: PrintableTicketData, settings: TicketPrintSettings): Uint8Array {
  const cols = settings.paperSize === '58mm' ? 32 : 42;
  const sep = '-'.repeat(cols);
  const copyLabels = settings.copies === 2 && !ticket.isCancelled
    ? ['ORIGINAL - CLIENTE', 'DUPLICADO - COMERCIO']
    : [null];

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const pushBytes = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const pushLine = (text = '') => chunks.push(enc.encode(`${toAsciiEscPos(text)}\n`));

  for (const copyLabel of copyLabels) {
    pushBytes(0x1b, 0x40); // ESC @ init
    pushBytes(0x1b, 0x61, 0x01); // center
    if (ticket.isCancelled) {
      pushBytes(0x1b, 0x45, 0x01);
      pushLine('*** CANCELADO ***');
      pushBytes(0x1b, 0x45, 0x00);
    } else if (ticket.isReprint) {
      pushLine('*** COPIA / REIMPRESION ***');
    }
    if (copyLabel) {
      pushBytes(0x1b, 0x45, 0x01);
      pushLine(copyLabel);
      pushBytes(0x1b, 0x45, 0x00);
    }
    pushBytes(0x1b, 0x45, 0x01);
    pushLine(ticket.storeName);
    pushBytes(0x1b, 0x45, 0x00);
    if (ticket.storeAddress) pushLine(ticket.storeAddress);
    if (ticket.storePhone) pushLine(`Tel: ${ticket.storePhone}`);

    pushBytes(0x1b, 0x61, 0x00); // left
    pushLine(sep);
    pushLine(`Ticket: #${ticket.ticketNumber}`);
    pushLine(`Fecha: ${ticket.dateLabel}`);
    if (settings.stationName.trim()) pushLine(`Puesto: ${settings.stationName.trim()}`);
    if (ticket.orderNumber != null) {
      pushBytes(0x1b, 0x45, 0x01);
      pushLine(`Pedido: #${String(ticket.orderNumber).padStart(3, '0')}`);
      pushBytes(0x1b, 0x45, 0x00);
    }
    if (ticket.customerName?.trim()) pushLine(`Cliente: ${ticket.customerName.trim()}`);
    if (ticket.isCancelled) {
      pushLine(sep);
      if (ticket.cancelledByName) pushLine(`Cancelado por: ${ticket.cancelledByName}`);
      if (ticket.cancelledAtLabel) pushLine(`Hora: ${ticket.cancelledAtLabel}`);
      if (ticket.cancelReason) pushLine(`Motivo: ${ticket.cancelReason}`);
    }

    pushLine(sep);
    for (const it of ticket.items) {
      pushLine(padTwoCol(`${it.qty}x ${it.name}`, fmtARS(it.subtotal), cols));
    }
    pushLine(sep);
    pushBytes(0x1b, 0x45, 0x01);
    pushLine(padTwoCol(ticket.isCancelled ? 'TOTAL ANULADO' : 'TOTAL', fmtARS(ticket.total), cols));
    pushBytes(0x1b, 0x45, 0x00);
    pushLine(`Pago: ${ticket.paymentMethodLabel}`);
    pushLine(sep);

    pushBytes(0x1b, 0x61, 0x01); // center
    if (ticket.isCancelled) {
      pushLine('COMPROBANTE DE ANULACION');
    } else {
      pushLine('DOCUMENTO NO VALIDO COMO FACTURA');
      pushLine(settings.footerText || 'Gracias por tu compra!');
    }
    pushLine('');
    pushLine('');
    pushLine('');
    pushBytes(0x1d, 0x56, 0x42, 0x00); // GS V 66 0 partial cut
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Envía el ticket directamente por WebUSB (ESC/POS) a la impresora térmica vinculada.
 * Respeta el tamaño (58mm/80mm), copias (1 o 2) y pie de ticket.
 */
export async function printTicketWebUsb(
  ticket: PrintableTicketData,
  settings = getTicketSettings(),
): Promise<{ ok: boolean; error?: string }> {
  if (!isWebUsbSupported() || settings.paperSize === 'A4') {
    return { ok: false, error: 'WebUSB no aplica' };
  }
  try {
    const usb = (navigator as any).usb;
    const devices: any[] = await usb.getDevices();
    if (!devices || devices.length === 0) return { ok: false, error: 'Sin impresora USB vinculada' };
    const device = devices[0];
    if (!device.opened) await device.open();
    if (device.configuration === null) await device.selectConfiguration(1);
    const iface = device.configuration?.interfaces?.[0];
    if (!iface) return { ok: false, error: 'Sin interfaz USB' };
    await device.claimInterface(iface.interfaceNumber);
    const alt = iface.alternates?.[0];
    const outEp = alt?.endpoints?.find((ep: any) => ep.direction === 'out');
    if (!outEp) return { ok: false, error: 'Sin endpoint de salida USB' };
    const bytes = buildEscPosTicketBytes(ticket, settings);
    await device.transferOut(outEp.endpointNumber, bytes);
    try { await device.releaseInterface(iface.interfaceNumber); } catch {}
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error WebUSB' };
  }
}

/**
 * Imprime respetando configuración: intenta térmica WebUSB directa para 58mm/80mm si hay
 * impresora vinculada, y si no (o en A4) abre automáticamente la impresión de Chrome.
 */
export async function printTicketSmart(
  ticket: PrintableTicketData,
  settings = getTicketSettings(),
): Promise<{ ok: boolean; mode: 'thermal' | 'browser' }> {
  if (settings.paperSize !== 'A4') {
    const usbRes = await printTicketWebUsb(ticket, settings);
    if (usbRes.ok) return { ok: true, mode: 'thermal' };
  }
  const ok = openBrowserPrintTicket(ticket, settings);
  return { ok, mode: 'browser' };
}
