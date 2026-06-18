import { PrismaClient, Role, SubscriptionPlan, PaymentMethod } from '../generated/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// ─────────────────────────────────────────────────────────────────────────────
// Datos de prueba — Comercio de artículos de pesca
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🌱 Iniciando seed de base de datos...\n');

  // ── 0. PLANES ──────────────────────────────────────────────────────────────
  const plans = [
    {
      name: 'Inicial',
      description: 'Lo esencial para arrancar tu comercio',
      monthlyPrice: 18000,
      annualPrice: 14400,
      maxUsers: 3,
      sortOrder: 0,
      isDefault: true,
      hasPOS: true, hasStats: true, hasCashRegister: true,
    },
    {
      name: 'Profesional',
      description: 'Gestión completa para crecer sin límites',
      monthlyPrice: 32000,
      annualPrice: 25600,
      maxUsers: 10,
      sortOrder: 1,
      hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true,
      hasSuppliers: true, hasExpenses: true, hasReturns: true,
      hasCreditAccount: true, hasNotifications: true, hasExpiry: true,
    },
    {
      name: 'Premium',
      description: 'Todas las herramientas para dominar tu mercado',
      monthlyPrice: 45000,
      annualPrice: 36000,
      maxUsers: 999,
      sortOrder: 2,
      hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true,
      hasSuppliers: true, hasExpenses: true, hasQuotes: true, hasReturns: true,
      hasCRM: true, hasCreditAccount: true, hasFinancialReports: true,
      hasAutoPurchases: true, hasNotifications: true, hasBarcodeScanner: true,
      hasPaymentGateway: true, hasEcommerce: true, hasAppointments: true,
      hasMobileApp: true, hasLiveDashboard: true, hasWhatsapp: true, hasExpiry: true,
    },
  ];

  const createdPlans: Record<string, string> = {};
  for (const planData of plans) {
    const plan = await prisma.plan.upsert({
      where: { name: planData.name },
      update: {
        monthlyPrice: planData.monthlyPrice,
        annualPrice: planData.annualPrice,
        maxUsers: planData.maxUsers,
        ...Object.fromEntries(
          ['hasPOS','hasBilling','hasStats','hasCashRegister','hasSuppliers','hasExpenses','hasQuotes','hasReturns','hasCRM','hasCreditAccount','hasFinancialReports','hasAutoPurchases','hasNotifications','hasBarcodeScanner','hasPaymentGateway','hasEcommerce','hasAppointments','hasMobileApp','hasLiveDashboard','hasWhatsapp','hasExpiry'].map((f) => [f, (planData as any)[f] || false]),
        ),
      },
      create: {
        ...planData,
        ...Object.fromEntries(
          ['hasPOS','hasBilling','hasStats','hasCashRegister','hasSuppliers','hasExpenses','hasQuotes','hasReturns','hasCRM','hasCreditAccount','hasFinancialReports','hasAutoPurchases','hasNotifications','hasBarcodeScanner','hasPaymentGateway','hasEcommerce','hasAppointments','hasMobileApp','hasLiveDashboard','hasWhatsapp','hasExpiry'].map((f) => [f, (planData as any)[f] || false]),
        ),
      },
    });
    createdPlans[planData.name.toLowerCase()] = plan.id;
    console.log(`✅ Plan ${plan.name} creado ($${planData.monthlyPrice}/mes)`);
  }

  const premiumPlanId = createdPlans['premium'];

  // ── 1. TENANT ──────────────────────────────────────────────────────────────
  const tenant = await prisma.tenant.upsert({
    where: { slug: 'pesca-del-sur' },
    update: { planId: premiumPlanId },
    create: {
      name: 'Pesca del Sur',
      slug: 'pesca-del-sur',
      email: 'contacto@pescadelsur.com',
      phone: '+54 9 11 5555-1234',
      address: 'Av. del Libertador 1420, Buenos Aires',
      isActive: true,
      planId: premiumPlanId,
    },
  });
  console.log(`✅ Tenant creado: ${tenant.name} (id: ${tenant.id})`);

  const subData = {
    plan: SubscriptionPlan.PRO,
    planId: premiumPlanId,
    hasPOS: true, hasBilling: true, hasStats: true,
    hasCashRegister: true, hasSuppliers: true,
    hasExpenses: true, hasQuotes: true, hasReturns: true,
    hasCRM: true, hasCreditAccount: true, hasFinancialReports: true,
    hasAutoPurchases: true, hasNotifications: true, hasBarcodeScanner: true,
    hasPaymentGateway: true, hasEcommerce: true, hasAppointments: true,
    hasMobileApp: true, hasLiveDashboard: true, hasWhatsapp: true, hasExpiry: true,
    isActive: true,
  };
  const subscription = await prisma.subscription.upsert({
    where:  { tenantId: tenant.id },
    update: subData,
    create: { tenantId: tenant.id, ...subData },
  });
  console.log(
    `✅ Suscripción: Plan ${subscription.plan} | POS=${subscription.hasPOS} | Billing=${subscription.hasBilling} | Stats=${subscription.hasStats} | Caja=${subscription.hasCashRegister} | Proveedores=${subscription.hasSuppliers}`,
  );

  // ── 3. USUARIO ADMIN ───────────────────────────────────────────────────────
  const hashedPassword = await bcrypt.hash('Admin1234!', 12);
  const adminUser = await prisma.user.upsert({
    where: { tenantId_email: { tenantId: tenant.id, email: 'admin@pescadelsur.com' } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: 'Carlos Rodríguez',
      email: 'admin@pescadelsur.com',
      passwordHash: hashedPassword,
      role: Role.ADMIN,
      isActive: true,
    },
  });
  console.log(`✅ Usuario Admin: ${adminUser.name} <${adminUser.email}>`);

  // ── 4. USUARIO EMPLEADO ────────────────────────────────────────────────────
  const employeePassword = await bcrypt.hash('Empleado123!', 12);
  const employee = await prisma.user.upsert({
    where: { tenantId_email: { tenantId: tenant.id, email: 'laura@pescadelsur.com' } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: 'Laura Méndez',
      email: 'laura@pescadelsur.com',
      passwordHash: employeePassword,
      role: Role.EMPLOYEE,
      isActive: true,
    },
  });
  console.log(`✅ Usuario Empleado: ${employee.name} <${employee.email}>`);

  // ── 5. CATEGORÍAS ──────────────────────────────────────────────────────────
  const [catCanas, catReeles, catSenuelos, catAccesorios] = await Promise.all([
    prisma.category.upsert({
      where: { tenantId_name: { tenantId: tenant.id, name: 'Cañas' } },
      update: {},
      create: { tenantId: tenant.id, name: 'Cañas' },
    }),
    prisma.category.upsert({
      where: { tenantId_name: { tenantId: tenant.id, name: 'Reeles' } },
      update: {},
      create: { tenantId: tenant.id, name: 'Reeles' },
    }),
    prisma.category.upsert({
      where: { tenantId_name: { tenantId: tenant.id, name: 'Señuelos' } },
      update: {},
      create: { tenantId: tenant.id, name: 'Señuelos' },
    }),
    prisma.category.upsert({
      where: { tenantId_name: { tenantId: tenant.id, name: 'Accesorios' } },
      update: {},
      create: { tenantId: tenant.id, name: 'Accesorios' },
    }),
  ]);
  console.log(`✅ Categorías: Cañas | Reeles | Señuelos | Accesorios`);

  // ── 6. 10 PRODUCTOS DE PESCA ───────────────────────────────────────────────
  const productsData = [
    // --- Cañas (3) ---
    {
      categoryId: catCanas.id,
      name: 'Caña Shimano Catana 2.70m Spinning',
      description: 'Caña de spinning de acción media-rápida, ideal para río y costa. Potencia: 10-30g.',
      sku: 'CAÑ-001',
      price: 28500,
      stock: 12,
    },
    {
      categoryId: catCanas.id,
      name: 'Caña Daiwa Crossfire 3.00m Surfcasting',
      description: 'Caña de surfcasting para pesca en playa. Fibra de carbono alto módulo. Potencia: 50-150g.',
      sku: 'CAÑ-002',
      price: 45900,
      stock: 7,
    },
    {
      categoryId: catCanas.id,
      name: 'Caña Flybass Ultralight 1.80m',
      description: 'Caña ultraliviana para pesca con señuelos pequeños. Excelente para truchas y pejerreyes.',
      sku: 'CAÑ-003',
      price: 19800,
      stock: 15,
    },
    // --- Reeles (3) ---
    {
      categoryId: catReeles.id,
      name: 'Reel Shimano Sienna FE 4000',
      description: 'Reel frontal con tecnología G-Free Body. 5 rodamientos, recuperación 87cm/vuelta.',
      sku: 'REE-001',
      price: 52000,
      stock: 8,
    },
    {
      categoryId: catReeles.id,
      name: 'Reel Penn Battle III 3000',
      description: 'Reel de aluminio full metal. Ideal para pesca offshore liviana. 5+1 rodamientos.',
      sku: 'REE-002',
      price: 78500,
      stock: 5,
    },
    {
      categoryId: catReeles.id,
      name: 'Reel Zebco Omega Pro Casting',
      description: 'Reel de casteo para pesca en embarcación. Sistema anti-backlash avanzado.',
      sku: 'REE-003',
      price: 34200,
      stock: 10,
    },
    // --- Señuelos (3) ---
    {
      categoryId: catSenuelos.id,
      name: 'Señuelo Rapala Original Floating 9cm',
      description: 'El señuelo más famoso del mundo. Flotante, acción wobbling. Colores UV incluidos.',
      sku: 'SEN-001',
      price: 6800,
      stock: 30,
    },
    {
      categoryId: catSenuelos.id,
      name: 'Jig Nomad Madmacs 160g Azul',
      description: 'Jig speed para pesca de atunes y dorados. Cabeza plomada 160g, cuerpo acrilico.',
      sku: 'SEN-002',
      price: 12400,
      stock: 20,
    },
    {
      categoryId: catSenuelos.id,
      name: 'Soft Bait Berkley PowerBait Swim Shad 4"',
      description: 'Gusano de goma impregnado en attractante. Pack x5 unidades. Colores surtidos.',
      sku: 'SEN-003',
      price: 4200,
      stock: 45,
    },
    // --- Accesorios (1) ---
    {
      categoryId: catAccesorios.id,
      name: 'Línea Trenzada Power Pro 0.28mm x 150m',
      description: 'Hilo trenzado de alta resistencia Spectra. 28lb. Bajo estiramiento, alta sensibilidad.',
      sku: 'ACC-001',
      price: 9500,
      stock: 25,
    },
  ];

  let createdCount = 0;
  for (const p of productsData) {
    await prisma.product.upsert({
      where: { tenantId_sku: { tenantId: tenant.id, sku: p.sku } },
      update: { price: p.price, stock: p.stock },
      create: {
        tenantId: tenant.id,
        categoryId: p.categoryId,
        name: p.name,
        description: p.description,
        sku: p.sku,
        price: p.price,
        stock: p.stock,
        isActive: true,
      },
    });
    createdCount++;
  }
  console.log(`✅ ${createdCount} productos de pesca creados/actualizados`);

  // ── 7. VENTA DE PRUEBA (para tener datos en Sale / SaleItem) ──────────────
  const sale = await prisma.sale.create({
    data: {
      tenantId: tenant.id,
      userId: adminUser.id,
      paymentMethod: PaymentMethod.CASH,
      discount: 500,
      notes: 'Venta de prueba generada por seed',
      total: 0, // se actualiza abajo
      items: {
        create: [
          {
            productId: (await prisma.product.findFirst({ where: { tenantId: tenant.id, sku: 'CAÑ-001' } }))!.id,
            quantity: 1,
            unitPrice: 28500,
            subtotal: 28500,
          },
          {
            productId: (await prisma.product.findFirst({ where: { tenantId: tenant.id, sku: 'SEN-001' } }))!.id,
            quantity: 2,
            unitPrice: 6800,
            subtotal: 13600,
          },
        ],
      },
    },
  });
  const saleTotal = 28500 + 13600 - 500;
  await prisma.sale.update({ where: { id: sale.id }, data: { total: saleTotal } });
  console.log(`✅ Venta de prueba creada (total: $${saleTotal})`);

  // ── 8. AUDIT LOG de ejemplo ────────────────────────────────────────────────
  await prisma.auditLog.create({
    data: {
      tenantId: tenant.id,
      userId: adminUser.id,
      action: 'SEED',
      entity: 'System',
      entityId: null,
      newValues: { message: 'Base de datos inicializada con datos de prueba' },
      ipAddress: '127.0.0.1',
    },
  });
  console.log('✅ AuditLog inicial registrado');

  // ── 9. PLATFORM ADMIN por defecto ──────────────────────────────────────────
  const platformPassword = await bcrypt.hash('SuperAdmin123!', 12);
  const platformAdmin = await prisma.platformAdmin.upsert({
    where: { email: 'admin@plataforma.com' },
    update: {},
    create: {
      name: 'Administrador Plataforma',
      email: 'admin@plataforma.com',
      passwordHash: platformPassword,
      isActive: true,
    },
  });
  console.log(`✅ Platform Admin: ${platformAdmin.name} <${platformAdmin.email}>`);

  // ── RESUMEN ────────────────────────────────────────────────────────────────
  console.log(`
╔══════════════════════════════════════════════════════╗
║          SEED COMPLETADO EXITOSAMENTE                ║
╠══════════════════════════════════════════════════════╣
║  Comercio : Pesca del Sur (slug: pesca-del-sur)      ║
║  Admin    : admin@pescadelsur.com / Admin1234!        ║
║  Empleado : laura@pescadelsur.com / Empleado123!      ║
║  Plan     : PRO (POS + Billing + Stats habilitados)  ║
║  Productos: 10 artículos de pesca en 4 categorías    ║
╚══════════════════════════════════════════════════════╝
  `);
}

main()
  .catch((e) => {
    console.error('❌ Error en seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
