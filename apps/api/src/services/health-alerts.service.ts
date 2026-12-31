import { X509Certificate } from 'crypto';
import { prisma } from '../lib/prisma';
import { decryptSecret } from '../lib/crypto';
import { getWhatsAppStatus } from './whatsapp.service';

export interface OperationalAlert {
  id: string;
  severity: 'warning' | 'error';
  code: 'WHATSAPP_DISCONNECTED' | 'ARCA_QUEUE_FAILED' | 'SUPPLIER_OVERDUE' | 'ARCA_CERT_EXPIRING';
  title: string;
  message: string;
  href: string;
}

export function inspectAfipCertExpiry(encryptedOrPem: string | null | undefined): {
  expiresAt: string | null;
  daysLeft: number | null;
} {
  if (!encryptedOrPem) return { expiresAt: null, daysLeft: null };
  let pem = encryptedOrPem;
  if (!pem.includes('BEGIN CERTIFICATE')) {
    try {
      pem = decryptSecret(encryptedOrPem);
    } catch {
      return { expiresAt: null, daysLeft: null };
    }
  }
  try {
    const cert = new X509Certificate(pem);
    const exp = new Date(cert.validTo);
    if (Number.isNaN(exp.getTime())) return { expiresAt: null, daysLeft: null };
    const daysLeft = Math.ceil((exp.getTime() - Date.now()) / 86_400_000);
    return { expiresAt: exp.toISOString(), daysLeft };
  } catch {
    return { expiresAt: null, daysLeft: null };
  }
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

  const [tenant, failedArcaItems, overduePurchasesCount, afipCfg] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { whatsappEverConnected: true, orderNotifyWhatsappEnabled: true },
    }),
    prisma.billingQueueItem.findMany({
      where: { tenantId, status: 'failed' },
      select: { id: true, saleId: true, lastError: true },
      orderBy: { updatedAt: 'desc' },
      take: 10,
    }),
    prisma.purchase.count({
      where: {
        tenantId,
        deletedAt: null,
        paymentStatus: { in: ['UNPAID', 'PARTIAL'] },
        dueDate: { lt: new Date() },
      },
    }),
    prisma.afipConfig.findUnique({
      where: { tenantId },
      select: { isActive: true, certContent: true },
    }),
  ]);

  const liveWa = getWhatsAppStatus(tenantId);
  if (
    (tenant?.whatsappEverConnected || tenant?.orderNotifyWhatsappEnabled) &&
    liveWa.status === 'disconnected'
  ) {
    alerts.push({
      id: 'wa-disconnected',
      severity: 'warning',
      code: 'WHATSAPP_DISCONNECTED',
      title: 'WhatsApp desconectado',
      message: 'Tu sesión de WhatsApp se desconectó. Reconectala con el QR en 10 segundos para retomar los avisos.',
      href: '/settings?section=integrations',
    });
  }

  if (failedArcaItems.length > 0) {
    const failedSaleIds = Array.from(new Set(failedArcaItems.map((i) => i.saleId).filter(Boolean)));
    const linkedOrders = failedSaleIds.length > 0
      ? await prisma.menuOrder.findMany({
          where: { tenantId, saleId: { in: failedSaleIds } },
          select: { saleId: true, orderNumber: true },
        })
      : [];
    const orderNumBySale = new Map<string, number>();
    for (const o of linkedOrders) {
      if (o.saleId) orderNumBySale.set(o.saleId, o.orderNumber);
    }
    const refs = failedArcaItems.slice(0, 3).map((item) => {
      const shortSale = `#${item.saleId.slice(-7).toUpperCase()}`;
      const ordNum = orderNumBySale.get(item.saleId);
      return ordNum ? `Pedido #${ordNum} (${shortSale})` : `Venta ${shortSale}`;
    });
    const firstReason = failedArcaItems[0]?.lastError?.trim();
    const extraCount = failedArcaItems.length > 3 ? ` y ${failedArcaItems.length - 3} más` : '';
    alerts.push({
      id: 'arca-failed',
      severity: 'error',
      code: 'ARCA_QUEUE_FAILED',
      title: `${failedArcaItems.length} comprobante${failedArcaItems.length === 1 ? '' : 's'} ARCA con error`,
      message: `${refs.join(', ')}${extraCount}${firstReason ? ` — ${firstReason}` : ' — No se pudo obtener CAE. Revisá la cola de facturación.'}`,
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

  if (afipCfg?.isActive && afipCfg.certContent) {
    const { daysLeft, expiresAt } = inspectAfipCertExpiry(afipCfg.certContent);
    if (daysLeft !== null && daysLeft <= 30) {
      alerts.push({
        id: 'arca-cert-expiry',
        severity: daysLeft <= 7 ? 'error' : 'warning',
        code: 'ARCA_CERT_EXPIRING',
        title: daysLeft <= 0
          ? 'Certificado ARCA/AFIP vencido'
          : `Certificado ARCA vence en ${daysLeft} día${daysLeft === 1 ? '' : 's'}`,
        message: daysLeft <= 0
          ? 'Tu certificado fiscal venció y no podrás emitir CAE. Renovalo desde Configuración → ARCA.'
          : `Renovalo antes del ${expiresAt ? new Date(expiresAt).toLocaleDateString('es-AR') : ''} para no interrumpir la facturación.`,
        href: '/settings?section=integrations',
      });
    }
  }

  return alerts;
}
