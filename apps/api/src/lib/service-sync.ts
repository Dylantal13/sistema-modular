import { prisma } from './prisma';

const SERVICE_COLORS = ['#f5ba46', '#38bdf8', '#a855f7', '#34d399', '#fb7185', '#f97316'];

function pickServiceColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return SERVICE_COLORS[Math.abs(hash) % SERVICE_COLORS.length];
}

/**
 * Sincroniza un producto marcado como `isService` en Inventario hacia la tabla `Service`
 * usada por `/turnos` y `/reservas/[slug]`, para que ambos compartan una sola fuente de verdad.
 */
export async function syncInventoryProductToService(
  tenantId: string,
  product: {
    id: string;
    name: string;
    price: number | string | { toNumber?: () => number };
    durationMin?: number | null;
    isService: boolean;
    isActive: boolean;
    deletedAt?: Date | null;
  },
  previousName?: string,
) {
  const numPrice = typeof product.price === 'object' && product.price?.toNumber
    ? product.price.toNumber()
    : Number(product.price || 0);
  const duration = product.durationMin && product.durationMin >= 5 ? product.durationMin : 30;
  const shouldBeActive = Boolean(product.isService && product.isActive && !product.deletedAt);

  const matchNames = Array.from(new Set([product.name, previousName].filter(Boolean) as string[]));
  const existing = await prisma.service.findFirst({
    where: {
      tenantId,
      OR: [
        { id: product.id },
        { name: { in: matchNames, mode: 'insensitive' } },
      ],
    },
  });

  if (shouldBeActive) {
    if (existing) {
      await prisma.service.update({
        where: { id: existing.id },
        data: {
          name: product.name,
          price: numPrice,
          duration,
          isActive: true,
        },
      });
    } else {
      await prisma.service.create({
        data: {
          tenantId,
          name: product.name,
          price: numPrice,
          duration,
          color: pickServiceColor(product.name),
          isActive: true,
        },
      });
    }
  } else if (existing) {
    await prisma.service.update({
      where: { id: existing.id },
      data: { isActive: false },
    });
  }
}

/**
 * Asegura que todos los productos activos con `isService: true` del comercio existan en `Service`.
 * Idempotente y rápido: se ejecuta al consultar servicios para `/turnos` o `/reservas/[slug]`.
 */
export async function ensureInventoryServicesSynced(tenantId: string) {
  const [invServices, existingServices] = await Promise.all([
    prisma.product.findMany({
      where: { tenantId, isService: true, isActive: true, deletedAt: null },
      select: { id: true, name: true, price: true, durationMin: true },
    }),
    prisma.service.findMany({
      where: { tenantId },
      select: { id: true, name: true, price: true, duration: true, isActive: true },
    }),
  ]);

  const byLowerName = new Map(existingServices.map((s) => [s.name.trim().toLowerCase(), s]));
  const invLowerNames = new Set(invServices.map((p) => p.name.trim().toLowerCase()));

  // Desactivar servicios huérfanos que ya no existan como Servicio activo en Inventario
  for (const s of existingServices) {
    if (s.isActive && !invLowerNames.has(s.name.trim().toLowerCase())) {
      await prisma.service.update({
        where: { id: s.id },
        data: { isActive: false },
      }).catch(() => {});
    }
  }

  for (const p of invServices) {
    const key = p.name.trim().toLowerCase();
    const numPrice = Number(p.price || 0);
    const dur = p.durationMin && p.durationMin >= 5 ? p.durationMin : 30;
    const match = byLowerName.get(key);
    if (!match) {
      await prisma.service.create({
        data: {
          tenantId,
          name: p.name,
          price: numPrice,
          duration: dur,
          color: pickServiceColor(p.name),
          isActive: true,
        },
      }).catch(() => {});
    } else if (!match.isActive || Number(match.price) !== numPrice || match.duration !== dur) {
      await prisma.service.update({
        where: { id: match.id },
        data: { price: numPrice, duration: dur, isActive: true },
      }).catch(() => {});
    }
  }
}
