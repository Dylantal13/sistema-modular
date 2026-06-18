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
}

const sessions = new Map<string, TenantSession>();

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
    };
    sessions.set(tenantId, session);
  }
  return session;
}

async function connectTenant(tenantId: string): Promise<{ qr: string | null; status: string }> {
  const session = getSession(tenantId);
  if (session.status === 'connected' || session.status === 'connecting') {
    return { qr: session.qr, status: session.status };
  }

  const authDir = ensureSessionDir(tenantId);
  const { state, saveCreds } = await useMultiFileAuthState(authDir);

  session.status = 'connecting';

  try {
    const { version } = await fetchLatestBaileysVersion();
    const sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
      printQRInTerminal: false,
      browser: ['Sistema Modular', 'Chrome', '1.0.0'],
    });

    session.sock = sock;

    sock.ev.on('connection.update', (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        session.qr = qr;
        session.qrGeneratedAt = new Date();
        session.status = 'qr_pending';
      }

      if (connection === 'open') {
        session.status = 'connected';
        session.reconnectAttempts = 0;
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
        const shouldReconnect =
          (lastDisconnect?.error as Boom)?.output?.statusCode !== DisconnectReason.loggedOut;

        if (shouldReconnect && session.reconnectAttempts < 20) {
          session.status = 'connecting';
          const delay = Math.min(1000 * Math.pow(2, session.reconnectAttempts), 60000);
          session.reconnectAttempts++;
          if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
          session.reconnectTimer = setTimeout(() => connectTenant(tenantId), delay);
        } else {
          session.status = 'disconnected';
          session.qr = null;
          session.qrGeneratedAt = null;
          session.sock = null;
        }
      }
    });

    sock.ev.on('creds.update', saveCreds);

    return { qr: session.qr, status: session.status };
  } catch {
    session.status = 'disconnected';
    return { qr: null, status: 'disconnected' };
  }
}

export async function getOrCreateConnection(tenantId: string): Promise<{
  qr: string | null;
  status: string;
  phoneNumber: string | null;
}> {
  const session = getSession(tenantId);

  if (session.status === 'connected') {
    return { qr: null, status: 'connected', phoneNumber: session.phoneNumber };
  }

  if (session.status === 'qr_pending' && session.qr) {
    return { qr: session.qr, status: 'qr_pending', phoneNumber: null };
  }

  if (session.status === 'connecting') {
    return { qr: null, status: 'connecting', phoneNumber: null };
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

export function getWhatsAppStatus(tenantId: string): {
  status: string;
  phoneNumber: string | null;
  qrGeneratedAt: Date | null;
} {
  const session = sessions.get(tenantId);
  if (!session) {
    return { status: 'disconnected', phoneNumber: null, qrGeneratedAt: null };
  }
  return {
    status: session.status,
    phoneNumber: session.phoneNumber,
    qrGeneratedAt: session.qrGeneratedAt,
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
