import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  WASocket,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import { join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import pino from 'pino';
import { prisma } from '../lib/prisma';

const SESSIONS_DIR = join(__dirname, '..', '..', 'whatsapp_sessions');
const logger = pino({ level: 'silent' });

interface TenantSession {
  sock: WASocket | null;
  status: 'disconnected' | 'connecting' | 'connected' | 'qr_pending';
  qr: string | null;
  qrGeneratedAt: Date | null;
  phoneNumber: string | null;
  reconnectAttempts: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  lastError: string | null;
}

const sessions = new Map<string, TenantSession>();

function clearAuthDir(authDir: string) {
  try {
    const fs = require('fs');
    if (!existsSync(authDir)) return;
    for (const file of fs.readdirSync(authDir)) {
      try { fs.unlinkSync(join(authDir, file)); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

function ensureSessionDir(tenantId: string): string {
  const dir = join(SESSIONS_DIR, tenantId);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getSession(tenantId: string): TenantSession {
  let session = sessions.get(tenantId);
  if (!session) {
    const dir = ensureSessionDir(tenantId);
    session = {
      sock: null,
      status: 'disconnected',
      qr: null,
      qrGeneratedAt: null,
      phoneNumber: existsSync(join(dir, 'phone.txt'))
        ? require('fs').readFileSync(join(dir, 'phone.txt'), 'utf-8').trim() || null
        : null,
      reconnectAttempts: 0,
      reconnectTimer: null,
      lastError: null,
    };
    sessions.set(tenantId, session);
  }
  return session;
}

async function waitForQrOrReady(session: TenantSession, timeoutMs = 15000): Promise<{ qr: string | null; status: string; error?: string }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (session.status === 'connected') {
      return { qr: null, status: 'connected' };
    }
    if (session.status === 'qr_pending' && session.qr) {
      return { qr: session.qr, status: 'qr_pending' };
    }
    if (session.status === 'disconnected') {
      return { qr: null, status: 'disconnected', error: session.lastError || undefined };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return { qr: session.qr, status: session.status, error: session.lastError || undefined };
}

async function connectTenant(tenantId: string): Promise<{ qr: string | null; status: string; error?: string }> {
  const session = getSession(tenantId);
  if (session.status === 'connected') {
    return { qr: null, status: 'connected' };
  }
  if (session.status === 'qr_pending' && session.qr) {
    return { qr: session.qr, status: 'qr_pending' };
  }
  if (session.status === 'connecting') {
    return waitForQrOrReady(session, 12000);
  }

  const authDir = ensureSessionDir(tenantId);
  const { state, saveCreds } = await useMultiFileAuthState(authDir);

  session.status = 'connecting';
  session.lastError = null;

  try {
    let version: [number, number, number] | undefined;
    try {
      const fetched = await fetchLatestBaileysVersion();
      version = fetched.version;
    } catch (vErr) {
      console.warn('[WhatsApp] fetchLatestBaileysVersion falló, usando versión por defecto:', vErr);
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
      printQRInTerminal: false,
      browser: ['Sistema Modular', 'Chrome', '120.0.0'],
      connectTimeoutMs: 20000,
    });

    session.sock = sock;

    sock.ev.on('connection.update', (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        session.qr = qr;
        session.qrGeneratedAt = new Date();
        session.status = 'qr_pending';
        session.lastError = null;
      }

      if (connection === 'open') {
        session.status = 'connected';
        session.qr = null;
        session.reconnectAttempts = 0;
        session.lastError = null;
        // Desbloqueo permanente de Tienda Online (una sola vez, sobrevive a desconexiones futuras)
        prisma.tenant
          .update({ where: { id: tenantId }, data: { whatsappEverConnected: true } })
          .catch(() => {});
        const phoneFile = join(authDir, 'phone.txt');
        try {
          const phone = sock.user?.id?.split(':')[0] || null;
          if (phone) {
            require('fs').writeFileSync(phoneFile, phone, 'utf-8');
            session.phoneNumber = phone;
          }
        } catch { /* ignore */ }
      }

      if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;
        console.warn(`[WhatsApp][${tenantId}] connection closed (code=${statusCode})`);

        if (isLoggedOut) {
          clearAuthDir(authDir);
          session.status = 'disconnected';
          session.qr = null;
          session.qrGeneratedAt = null;
          session.phoneNumber = null;
          session.sock = null;
          session.lastError = 'Sesión cerrada en WhatsApp. Generá un nuevo QR.';
          return;
        }

        if (session.reconnectAttempts < 10) {
          session.status = 'connecting';
          const delay = Math.min(1500 * Math.pow(2, session.reconnectAttempts), 30000);
          session.reconnectAttempts++;
          if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
          session.reconnectTimer = setTimeout(() => {
            session.status = 'disconnected';
            connectTenant(tenantId).catch(() => {});
          }, delay);
        } else {
          session.status = 'disconnected';
          session.qr = null;
          session.qrGeneratedAt = null;
          session.sock = null;
          session.lastError = 'No se pudo conectar con WhatsApp. Reintentá.';
        }
      }
    });

    sock.ev.on('creds.update', saveCreds);

    // Esperar a que Baileys emita el QR o se conecte (hasta 15s) antes de responder al cliente
    return await waitForQrOrReady(session, 15000);
  } catch (err) {
    console.error(`[WhatsApp][${tenantId}] connectTenant error:`, err);
    session.status = 'disconnected';
    session.lastError = err instanceof Error ? err.message : 'Error al conectar con WhatsApp';
    return { qr: null, status: 'disconnected', error: session.lastError };
  }
}

export async function getOrCreateConnection(tenantId: string): Promise<{
  qr: string | null;
  status: string;
  phoneNumber: string | null;
  error?: string;
}> {
  const session = getSession(tenantId);

  if (session.status === 'connected') {
    return { qr: null, status: 'connected', phoneNumber: session.phoneNumber };
  }

  if (session.status === 'qr_pending' && session.qr) {
    return { qr: session.qr, status: 'qr_pending', phoneNumber: null };
  }

  const result = await connectTenant(tenantId);
  return { ...result, phoneNumber: session.phoneNumber };
}

/**
 * Normaliza un número de teléfono (con soporte completo para celulares de Argentina,
 * incluso cuando el formulario antepone +54 / 549 y el cliente escribió 0 o 15:
 * 1155551234, 011 15 5555-1234, 540111555551234, 5490341156123456, +54 9 11 5555-1234, etc.)
 * y resuelve el JID real en WhatsApp mediante `sock.onWhatsApp`.
 */
async function resolveWhatsAppJid(sock: WASocket, rawPhone: string): Promise<string> {
  let digits = rawPhone.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);

  // Detectar si viene con prefijo argentino 54 / 549 y limpiar 0 y 15 internos
  const stripArLocal = (local: string): string => {
    let s = local;
    if (s.startsWith('0') && s.length >= 10) s = s.slice(1);
    if (s.length === 12) {
      if (s.startsWith('1115')) s = '11' + s.slice(4);
      else if (s.slice(3, 5) === '15') s = s.slice(0, 3) + s.slice(5);
      else if (s.slice(4, 6) === '15') s = s.slice(0, 4) + s.slice(6);
    }
    return s;
  };

  let isArgentina = false;
  if (digits.startsWith('549') && digits.length >= 12) {
    digits = stripArLocal(digits.slice(3));
    isArgentina = true;
  } else if (digits.startsWith('54') && digits.length >= 11) {
    digits = stripArLocal(digits.slice(2));
    isArgentina = true;
  } else if (digits.length >= 10 && digits.length <= 13) {
    const cleaned = stripArLocal(digits);
    if (cleaned.length === 10) {
      digits = cleaned;
      isArgentina = true;
    }
  }

  const candidates: string[] = [];
  if (isArgentina && digits.length === 10) {
    candidates.push(`549${digits}`, `54${digits}`);
  } else if (digits.startsWith('549') && digits.length === 13) {
    candidates.push(digits, `54${digits.slice(3)}`);
  } else if (digits.startsWith('54') && !digits.startsWith('549') && digits.length === 12) {
    candidates.push(`549${digits.slice(2)}`, digits);
  } else {
    candidates.push(digits);
  }

  try {
    const results = await sock.onWhatsApp(...candidates);
    const match = results?.find((r) => r?.exists && r?.jid);
    if (match?.jid) return match.jid;
  } catch {
    // Si onWhatsApp falla, usar el candidato principal normalizado
  }

  return `${candidates[0]}@s.whatsapp.net`;
}

async function waitForConnectedSession(session: TenantSession, maxWaitMs = 5000): Promise<boolean> {
  if (session.sock && session.status === 'connected') return true;
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 300));
    if (session.sock && session.status === 'connected') return true;
    if (session.status === 'disconnected' || session.status === 'qr_pending') return false;
  }
  return Boolean(session.sock && session.status === 'connected');
}

export async function sendWhatsAppMessage(
  tenantId: string,
  to: string,
  message: string,
): Promise<{ success: boolean; error?: string }> {
  const session = getSession(tenantId);

  if (!session.sock || session.status !== 'connected') {
    if (session.status === 'connecting') {
      await waitForConnectedSession(session, 5000);
    } else if (hasSavedWhatsAppCredentials(tenantId)) {
      await getOrCreateConnection(tenantId);
      await waitForConnectedSession(session, 5000);
    }
    if (!session.sock || session.status !== 'connected') {
      return { success: false, error: 'WhatsApp no está conectado. Escaneá el QR primero.' };
    }
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const jid = await resolveWhatsAppJid(session.sock!, to);
      await session.sock!.sendMessage(jid, { text: message });
      return { success: true };
    } catch (err: unknown) {
      if (attempt === 1) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      const errorMsg = err instanceof Error ? err.message : 'Error al enviar mensaje';
      return { success: false, error: errorMsg };
    }
  }
  return { success: false, error: 'No se pudo enviar el mensaje' };
}

export async function sendWhatsAppDocument(
  tenantId: string,
  to: string,
  buffer: Buffer,
  filename: string,
  caption?: string,
  mimetype = 'application/octet-stream',
): Promise<{ success: boolean; error?: string }> {
  const session = getSession(tenantId);

  if (!session.sock || session.status !== 'connected') {
    const result = await getOrCreateConnection(tenantId);
    if (result.status !== 'connected') {
      return { success: false, error: 'WhatsApp no está conectado. Escaneá el QR primero.' };
    }
  }

  try {
    const jid = await resolveWhatsAppJid(session.sock!, to);
    await session.sock!.sendMessage(jid, {
      document: buffer,
      fileName: filename,
      mimetype,
      caption: caption || filename,
    });
    return { success: true };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Error al enviar documento';
    return { success: false, error: errorMsg };
  }
}

export async function sendWhatsAppPdf(
  tenantId: string,
  to: string,
  pdfBuffer: Buffer,
  filename: string,
  caption?: string,
): Promise<{ success: boolean; error?: string }> {
  return sendWhatsAppDocument(tenantId, to, pdfBuffer, filename, caption, 'application/pdf');
}

export function hasSavedWhatsAppCredentials(tenantId: string): boolean {
  const credsPath = join(SESSIONS_DIR, tenantId, 'creds.json');
  return existsSync(credsPath);
}

export function ensureReconnectedIfSaved(tenantId: string): void {
  if (!hasSavedWhatsAppCredentials(tenantId)) return;
  const session = getSession(tenantId);
  if (session.status === 'disconnected') {
    connectTenant(tenantId).catch((err) => {
      console.error(`[WhatsApp] Auto-reconexión falló para ${tenantId}:`, err);
    });
  }
}

export async function restoreSavedWhatsAppSessions(): Promise<number> {
  if (!existsSync(SESSIONS_DIR)) return 0;
  let restored = 0;
  try {
    const fs = require('fs');
    const entries = fs.readdirSync(SESSIONS_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const tenantId = entry.name;
      if (hasSavedWhatsAppCredentials(tenantId)) {
        restored += 1;
        connectTenant(tenantId).catch((err) => {
          console.error(`[WhatsApp] Error restaurando sesión ${tenantId}:`, err);
        });
      }
    }
  } catch (err) {
    console.error('[WhatsApp] Error escaneando sesiones guardadas:', err);
  }
  return restored;
}

export function getWhatsAppStatus(tenantId: string): {
  status: string;
  qr: string | null;
  phoneNumber: string | null;
  qrGeneratedAt: Date | null;
  lastError: string | null;
} {
  const session = sessions.get(tenantId);
  if (!session) {
    if (hasSavedWhatsAppCredentials(tenantId)) {
      const s = getSession(tenantId);
      return {
        status: s.status,
        qr: null,
        phoneNumber: s.phoneNumber,
        qrGeneratedAt: s.qrGeneratedAt,
        lastError: s.lastError,
      };
    }
    return { status: 'disconnected', qr: null, phoneNumber: null, qrGeneratedAt: null, lastError: null };
  }
  return {
    status: session.status,
    qr: session.status === 'qr_pending' ? session.qr : null,
    phoneNumber: session.phoneNumber,
    qrGeneratedAt: session.qrGeneratedAt,
    lastError: session.lastError,
  };
}

/**
 * Devuelve true si el comercio ya cumplió al menos una vez con la vinculación de WhatsApp
 * (bot conectado actualmente, sesión guardada en disco, conectado alguna vez en el pasado, o avisos de pedidos configurados).
 * Así una desconexión temporal de WhatsApp nunca vuelve a bloquear la Tienda Online.
 */
export function isStoreWhatsappUnlocked(
  tenantId: string,
  tenant: {
    whatsappEverConnected?: boolean | null;
    orderNotifyWhatsappEnabled?: boolean | null;
    orderNotifyWhatsappPhones?: string[] | null;
  } | null | undefined,
): boolean {
  if (!tenant) return false;
  if (tenant.whatsappEverConnected) return true;
  if (getWhatsAppStatus(tenantId).status === 'connected') return true;
  if (hasSavedWhatsAppCredentials(tenantId)) return true;
  if (tenant.orderNotifyWhatsappEnabled && (tenant.orderNotifyWhatsappPhones?.length ?? 0) > 0) return true;
  return false;
}

export async function disconnectWhatsApp(tenantId: string): Promise<void> {
  const session = sessions.get(tenantId);
  if (session) {
    if (session.sock) {
      try {
        session.sock.end(undefined);
        session.sock = null;
      } catch { /* ignore */ }
    }
    if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
    session.status = 'disconnected';
    session.qr = null;
    session.qrGeneratedAt = null;
    session.phoneNumber = null;
    sessions.delete(tenantId);
  }

  const authDir = ensureSessionDir(tenantId);
  try {
    const files = require('fs').readdirSync(authDir);
    for (const file of files) {
      require('fs').unlinkSync(join(authDir, file));
    }
  } catch { /* ignore */ }
}
