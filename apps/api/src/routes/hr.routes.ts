import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { PERMISSION_KEYS } from '../lib/permissions';

const router = Router();
router.use(authenticate, tenantGuard);

const DEFAULT_TAX_RULES = [
  { name: 'Jubilación (SIPA)',          kind: 'EMPLOYEE_DEDUCTION',    ratePercent: 11.0 },
  { name: 'Obra Social',                kind: 'EMPLOYEE_DEDUCTION',    ratePercent: 3.0  },
  { name: 'Ley 19.032 (PAMI)',          kind: 'EMPLOYEE_DEDUCTION',    ratePercent: 3.0  },
  { name: 'Contribuciones Patronales',  kind: 'EMPLOYER_CONTRIBUTION', ratePercent: 18.0 },
  { name: 'ART / Seguro de Vida',       kind: 'EMPLOYER_CONTRIBUTION', ratePercent: 2.5  },
];

// ── PERFILES LABORALES + RBAC ───────────────────────────────────────────────

router.get('/profiles', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const users = await prisma.user.findMany({
      where: { tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        permissions: true,
        uiMode: true,
        createdAt: true,
        employeeProfile: true,
        attendanceLogs: {
          where: { clockOut: null, isDayOff: false },
          orderBy: { clockIn: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json(users);
  } catch (err) {
    console.error('[HR profiles GET]', err);
    res.status(500).json({ error: 'Error al cargar perfiles de personal' });
  }
});

router.put('/profiles/:userId', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId: actorId } = req.user!;
    const data = z.object({
      legajo:             z.string().trim().max(30).nullable().optional(),
      cuil:               z.string().trim().max(20).nullable().optional(),
      jobCategory:        z.string().trim().min(1).max(60).default('General'),
      contractType:       z.enum(['FULL_TIME', 'PART_TIME', 'EVENTUAL', 'MONOTRIBUTO']).default('FULL_TIME'),
      payType:            z.enum(['FIXED', 'HOURLY', 'MIXED']).default('FIXED'),
      baseSalary:         z.number().min(0).default(0),
      hourlyRate:         z.number().min(0).default(0),
      overtimeMultiplier: z.number().min(1).max(4).default(1.5),
      commissionPct:      z.number().min(0).max(50).default(0),
      tipWeight:          z.number().min(0).max(10).default(1),
      taxRegime:          z.enum(['GENERAL', 'EXEMPT', 'CUSTOM']).optional(),
      customTaxRules:     z.array(z.object({
        name:        z.string().trim().min(1).max(60),
        kind:        z.enum(['EMPLOYEE_DEDUCTION', 'EMPLOYER_CONTRIBUTION']),
        ratePercent: z.number().min(0).max(80),
      })).max(20).nullable().optional(),
      hireDate:           z.string().nullable().optional(),
      bankCbu:            z.string().trim().max(40).nullable().optional(),
      permissions:        z.array(z.enum(PERMISSION_KEYS)).optional(),
    }).parse(req.body);

    const target = await prisma.user.findFirst({ where: { id: req.params.userId, tenantId, deletedAt: null } });
    if (!target) { res.status(404).json({ error: 'Empleado no encontrado' }); return; }

    const resolvedTaxRegime =
      data.taxRegime ??
      (data.contractType === 'MONOTRIBUTO' ? 'EXEMPT' : 'GENERAL');

    const profile = await prisma.employeeProfile.upsert({
      where: { userId: target.id },
      update: {
        legajo: data.legajo ?? null,
        cuil: data.cuil ?? null,
        jobCategory: data.jobCategory,
        contractType: data.contractType,
        payType: data.payType,
        baseSalary: data.baseSalary,
        hourlyRate: data.hourlyRate,
        overtimeMultiplier: data.overtimeMultiplier,
        commissionPct: data.commissionPct,
        tipWeight: data.tipWeight,
        taxRegime: resolvedTaxRegime,
        customTaxRules: resolvedTaxRegime === 'CUSTOM' ? ((data.customTaxRules ?? []) as any) : null,
        hireDate: data.hireDate ? new Date(data.hireDate) : null,
        bankCbu: data.bankCbu ?? null,
      },
      create: {
        tenantId,
        userId: target.id,
        legajo: data.legajo ?? null,
        cuil: data.cuil ?? null,
        jobCategory: data.jobCategory,
        contractType: data.contractType,
        payType: data.payType,
        baseSalary: data.baseSalary,
        hourlyRate: data.hourlyRate,
        overtimeMultiplier: data.overtimeMultiplier,
        commissionPct: data.commissionPct,
        tipWeight: data.tipWeight,
        taxRegime: resolvedTaxRegime,
        customTaxRules: resolvedTaxRegime === 'CUSTOM' ? ((data.customTaxRules ?? []) as any) : null,
        hireDate: data.hireDate ? new Date(data.hireDate) : null,
        bankCbu: data.bankCbu ?? null,
      },
    });

    if (data.permissions !== undefined) {
      await prisma.user.update({
        where: { id: target.id },
        data: { permissions: data.permissions },
      });
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId: actorId,
        action: 'UPDATE',
        entity: 'EmployeeProfile',
        entityId: profile.id,
        newValues: { jobCategory: data.jobCategory, payType: data.payType, baseSalary: data.baseSalary } as object,
      },
    });

    res.json(profile);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos laborales inválidos' }); return; }
    console.error('[HR profile PUT]', err);
    res.status(500).json({ error: 'Error al guardar perfil laboral' });
  }
});

// ── ASISTENCIA, FICHAJES Y HORAS EXTRAS ─────────────────────────────────────

router.get('/attendance', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const from = typeof req.query.from === 'string' ? new Date(req.query.from) : new Date(Date.now() - 31 * 86400_000);
    const logs = await prisma.attendanceLog.findMany({
      where: { tenantId, clockIn: { gte: from } },
      include: { user: { select: { id: true, name: true, role: true } } },
      orderBy: { clockIn: 'desc' },
      take: 200,
    });
    res.json(logs);
  } catch (err) {
    console.error('[HR attendance GET]', err);
    res.status(500).json({ error: 'Error al cargar asistencia' });
  }
});

router.post('/attendance/clock-in', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId: actorId, role } = req.user!;
    const { userId, isDayOff, notes } = z.object({
      userId: z.string().optional(),
      isDayOff: z.boolean().default(false),
      notes: z.string().max(200).optional(),
    }).parse(req.body ?? {});

    const targetUserId = role === 'ADMIN' && userId ? userId : actorId;

    if (!isDayOff) {
      const open = await prisma.attendanceLog.findFirst({
        where: { tenantId, userId: targetUserId, clockOut: null, isDayOff: false },
      });
      if (open) { res.status(409).json({ error: 'El empleado ya tiene un turno abierto sin salida' }); return; }
    }

    const log = await prisma.attendanceLog.create({
      data: {
        tenantId,
        userId: targetUserId,
        isDayOff,
        ...(isDayOff ? { clockOut: new Date() } : {}),
        notes: notes || null,
      },
      include: { user: { select: { id: true, name: true } } },
    });
    res.status(201).json(log);
  } catch (err) {
    console.error('[HR clock-in POST]', err);
    res.status(500).json({ error: 'Error al registrar entrada' });
  }
});

router.post('/attendance/:id/clock-out', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { breakMinutes, notes } = z.object({
      breakMinutes: z.number().int().min(0).max(240).default(0),
      notes: z.string().max(200).optional(),
    }).parse(req.body ?? {});

    const log = await prisma.attendanceLog.findFirst({
      where: { id: req.params.id, tenantId, clockOut: null },
    });
    if (!log) { res.status(404).json({ error: 'Fichaje abierto no encontrado' }); return; }

    const now = new Date();
    const totalMinutes = Math.max(0, (now.getTime() - log.clockIn.getTime()) / 60000 - breakMinutes);
    const totalHours = Math.round((totalMinutes / 60) * 100) / 100;
    const regularHours = Math.min(8, totalHours);
    const overtimeHours = Math.max(0, Math.round((totalHours - 8) * 100) / 100);

    const updated = await prisma.attendanceLog.update({
      where: { id: log.id },
      data: {
        clockOut: now,
        breakMinutes,
        regularHours,
        overtimeHours,
        ...(notes !== undefined ? { notes } : {}),
      },
      include: { user: { select: { id: true, name: true } } },
    });
    res.json(updated);
  } catch (err) {
    console.error('[HR clock-out POST]', err);
    res.status(500).json({ error: 'Error al registrar salida' });
  }
});

// POST /api/hr/attendance/pin-punch — Fichador rápido por PIN (entrada o salida automática)
router.post('/attendance/pin-punch', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { pin, breakMinutes } = z.object({
      pin: z.string().trim().regex(/^\d{4}$/, 'Ingresá un PIN de 4 dígitos'),
      breakMinutes: z.number().int().min(0).max(240).default(0),
    }).parse(req.body ?? {});

    const candidates = await prisma.user.findMany({
      where: { tenantId, isActive: true, deletedAt: null, pin: { not: null } },
      select: { id: true, name: true, pin: true },
    });

    let matched: { id: string; name: string } | null = null;
    for (const u of candidates) {
      if (u.pin && (await bcrypt.compare(pin, u.pin))) {
        matched = { id: u.id, name: u.name };
        break;
      }
    }
    if (!matched) {
      res.status(401).json({ error: 'PIN incorrecto o sin asignar a ningún empleado activo' });
      return;
    }

    const openLog = await prisma.attendanceLog.findFirst({
      where: { tenantId, userId: matched.id, clockOut: null, isDayOff: false },
      orderBy: { clockIn: 'desc' },
    });

    const now = new Date();
    if (!openLog) {
      const created = await prisma.attendanceLog.create({
        data: {
          tenantId,
          userId: matched.id,
          clockIn: now,
          isDayOff: false,
        },
      });
      res.status(201).json({
        action: 'CLOCK_IN',
        employeeName: matched.name,
        clockIn: created.clockIn,
      });
      return;
    }

    const totalMinutes = Math.max(0, (now.getTime() - openLog.clockIn.getTime()) / 60000 - breakMinutes);
    const totalHours = Math.round((totalMinutes / 60) * 100) / 100;
    const regularHours = Math.min(8, totalHours);
    const overtimeHours = Math.max(0, Math.round((totalHours - 8) * 100) / 100);

    const updated = await prisma.attendanceLog.update({
      where: { id: openLog.id },
      data: {
        clockOut: now,
        breakMinutes,
        regularHours,
        overtimeHours,
      },
    });

    res.json({
      action: 'CLOCK_OUT',
      employeeName: matched.name,
      clockIn: updated.clockIn,
      clockOut: updated.clockOut,
      regularHours,
      overtimeHours,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[HR pin-punch POST]', err);
    res.status(500).json({ error: 'No se pudo registrar el fichaje' });
  }
});

// POST /api/hr/attendance/manual — Carga / corrección manual de fichaje (solo Admin)
router.post('/attendance/manual', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = z.object({
      userId: z.string().min(1),
      clockIn: z.string().min(1),
      clockOut: z.string().nullable().optional(),
      breakMinutes: z.number().int().min(0).max(240).default(0),
      isDayOff: z.boolean().default(false),
      notes: z.string().max(200).optional(),
    }).parse(req.body);

    const target = await prisma.user.findFirst({ where: { id: data.userId, tenantId, deletedAt: null } });
    if (!target) { res.status(404).json({ error: 'Empleado no encontrado' }); return; }

    const inDate = new Date(data.clockIn);
    const outDate = data.clockOut ? new Date(data.clockOut) : null;
    if (isNaN(inDate.getTime()) || (outDate && isNaN(outDate.getTime()))) {
      res.status(400).json({ error: 'Fechas/horas inválidas' });
      return;
    }
    if (outDate && outDate < inDate) {
      res.status(400).json({ error: 'La hora de salida no puede ser anterior a la entrada' });
      return;
    }

    let regularHours = 0;
    let overtimeHours = 0;
    if (!data.isDayOff && outDate) {
      const totalMinutes = Math.max(0, (outDate.getTime() - inDate.getTime()) / 60000 - data.breakMinutes);
      const totalHours = Math.round((totalMinutes / 60) * 100) / 100;
      regularHours = Math.min(8, totalHours);
      overtimeHours = Math.max(0, Math.round((totalHours - 8) * 100) / 100);
    }

    const log = await prisma.attendanceLog.create({
      data: {
        tenantId,
        userId: target.id,
        clockIn: inDate,
        clockOut: data.isDayOff ? inDate : outDate,
        breakMinutes: data.isDayOff ? 0 : data.breakMinutes,
        regularHours,
        overtimeHours,
        isDayOff: data.isDayOff,
        notes: data.notes || null,
      },
      include: { user: { select: { id: true, name: true } } },
    });
    res.status(201).json(log);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[HR manual attendance POST]', err);
    res.status(500).json({ error: 'Error al registrar fichaje manual' });
  }
});

// ── REGLAS DE IMPUESTOS Y CARGAS SOCIALES ───────────────────────────────────

router.get('/tax-rules', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    let rules = await prisma.payrollTaxRule.findMany({
      where: { tenantId },
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    });
    if (rules.length === 0) {
      await prisma.payrollTaxRule.createMany({
        data: DEFAULT_TAX_RULES.map((r) => ({ ...r, tenantId })),
      });
      rules = await prisma.payrollTaxRule.findMany({
        where: { tenantId },
        orderBy: [{ kind: 'asc' }, { name: 'asc' }],
      });
    }
    res.json(rules);
  } catch (err) {
    console.error('[HR tax-rules GET]', err);
    res.status(500).json({ error: 'Error al cargar reglas impositivas' });
  }
});

router.post('/tax-rules', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = z.object({
      name: z.string().trim().min(1).max(60),
      kind: z.enum(['EMPLOYEE_DEDUCTION', 'EMPLOYER_CONTRIBUTION']),
      ratePercent: z.number().min(0).max(80),
      isActive: z.boolean().default(true),
    }).parse(req.body);

    const rule = await prisma.payrollTaxRule.upsert({
      where: { tenantId_name: { tenantId, name: data.name } },
      update: { kind: data.kind, ratePercent: data.ratePercent, isActive: data.isActive },
      create: { tenantId, name: data.name, kind: data.kind, ratePercent: data.ratePercent, isActive: data.isActive },
    });
    res.status(201).json(rule);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Regla impositiva inválida' }); return; }
    res.status(500).json({ error: 'Error al guardar regla' });
  }
});

router.delete('/tax-rules/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.payrollTaxRule.deleteMany({ where: { id: req.params.id, tenantId } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al eliminar regla' });
  }
});

// ── MOTOR DE LIQUIDACIÓN DE SUELDOS + INTEGRACIÓN CON GASTOS OPERATIVOS ─────

router.get('/payroll', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const periods = await prisma.payrollPeriod.findMany({
      where: { tenantId },
      include: {
        entries: {
          include: { user: { select: { id: true, name: true, email: true } } },
          orderBy: { netPay: 'desc' },
        },
      },
      orderBy: { startDate: 'desc' },
      take: 24,
    });
    res.json(periods);
  } catch (err) {
    console.error('[HR payroll GET]', err);
    res.status(500).json({ error: 'Error al cargar liquidaciones' });
  }
});

router.post('/payroll/calculate', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { periodLabel, startDate, endDate, tipsPool, notes } = z.object({
      periodLabel: z.string().trim().min(3).max(30),
      startDate: z.string(),
      endDate: z.string(),
      tipsPool: z.number().min(0).default(0),
      notes: z.string().max(300).optional(),
    }).parse(req.body);

    const start = new Date(startDate);
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    const [users, rules, logs, salesByUser] = await Promise.all([
      prisma.user.findMany({
        where: { tenantId, isActive: true, deletedAt: null },
        include: { employeeProfile: true },
      }),
      prisma.payrollTaxRule.findMany({ where: { tenantId, isActive: true } }),
      prisma.attendanceLog.findMany({
        where: { tenantId, clockIn: { gte: start, lte: end }, isDayOff: false },
      }),
      prisma.sale.groupBy({
        by: ['userId'],
        where: { tenantId, deletedAt: null, createdAt: { gte: start, lte: end } },
        _sum: { total: true },
      }),
    ]);

    const totalTipWeight = users.reduce((s, u) => s + Number(u.employeeProfile?.tipWeight ?? 1), 0) || 1;
    const empDeductionRules = rules.filter((r) => r.kind === 'EMPLOYEE_DEDUCTION');
    const empContribRules = rules.filter((r) => r.kind === 'EMPLOYER_CONTRIBUTION');

    const entriesData = users.map((u) => {
      const prof = u.employeeProfile;
      const uLogs = logs.filter((l) => l.userId === u.id);
      const regularHours = uLogs.reduce((s, l) => s + Number(l.regularHours), 0);
      const overtimeHours = uLogs.reduce((s, l) => s + Number(l.overtimeHours), 0);

      const baseSalary = Number(prof?.baseSalary ?? 0);
      const hourlyRate = Number(prof?.hourlyRate ?? 0);
      const otMult = Number(prof?.overtimeMultiplier ?? 1.5);
      const payType = prof?.payType ?? 'FIXED';

      let basePay = 0;
      if (payType === 'FIXED') basePay = baseSalary;
      else if (payType === 'HOURLY') basePay = regularHours * hourlyRate;
      else basePay = baseSalary + regularHours * hourlyRate;

      const overtimePay = overtimeHours * hourlyRate * otMult;
      const salesRow = salesByUser.find((s) => s.userId === u.id);
      const salesTotal = Number(salesRow?._sum.total ?? 0);
      const commissionPay = Math.round((salesTotal * Number(prof?.commissionPct ?? 0)) / 100);
      const tipsPay = Math.round((tipsPool * Number(prof?.tipWeight ?? 1)) / totalTipWeight);

      const grossPay = Math.round((basePay + overtimePay + commissionPay + tipsPay) * 100) / 100;

      // Régimen de aportes por empleado: GENERAL | EXEMPT | CUSTOM
      const rawRegime = prof?.taxRegime ?? ((prof?.contractType ?? 'FULL_TIME') === 'MONOTRIBUTO' ? 'EXEMPT' : 'GENERAL');
      const customList = Array.isArray(prof?.customTaxRules)
        ? (prof!.customTaxRules as Array<{ name: string; kind: string; ratePercent: number }>)
        : [];
      const activeDeductionRules =
        rawRegime === 'EXEMPT'
          ? []
          : rawRegime === 'CUSTOM'
            ? customList.filter((r) => r.kind === 'EMPLOYEE_DEDUCTION')
            : empDeductionRules.map((r) => ({ name: r.name, kind: r.kind, ratePercent: Number(r.ratePercent) }));
      const activeEmployerRules =
        rawRegime === 'EXEMPT'
          ? []
          : rawRegime === 'CUSTOM'
            ? customList.filter((r) => r.kind === 'EMPLOYER_CONTRIBUTION')
            : empContribRules.map((r) => ({ name: r.name, kind: r.kind, ratePercent: Number(r.ratePercent) }));

      const deductionsBreakdown = activeDeductionRules.map((r) => ({
        name: r.name,
        kind: r.kind,
        rate: Number(r.ratePercent),
        amount: Math.round((grossPay * Number(r.ratePercent)) / 100),
      }));
      const employerBreakdown = activeEmployerRules.map((r) => ({
        name: r.name,
        kind: r.kind,
        rate: Number(r.ratePercent),
        amount: Math.round((grossPay * Number(r.ratePercent)) / 100),
      }));

      const employeeDeductions = deductionsBreakdown.reduce((s, x) => s + x.amount, 0);
      const employerTaxes = employerBreakdown.reduce((s, x) => s + x.amount, 0);
      const netPay = Math.max(0, grossPay - employeeDeductions);

      return {
        userId: u.id,
        regularHours,
        overtimeHours,
        basePay,
        overtimePay,
        salesTotal,
        commissionPay,
        tipsPay,
        grossPay,
        employeeDeductions,
        employerTaxes,
        netPay,
        taxBreakdown: { deductions: deductionsBreakdown, employer: employerBreakdown },
      };
    });

    const totalGross = entriesData.reduce((s, e) => s + e.grossPay, 0);
    const totalDeductions = entriesData.reduce((s, e) => s + e.employeeDeductions, 0);
    const totalEmployer = entriesData.reduce((s, e) => s + e.employerTaxes, 0);
    const totalNet = entriesData.reduce((s, e) => s + e.netPay, 0);

    const period = await prisma.$transaction(async (tx) => {
      const existing = await tx.payrollPeriod.findUnique({
        where: { tenantId_periodLabel: { tenantId, periodLabel } },
      });
      if (existing && existing.status === 'PAID') {
        throw Object.assign(new Error('Este período ya fue pagado y no puede recalcularse'), { status: 409 });
      }
      if (existing) {
        await tx.payrollEntry.deleteMany({ where: { periodId: existing.id } });
        return tx.payrollPeriod.update({
          where: { id: existing.id },
          data: {
            startDate: start,
            endDate: end,
            totalGross,
            totalDeductions,
            totalEmployer,
            totalNet,
            notes: notes || null,
            entries: { create: entriesData },
          },
          include: { entries: { include: { user: { select: { id: true, name: true, email: true } } } } },
        });
      }
      return tx.payrollPeriod.create({
        data: {
          tenantId,
          periodLabel,
          startDate: start,
          endDate: end,
          totalGross,
          totalDeductions,
          totalEmployer,
          totalNet,
          notes: notes || null,
          entries: { create: entriesData },
        },
        include: { entries: { include: { user: { select: { id: true, name: true, email: true } } } } },
      });
    });

    res.status(201).json(period);
  } catch (err: any) {
    if (err?.status) { res.status(err.status).json({ error: err.message }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de período inválidos' }); return; }
    console.error('[HR payroll calculate]', err);
    res.status(500).json({ error: 'Error al calcular liquidación' });
  }
});

// POST /api/hr/payroll/:id/pay — Confirmar pago y registrar automáticamente en Gastos Operativos (SALARIES)
router.post('/payroll/:id/pay', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const period = await prisma.payrollPeriod.findFirst({
      where: { id: req.params.id, tenantId },
    });
    if (!period) { res.status(404).json({ error: 'Liquidación no encontrada' }); return; }
    if (period.status === 'PAID') { res.status(409).json({ error: 'Esta liquidación ya fue pagada' }); return; }

    const totalLaborCost = Number(period.totalGross) + Number(period.totalEmployer);

    const updated = await prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        data: {
          tenantId,
          userId,
          category: 'SALARIES',
          description: `Liquidación de Sueldos y Cargas Sociales — Período ${period.periodLabel}`,
          amount: totalLaborCost,
          notes: `Bruto: $${Number(period.totalGross)} · Contrib. Patronales: $${Number(period.totalEmployer)} · Neto: $${Number(period.totalNet)}`,
        },
      });

      return tx.payrollPeriod.update({
        where: { id: period.id },
        data: { status: 'PAID', paidAt: new Date(), expenseId: expense.id },
      });
    });

    res.json({ period: updated, expenseCreated: true, totalLaborCost });
  } catch (err) {
    console.error('[HR payroll pay]', err);
    res.status(500).json({ error: 'Error al confirmar pago de nómina' });
  }
});

export default router;
