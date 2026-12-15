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

export async function sendWhatsAppMessage(
  tenantId: string,
  to: string,
  message: string,
): Promise<{ success: boolean; error?: string }> {
  const session = getSession(tenantId);

  if (!session.sock || session.status !== 'connected') {
    const result = await getOrCreateConnection(tenantId);
    if (result.status !== 'connected') {
      return { success: false, error: 'WhatsApp no está conectado. Escaneá el QR primero.' };
    }
  }

  try {
    const jid = `${to.replace(/\D/g, '')}@s.whatsapp.net`;
    await session.sock!.sendMessage(jid, { text: message });
    return { success: true };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Error al enviar mensaje';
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
  const session = getSession(tenantId);

  if (!session.sock || session.status !== 'connected') {
    const result = await getOrCreateConnection(tenantId);
    if (result.status !== 'connected') {
      return { success: false, error: 'WhatsApp no está conectado. Escaneá el QR primero.' };
    }
  }

  try {
    const jid = `${to.replace(/\D/g, '')}@s.whatsapp.net`;
    await session.sock!.sendMessage(jid, {
      document: pdfBuffer,
      fileName: filename,
      mimetype: 'application/pdf',
      caption: caption || filename,
    });
    return { success: true };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Error al enviar documento';
    return { success: false, error: errorMsg };
  }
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
