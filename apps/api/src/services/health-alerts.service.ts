import { prisma } from '../lib/prisma';

export interface OperationalAlert {
  id: string;
  severity: 'warning' | 'error';
  code: 'WHATSAPP_DISCONNECTED' | 'ARCA_QUEUE_FAILED' | 'SUPPLIER_OVERDUE';
  title: string;
  message: string;
  href: string;
}

const lastWebhookSent = new Map<string, number>();
const WEBHOOK_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * Envía alerta silenciosa a ALERT_WEBHOOK_URL (Discord / Slack / webhook propio)
 * con rate-limit de 5 minutos por clave para evitar spam en producción.
 */
export async function notifyCriticalError(key: string, summary: string, details?: string): Promise<void> {
  const url = process.env.ALERT_WEBHOOK_URL?.trim();
  if (!url) return;

  const now = Date.now();
  const prev = lastWebhookSent.get(key) ?? 0;
  if (now - prev < WEBHOOK_COOLDOWN_MS) return;
  lastWebhookSent.set(key, now);

  try {
    const content = `🚨 **[Prisma POS · Producción]** ${summary}${details ? `\n\`\`\`\n${details.slice(0, 600)}\n\`\`\`` : ''}`;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, text: content }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Nunca romper el flujo principal por un webhook caído
  }
}

/**
 * Evalúa alertas operativas accionables para un comercio:
 * - Sesión de WhatsApp desconectada (si el comercio la usa)
 * - Comprobantes ARCA/AFIP con error en cola
 * - Facturas de proveedores vencidas impagas
 */
export async function getTenantOperationalAlerts(tenantId: string): Promise<OperationalAlert[]> {
  const alerts: OperationalAlert[] = [];

  const [tenant, waSession, failedArcaCount, overduePurchasesCount] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { whatsappEverConnected: true, orderNotifyWhatsappEnabled: true },
    }),
    prisma.whatsappSession.findUnique({
      where: { tenantId },
      select: { status: true },
    }),
    prisma.billingQueueItem.count({
      where: { tenantId, status: 'failed' },
    }),
    prisma.purchase.count({
      where: {
        tenantId,
        deletedAt: null,
        paymentStatus: { in: ['UNPAID', 'PARTIAL'] },
        dueDate: { lt: new Date() },
      },
    }),
  ]);

  if (
    (tenant?.whatsappEverConnected || tenant?.orderNotifyWhatsappEnabled) &&
    waSession &&
    waSession.status !== 'CONNECTED'
  ) {
    alerts.push({
      id: 'wa-disconnected',
      severity: 'warning',
      code: 'WHATSAPP_DISCONNECTED',
      title: 'WhatsApp desconectado',
      message: 'Tu sesión de WhatsApp se desconectó. Reconectala con el QR en 10 segundos para retomar los avisos.',
      href: '/settings',
    });
  }

  if (failedArcaCount > 0) {
    alerts.push({
      id: 'arca-failed',
      severity: 'error',
      code: 'ARCA_QUEUE_FAILED',
      title: `${failedArcaCount} comprobante${failedArcaCount === 1 ? '' : 's'} ARCA con error`,
      message: 'Hay facturas pendientes que no pudieron obtener CAE. Revisá la cola de facturación.',
      href: '/billing',
    });
  }

  if (overduePurchasesCount > 0) {
    alerts.push({
      id: 'supplier-overdue',
      severity: 'warning',
      code: 'SUPPLIER_OVERDUE',
      title: `${overduePurchasesCount} factura${overduePurchasesCount === 1 ? '' : 's'} de proveedor vencida${overduePurchasesCount === 1 ? '' : 's'}`,
      message: 'Tenés compras en cuenta corriente con fecha de vencimiento superada.',
      href: '/proveedores',
    });
  }

  return alerts;
}
