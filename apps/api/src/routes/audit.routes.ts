import { Router, Request, Response } from 'express';
import { Prisma } from '@sistema-modular/database/generated/client';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();

// Solo administradores pueden ver los logs de auditoría
router.use(authenticate, tenantGuard, requireAdmin);

// GET /api/audit — Listado paginado de logs con filtros
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const {
      page     = '1',
      limit    = '25',
      userId,
      dateFrom,
      dateTo,
      entity,
      action,
    } = req.query;

    // ── Build Prisma where ────────────────────────────────────────────────
    const where: Prisma.AuditLogWhereInput = { tenantId };

    if (userId   && typeof userId   === 'string') where.userId = userId;
    if (entity   && typeof entity   === 'string') where.entity = entity;
    if (action   && typeof action   === 'string') where.action = action;

    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom && typeof dateFrom === 'string') {
        where.createdAt.gte = new Date(dateFrom);
      }
      if (dateTo && typeof dateTo === 'string') {
        const to = new Date(dateTo);
        to.setHours(23, 59, 59, 999);
        where.createdAt.lte = to;
      }
    }

    const pageNum  = Math.max(1, Number(page));
    const limitNum = Math.min(100, Math.max(1, Number(limit)));
    const skip     = (pageNum - 1) * limitNum;

    // ── Paginated logs + total ────────────────────────────────────────────
    const [total, logs] = await prisma.$transaction([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limitNum,
      }),
    ]);

    // ── Users list for filter dropdown ────────────────────────────────────
    const users = await prisma.user.findMany({
      where:   { tenantId },
      select:  { id: true, name: true, email: true },
      orderBy: { name: 'asc' },
    });

    res.json({
      data: logs,
      users,
      meta: {
        total,
        page:  pageNum,
        limit: limitNum,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
