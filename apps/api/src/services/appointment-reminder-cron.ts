import { prisma } from '../lib/prisma';
import { getWhatsAppStatus, sendWhatsAppMessage } from './whatsapp.service';

/**
 * Envía recordatorios automáticos por WhatsApp ~24 horas antes de cada turno
 * para comercios que tengan WhatsApp conectado (Baileys).
 */
export async function runAppointmentReminderCheck(): Promise<number> {
  const now = Date.now();
  const windowStart = new Date(now + 20 * 60 * 60 * 1000);
  const windowEnd   = new Date(now + 26 * 60 * 60 * 1000);

  const upcoming = await prisma.appointment.findMany({
    where: {
      date: { gte: windowStart, lte: windowEnd },
      status: { in: ['pending', 'confirmed'] },
      reminder24hSentAt: null,
      clientId: { not: null },
    },
    include: {
      tenant:  { select: { id: true, name: true, address: true, isActive: true } },
      client:  { select: { name: true, phone: true } },
      service: { select: { name: true } },
    },
    take: 80,
  });

  let sentCount = 0;
  for (const appt of upcoming) {
    if (!appt.tenant?.isActive || !appt.client?.phone) continue;
    const wa = getWhatsAppStatus(appt.tenantId);
    if (wa.status !== 'connected') continue;

    const whenStr = new Intl.DateTimeFormat('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(appt.date);

    const svcLine = appt.service?.name ? ` (${appt.service.name})` : '';
    const addrLine = appt.tenant.address ? `\n📍 ${appt.tenant.address}` : '';
    const msg =
      `Hola ${appt.client.name} 👋 Te recordamos tu turno en *${appt.tenant.name}*${svcLine} para mañana *${whenStr}* hs.${addrLine}\n\n` +
      `Si necesitás reprogramar o cancelar, respondé este mensaje. ¡Te esperamos!`;

    try {
      await sendWhatsAppMessage(appt.tenantId, appt.client.phone, msg);
      await prisma.appointment.update({
        where: { id: appt.id },
        data: { reminder24hSentAt: new Date() },
      });
      sentCount++;
    } catch {
      // Silencioso: reintenta en el próximo ciclo si falla transitoriamente
    }
  }

  return sentCount;
}
