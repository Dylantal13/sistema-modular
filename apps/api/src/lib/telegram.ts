/**
 * Notificaciones en tiempo real por Telegram (sin librerías externas — fetch + FormData nativo).
 * Las credenciales se leen exclusivamente de variables de entorno:
 *   - TELEGRAM_BOT_TOKEN
 *   - TELEGRAM_CHAT_IDS (uno o varios IDs separados por coma)
 */

const TELEGRAM_TIMEOUT_MS = 12_000;

export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getBotToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
}

function getChatIds(): string[] {
  return (process.env.TELEGRAM_CHAT_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getTelegramConfigStatus(): { configured: boolean; chatsCount: number } {
  const token = getBotToken();
  const chatIds = getChatIds();
  return {
    configured: Boolean(token && chatIds.length > 0),
    chatsCount: chatIds.length,
  };
}

export function formatArgentinaDateTime(date = new Date()): string {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

interface ParsedAttachment {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  isImage: boolean;
}

function parseDataUrlOrBuffer(
  attachment?: string | Buffer | null,
  fileName?: string | null,
): ParsedAttachment | null {
  if (!attachment) return null;
  if (Buffer.isBuffer(attachment)) {
    const fn = fileName || 'comprobante.bin';
    const isPdf = fn.toLowerCase().endsWith('.pdf');
    return {
      buffer: attachment,
      mimeType: isPdf ? 'application/pdf' : 'image/jpeg',
      fileName: fn,
      isImage: !isPdf,
    };
  }
  const match = attachment.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  const isImage = mimeType.startsWith('image/');
  const ext = isImage ? (mimeType.split('/')[1] || 'jpg') : 'pdf';
  return {
    buffer,
    mimeType,
    fileName: fileName || `comprobante.${ext}`,
    isImage,
  };
}

async function telegramPostJson(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.description || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'Error de red hacia Telegram' };
  }
}

async function telegramSendMedia(
  token: string,
  chatId: string,
  captionHtml: string,
  att: ParsedAttachment,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const method = att.isImage ? 'sendPhoto' : 'sendDocument';
    const fieldName = att.isImage ? 'photo' : 'document';
    const form = new FormData();
    form.append('chat_id', chatId);
    // Telegram caption tiene límite de 1024 caracteres
    form.append('caption', captionHtml.slice(0, 1020));
    form.append('parse_mode', 'HTML');
    form.append(fieldName, new Blob([att.buffer], { type: att.mimeType }), att.fileName);

    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.description || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'Error enviando adjunto a Telegram' };
  }
}

export interface TelegramEventInput {
  title: string;
  lines: Array<{ label: string; value: string }>;
  adminPath?: string;
  attachmentDataUrl?: string | Buffer | null;
  attachmentFileName?: string | null;
}

/**
 * Envía una notificación en segundo plano a todos los Chat IDs configurados
 * sin bloquear la respuesta HTTP al cliente.
 */
export function notifyTelegramEvent(event: TelegramEventInput): void {
  const token = getBotToken();
  const chatIds = getChatIds();
  if (!token || chatIds.length === 0) return;

  const baseWeb = (process.env.WEB_URL ?? 'https://pos.crmprisma.com.ar').replace(/\/$/, '');
  const adminUrl = `${baseWeb}${event.adminPath || '/platform/billing'}`;
  const when = formatArgentinaDateTime();

  const bodyLines = event.lines.map(
    (l) => `• <b>${escapeHtml(l.label)}:</b> ${escapeHtml(l.value)}`,
  );
  const messageHtml = [
    `<b>${escapeHtml(event.title)}</b>`,
    '',
    ...bodyLines,
    `• <b>Fecha (AR):</b> ${escapeHtml(when)}`,
    '',
    `🔗 <a href="${escapeHtml(adminUrl)}">Abrir Panel de Administración</a>`,
  ].join('\n');

  const attachment = parseDataUrlOrBuffer(event.attachmentDataUrl, event.attachmentFileName);

  // Ejecución asíncrona en segundo plano (fire-and-forget seguro)
  void Promise.all(
    chatIds.map(async (chatId) => {
      if (attachment) {
        const mediaRes = await telegramSendMedia(token, chatId, messageHtml, attachment);
        if (mediaRes.ok) return;
        console.warn(`[Telegram] Fallback a sendMessage para chat ${chatId}: ${mediaRes.error}`);
      }
      const msgRes = await telegramPostJson(token, 'sendMessage', {
        chat_id: chatId,
        text: messageHtml,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });
      if (!msgRes.ok) {
        console.error(`[Telegram] Error enviando a chat ${chatId}: ${msgRes.error}`);
      }
    }),
  ).catch((err) => {
    console.error('[Telegram] Error inesperado:', err);
  });
}

/**
 * Envía un mensaje de prueba sincrónico y devuelve detalle exacto de resultados/errores.
 */
export async function sendTelegramTestMessage(
  adminEmail: string,
): Promise<{ ok: boolean; sent: number; total: number; errors: string[] }> {
  const token = getBotToken();
  const chatIds = getChatIds();
  if (!token || chatIds.length === 0) {
    return {
      ok: false,
      sent: 0,
      total: chatIds.length,
      errors: [
        !token
          ? 'TELEGRAM_BOT_TOKEN no está configurado en el servidor.'
          : 'TELEGRAM_CHAT_IDS no tiene ningún Chat ID configurado.',
      ],
    };
  }

  const baseWeb = (process.env.WEB_URL ?? 'https://pos.crmprisma.com.ar').replace(/\/$/, '');
  const adminUrl = `${baseWeb}/platform/billing`;
  const when = formatArgentinaDateTime();

  const text = [
    '✅ <b>Prueba de Notificaciones — Sistema Modular</b>',
    '',
    `• <b>Disparado por:</b> ${escapeHtml(adminEmail)}`,
    `• <b>Fecha (AR):</b> ${escapeHtml(when)}`,
    '• <b>Estado:</b> Integración con Telegram operativa.',
    '',
    `🔗 <a href="${escapeHtml(adminUrl)}">Ir al Panel de Administración</a>`,
  ].join('\n');

  let sent = 0;
  const errors: string[] = [];

  for (const chatId of chatIds) {
    const res = await telegramPostJson(token, 'sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
    if (res.ok) {
      sent++;
    } else {
      errors.push(`Chat ${chatId}: ${res.error ?? 'Error desconocido'}`);
    }
  }

  return {
    ok: sent > 0 && errors.length === 0,
    sent,
    total: chatIds.length,
    errors,
  };
}
