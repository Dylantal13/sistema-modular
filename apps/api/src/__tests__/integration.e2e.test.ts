import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';
import { app } from '../index';
import { PLAN_CATALOG } from '../lib/plan-catalog';

// Asegura que los tests de integración nunca corran contra una DB sin "test" en el nombre
const dbUrl = process.env.DATABASE_URL || '';
const isTestDb = /test/i.test(dbUrl);

let server: http.Server;
let baseUrl = '';

interface ApiResponse<T = any> {
  status: number;
  data: T;
  headers: Headers;
}

async function req<T = any>(
  method: string,
  path: string,
  opts?: { token?: string; body?: unknown },
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(opts?.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

function signToken(payload: Record<string, unknown>): string {
  return jwt.sign(payload, process.env.API_SECRET_KEY as string, {
    expiresIn: '2h',
    algorithm: 'HS256',
  });
}

// Datos sembrados para los tests
const ctx: {
  tenantAId: string;
  tenantASlug: string;
  adminAToken: string;
  adminAId: string;
  employeeAToken: string;
  employeeAId: string;
  categoryAId: string;
  productAId: string;
  menuProductAId: string;
  clientAId: string;
  tenantBId: string;
  adminBToken: string;
  productBId: string;
  clientBId: string;
  registerBId: string;
  saleBId: string;
  basicTenantId: string;
  basicAdminToken: string;
  // Flujos Perfil B
  openRegisterAId: string;
  invoicedSaleId: string;
  invoicedDocId: string;
  returnableSaleId: string;
} = {} as any;

before(async () => {
  if (!isTestDb) {
    throw new Error(
      `ABORTADO: DATABASE_URL debe apuntar a una base de datos de prueba (con "test" en el nombre). Actual: ${dbUrl.replace(/\/\/[^@]+@/, '//***@')}`,
    );
  }

  await prisma.$connect();

  // Limpiar tablas de ejecuciones previas en orden seguro
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "audit_logs", "billing_queue_items", "sale_documents", "invoice_sequences",
      "return_items", "returns", "cash_movements", "cash_registers", "cash_terminals",
      "sale_items", "sales", "menu_orders", "point_ledger", "clients",
      "products", "categories", "subscriptions", "subscription_transfer_proofs",
      "users", "tenants", "franchises"
    RESTART IDENTITY CASCADE
  `);

  const pwHash = await bcrypt.hash('TestPass123!', 8);
  const proFeatures = PLAN_CATALOG.PRO.features;
  const basicFeatures = PLAN_CATALOG.BASIC.features;

  // ── Tenant A (PRO) ───────────────────────────────────────────────────────
  const tenantA = await prisma.tenant.create({
    data: {
      name: 'Comercio Alfa Test',
      slug: 'comercio-alfa-test',
      email: 'alfa@test.com',
      phone: '5491100001111',
      isActive: true,
      businessProfile: 'GASTRONOMY',
      deliveryModes: ['TAKEAWAY', 'DELIVERY'],
      deliveryConfig: { feeMode: 'FIXED', fixedFee: 500, minOrder: 0 } as any,
      subscription: {
        create: {
          plan: PLAN_CATALOG.PRO.enumValue,
          ...proFeatures,
          isActive: true,
          paymentStatus: 'paid',
          accountStatus: 'ACTIVE',
          isBlocked: false,
        },
      },
    },
  });
  ctx.tenantAId = tenantA.id;
  ctx.tenantASlug = tenantA.slug;

  const adminA = await prisma.user.create({
    data: { tenantId: tenantA.id, name: 'Admin Alfa', email: 'admin@alfa.com', passwordHash: pwHash, role: 'ADMIN', isActive: true },
  });
  ctx.adminAId = adminA.id;
  ctx.adminAToken = signToken({ userId: adminA.id, tenantId: tenantA.id, role: 'ADMIN' });

  const empA = await prisma.user.create({
    data: {
      tenantId: tenantA.id,
      name: 'Cajero Alfa',
      email: 'cajero@alfa.com',
      passwordHash: pwHash,
      role: 'EMPLOYEE',
      permissions: [], // sin void_item ni apply_discount
      isActive: true,
    },
  });
  ctx.employeeAId = empA.id;
  ctx.employeeAToken = signToken({ userId: empA.id, tenantId: tenantA.id, role: 'EMPLOYEE' });

  const catA = await prisma.category.create({
    data: { tenantId: tenantA.id, name: 'Bebidas' },
  });
  ctx.categoryAId = catA.id;

  const prodA = await prisma.product.create({
    data: {
      tenantId: tenantA.id,
      categoryId: catA.id,
      name: 'Gaseosa Cola 500ml',
      sku: '7790895000111',
      price: 1000,
      costPrice: 500,
      stock: 5,
      minStock: 2,
      scope: 'INVENTORY',
      isActive: true,
      modifierGroups: [
        { name: 'Extras', options: [{ name: 'Hielo', priceDelta: 0 }, { name: 'Limón', priceDelta: 150 }] },
      ] as any,
    },
  });
  ctx.productAId = prodA.id;

  const menuProdA = await prisma.product.create({
    data: {
      tenantId: tenantA.id,
      categoryId: catA.id,
      name: 'Hamburguesa Clásica',
      price: 4500,
      stock: 20,
      scope: 'MENU',
      isAvailable: true,
      trackMenuStock: true,
      menuStock: 10,
      isActive: true,
      modifierGroups: [
        { name: 'Adicionales', options: [{ name: 'Cheddar Extra', priceDelta: 500 }] },
      ] as any,
    },
  });
  ctx.menuProductAId = menuProdA.id;

  const clientA = await prisma.client.create({
    data: { tenantId: tenantA.id, name: 'Cliente Alfa', email: 'cliente@alfa.com', phone: '1122334455' },
  });
  ctx.clientAId = clientA.id;

  // ── Tenant B (PRO) — para validar aislamiento estricto multi-tenant ─────
  const tenantB = await prisma.tenant.create({
    data: {
      name: 'Comercio Beta Test',
      slug: 'comercio-beta-test',
      email: 'beta@test.com',
      isActive: true,
      subscription: {
        create: {
          plan: PLAN_CATALOG.PRO.enumValue,
          ...proFeatures,
          isActive: true,
          paymentStatus: 'paid',
          accountStatus: 'ACTIVE',
          isBlocked: false,
        },
      },
    },
  });
  ctx.tenantBId = tenantB.id;

  const adminB = await prisma.user.create({
    data: { tenantId: tenantB.id, name: 'Admin Beta', email: 'admin@beta.com', passwordHash: pwHash, role: 'ADMIN', isActive: true },
  });
  ctx.adminBToken = signToken({ userId: adminB.id, tenantId: tenantB.id, role: 'ADMIN' });

  const catB = await prisma.category.create({ data: { tenantId: tenantB.id, name: 'General Beta' } });
  const prodB = await prisma.product.create({
    data: { tenantId: tenantB.id, categoryId: catB.id, name: 'Producto Secreto Beta', sku: 'BETA-001', price: 2500, stock: 15, scope: 'INVENTORY', isActive: true },
  });
  ctx.productBId = prodB.id;

  const clientB = await prisma.client.create({
    data: { tenantId: tenantB.id, name: 'Cliente Secreto Beta', email: 'secreto@beta.com' },
  });
  ctx.clientBId = clientB.id;

  const regB = await prisma.cashRegister.create({
    data: { tenantId: tenantB.id, openedById: adminB.id, openingAmount: 5000, status: 'OPEN' },
  });
  ctx.registerBId = regB.id;

  const saleB = await prisma.sale.create({
    data: {
      tenantId: tenantB.id,
      userId: adminB.id,
      cashRegisterId: regB.id,
      total: 2500,
      paymentMethod: 'CASH',
      items: { create: [{ productId: prodB.id, quantity: 1, unitPrice: 2500, subtotal: 2500 }] },
    },
  });
  ctx.saleBId = saleB.id;

  // ── Tenant BASIC (sin hasFranchise) ──────────────────────────────────────
  const basicTenant = await prisma.tenant.create({
    data: {
      name: 'Comercio Inicial',
      slug: 'comercio-inicial-test',
      email: 'inicial@test.com',
      isActive: true,
      subscription: {
        create: {
          plan: PLAN_CATALOG.BASIC.enumValue,
          ...basicFeatures,
          isActive: true,
          paymentStatus: 'paid',
          accountStatus: 'ACTIVE',
          isBlocked: false,
        },
      },
    },
  });
  ctx.basicTenantId = basicTenant.id;
  const basicAdmin = await prisma.user.create({
    data: { tenantId: basicTenant.id, name: 'Admin Basic', email: 'admin@basic.com', passwordHash: pwHash, role: 'ADMIN', isActive: true },
  });
  ctx.basicAdminToken = signToken({ userId: basicAdmin.id, tenantId: basicTenant.id, role: 'ADMIN' });

  // Levantar Express en puerto efímero
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  await prisma.$disconnect();
});

// ═══════════════════════════════════════════════════════════════════════════
// 1. TESTS DE SEGURIDAD, AISLAMIENTO MULTI-TENANT, RBAC E INPUTS INVÁLIDOS
// ═══════════════════════════════════════════════════════════════════════════

test('SEG-01: Usuario sin sesión NO puede acceder a endpoints privados ni de admin (401)', async () => {
  const checks = [
    req('GET', '/api/products'),
    req('POST', '/api/sales', { body: { items: [{ productId: ctx.productAId, quantity: 1 }] } }),
    req('GET', '/api/stats/dashboard'),
    req('GET', '/api/caja/current'),
    req('POST', `/api/billing/emit/${ctx.saleBId}`, { body: { invoiceType: 'AFIP_C' } }),
    req('GET', '/api/platform/tenants'),
    req('GET', '/api/realtime/events'),
  ];
  const results = await Promise.all(checks);
  for (const r of results) {
    assert.equal(r.status, 401, `Se esperaba 401 y respondió ${r.status}: ${JSON.stringify(r.data)}`);
  }
});

test('SEG-02: Aislamiento Multi-Tenant — Tenant A NO puede leer, editar ni eliminar recursos de Tenant B', async () => {
  // Intentar pasar tenantId ajeno por query o body -> 403 tenantGuard
  const qBypass = await req('GET', `/api/products?tenantId=${ctx.tenantBId}`, { token: ctx.adminAToken });
  assert.equal(qBypass.status, 403);

  const bBypass = await req('POST', '/api/categories', {
    token: ctx.adminAToken,
    body: { name: 'Hack', tenantId: ctx.tenantBId },
  });
  assert.equal(bBypass.status, 403);

  // Intentar editar o eliminar producto de Tenant B -> 404
  const editProdB = await req('PUT', `/api/products/${ctx.productBId}`, {
    token: ctx.adminAToken,
    body: { name: 'Hackeado', price: 1 },
  });
  assert.equal(editProdB.status, 404);

  const delProdB = await req('DELETE', `/api/products/${ctx.productBId}`, { token: ctx.adminAToken });
  assert.equal(delProdB.status, 404);

  // Confirmar que Producto B sigue intacto en DB
  const prodBInDb = await prisma.product.findUnique({ where: { id: ctx.productBId } });
  assert.equal(prodBInDb?.name, 'Producto Secreto Beta');
  assert.equal(prodBInDb?.deletedAt, null);

  // Intentar anular venta de Tenant B -> 404
  const delSaleB = await req('DELETE', `/api/sales/${ctx.saleBId}`, { token: ctx.adminAToken });
  assert.equal(delSaleB.status, 404);

  // Intentar facturar venta de Tenant B -> 404
  const emitSaleB = await req('POST', `/api/billing/emit/${ctx.saleBId}`, {
    token: ctx.adminAToken,
    body: { invoiceType: 'AFIP_C' },
  });
  assert.equal(emitSaleB.status, 404);

  // Intentar cerrar o mover caja de Tenant B -> 404
  const closeRegB = await req('POST', `/api/caja/${ctx.registerBId}/close`, {
    token: ctx.adminAToken,
    body: { closingAmount: 0 },
  });
  assert.equal(closeRegB.status, 404);

  // Intentar eliminar cliente de Tenant B -> 404
  const delClientB = await req('DELETE', `/api/clients/${ctx.clientBId}`, { token: ctx.adminAToken });
  assert.equal(delClientB.status, 404);
});

test('SEG-03: Rol inferior (EMPLOYEE sin permisos) NO puede ejecutar acciones de admin/dueño ni antifraude (403)', async () => {
  // Endpoints exclusivos de admin/superadmin
  assert.equal(
    (await req('POST', '/api/users', { token: ctx.employeeAToken, body: { name: 'X', email: 'x@a.com', password: 'Password123' } })).status,
    403,
  );
  assert.equal((await req('GET', '/api/stats/dashboard', { token: ctx.employeeAToken })).status, 403);
  assert.equal((await req('GET', '/api/financial/pnl', { token: ctx.employeeAToken })).status, 403);
  assert.equal((await req('POST', '/api/ocr/scan', { token: ctx.employeeAToken, body: { imageBase64: 'abc' } })).status, 403);
  assert.equal((await req('GET', '/api/platform/tenants', { token: ctx.employeeAToken })).status, 403);
  assert.equal((await req('POST', '/api/afip/config', { token: ctx.employeeAToken, body: {} })).status, 403);
  assert.equal((await req('POST', '/api/auth/submit-payment-proof', { token: ctx.employeeAToken, body: {} })).status, 403);

  // Control anti-robo hormiga: EMPLOYEE sin apply_discount no puede aplicar descuento ni customPrice
  const discRes = await req('POST', '/api/sales', {
    token: ctx.employeeAToken,
    body: { items: [{ productId: ctx.productAId, quantity: 1 }], discount: 200, paymentMethod: 'CASH' },
  });
  assert.equal(discRes.status, 403);

  const customPriceRes = await req('POST', '/api/sales', {
    token: ctx.employeeAToken,
    body: { items: [{ productId: ctx.productAId, quantity: 1, customPrice: 1 }], paymentMethod: 'CASH' },
  });
  assert.equal(customPriceRes.status, 403);

  // EMPLOYEE sin void_item no puede anular ventas ni crear devoluciones
  const voidRes = await req('DELETE', `/api/sales/${ctx.saleBId}`, { token: ctx.employeeAToken });
  assert.equal(voidRes.status, 403);

  const retRes = await req('POST', '/api/returns', {
    token: ctx.employeeAToken,
    body: { items: [{ productId: ctx.productAId, quantity: 1, unitPrice: 1000 }] },
  });
  assert.equal(retRes.status, 403);

  // Plan BASIC sin hasFranchise no puede crear franquicia
  const franRes = await req('POST', '/api/franchise/create', {
    token: ctx.basicAdminToken,
    body: { name: 'Franquicia Gratis', slug: 'franquicia-gratis' },
  });
  assert.equal(franRes.status, 403);
});

test('SEG-04: Inputs inválidos y maliciosos son rechazados por el servidor (400)', async () => {
  // Precio negativo
  const negProd = await req('POST', '/api/products', {
    token: ctx.adminAToken,
    body: { name: 'Inválido', price: -50, stock: 1, categoryId: ctx.categoryAId },
  });
  assert.equal(negProd.status, 400);

  // Cantidad en 0 en venta
  const zeroQty = await req('POST', '/api/sales', {
    token: ctx.adminAToken,
    body: { items: [{ productId: ctx.productAId, quantity: 0 }], paymentMethod: 'CASH' },
  });
  assert.equal(zeroQty.status, 400);

  // Descuento mayor al subtotal (intento de total negativo)
  const overDiscount = await req('POST', '/api/sales', {
    token: ctx.adminAToken,
    body: { items: [{ productId: ctx.productAId, quantity: 1 }], discount: 99999, paymentMethod: 'CASH' },
  });
  assert.equal(overDiscount.status, 400);

  // Archivo SVG (Stored XSS) en avatarUrl
  const svgAvatar = `data:image/svg+xml;base64,${Buffer.from('<svg onload=alert(1)></svg>').toString('base64')}`;
  const badAvatar = await req('PATCH', '/api/auth/profile', {
    token: ctx.adminAToken,
    body: { avatarUrl: svgAvatar },
  });
  assert.equal(badAvatar.status, 400);

  // Cambio de email sin contraseña actual (400) o con contraseña incorrecta (400 INVALID_CURRENT_PASSWORD para no disparar logout en el interceptor 401)
  const emailWithoutPass = await req('PATCH', '/api/auth/profile', {
    token: ctx.adminAToken,
    body: { email: 'nuevo@alfa.com' },
  });
  assert.equal(emailWithoutPass.status, 400);

  const emailWrongPass = await req('PATCH', '/api/auth/profile', {
    token: ctx.adminAToken,
    body: { email: 'nuevo@alfa.com', currentPassword: 'WrongPassword!' },
  });
  assert.equal(emailWrongPass.status, 400);
  assert.equal(emailWrongPass.data?.code, 'INVALID_CURRENT_PASSWORD');
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. TESTS DE 5 FLUJOS CRÍTICOS DEL NEGOCIO (PERFIL B: POS + AFIP/ARCA)
// ═══════════════════════════════════════════════════════════════════════════

test('FLUJO-01: Alta de comercio (signup) + Login + Creación de catálogo aislado', async () => {
  const validPngReceipt = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]).toString('base64')}`;
  const signup = await req('POST', '/api/tenants/signup', {
    body: {
      storeName: 'Kiosco Nuevo E2E',
      slug: 'kiosco-nuevo-e2e',
      storeEmail: 'contacto@kioscoe2e.com',
      adminName: 'Dueño E2E',
      adminEmail: 'dueno@kioscoe2e.com',
      adminPassword: 'PasswordSegura123',
      planKey: 'BASIC',
      billingCycle: 'MONTHLY',
      receiptDataUrl: validPngReceipt,
      receiptFileName: 'comprobante.png',
    },
  });
  assert.equal(signup.status, 201, `Signup falló: ${JSON.stringify(signup.data)}`);
  assert.ok(signup.data.token);

  const login = await req('POST', '/api/auth/login', {
    body: { tenantSlug: 'kiosco-nuevo-e2e', email: 'dueno@kioscoe2e.com', password: 'PasswordSegura123' },
  });
  assert.equal(login.status, 200);
  const newToken = login.data.token as string;
  assert.ok(newToken);

  // Verificar que el comercio recién creado arranca limpio (0 productos de otros tenants)
  const list = await req('GET', '/api/products', { token: newToken });
  assert.equal(list.status, 200);
  const products = Array.isArray(list.data) ? list.data : list.data.products;
  assert.equal(products.length, 0);
});

test('FLUJO-02: Apertura de Caja + Venta POS + Stock atómico + Idempotencia + Protección sobreventa', async () => {
  const openRes = await req('POST', '/api/caja/open', {
    token: ctx.adminAToken,
    body: { openingAmount: 10000, notes: 'Turno mañana E2E' },
  });
  assert.equal(openRes.status, 201, `Abrir caja falló: ${JSON.stringify(openRes.data)}`);
  ctx.openRegisterAId = openRes.data.id;

  // Venta de 2 unidades con modificador malicioso negativo (-5000): servidor debe ignorar delta negativo y cobrar 2 * 1000 = 2000
  const ik = 'ik_test_idempotency_0001';
  const saleRes = await req('POST', '/api/sales', {
    token: ctx.adminAToken,
    body: {
      paymentMethod: 'CASH',
      cashRegisterId: ctx.openRegisterAId,
      idempotencyKey: ik,
      items: [
        {
          productId: ctx.productAId,
          quantity: 2,
          selectedModifiers: [{ groupName: 'Extras', optionName: 'Hielo', priceDelta: -5000 }],
        },
      ],
    },
  });
  assert.equal(saleRes.status, 201, `Venta POS falló: ${JSON.stringify(saleRes.data)}`);
  assert.equal(Number(saleRes.data.total), 2000);
  ctx.invoicedSaleId = saleRes.data.id;

  // Verificar stock en DB: 5 - 2 = 3
  const prodAfter = await prisma.product.findUnique({ where: { id: ctx.productAId } });
  assert.equal(Number(prodAfter?.stock), 3);

  // Reintento con misma idempotencyKey -> 200 con misma venta y stock intacto (3)
  const replay = await req('POST', '/api/sales', {
    token: ctx.adminAToken,
    body: {
      paymentMethod: 'CASH',
      cashRegisterId: ctx.openRegisterAId,
      idempotencyKey: ik,
      items: [{ productId: ctx.productAId, quantity: 2 }],
    },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.id, ctx.invoicedSaleId);
  assert.equal(Number((await prisma.product.findUnique({ where: { id: ctx.productAId } }))?.stock), 3);

  // Intento de sobreventa (pedir 10 cuando quedan 3) -> 422
  const overStock = await req('POST', '/api/sales', {
    token: ctx.adminAToken,
    body: {
      paymentMethod: 'CASH',
      items: [{ productId: ctx.productAId, quantity: 10 }],
    },
  });
  assert.equal(overStock.status, 422);
});

test('FLUJO-03: Facturación ARCA/AFIP + Anti-doble CAE (409) + Bloqueo anulación directa + Nota de Crédito', async () => {
  // CUIT inválido en Factura A -> 400
  const badCuit = await req('POST', `/api/billing/emit/${ctx.invoicedSaleId}`, {
    token: ctx.adminAToken,
    body: { invoiceType: 'AFIP_A', recipientDoc: '20-11111111-9', recipientName: 'Fake SA' },
  });
  assert.equal(badCuit.status, 400);

  // Emisión Factura C -> 200 con CAE, qrUrl y estado ISSUED
  const emit1 = await req('POST', `/api/billing/emit/${ctx.invoicedSaleId}`, {
    token: ctx.adminAToken,
    body: { invoiceType: 'AFIP_C' },
  });
  assert.equal(emit1.status, 200, `Emisión AFIP falló: ${JSON.stringify(emit1.data)}`);
  assert.ok(emit1.data.cae);
  assert.ok(emit1.data.newDocument?.qrUrl?.startsWith('https://www.afip.gob.ar/fe/qr/?p='));
  ctx.invoicedDocId = emit1.data.newDocument.id;

  // Intento de doble emisión sobre la misma venta -> 409 Conflict
  const emit2 = await req('POST', `/api/billing/emit/${ctx.invoicedSaleId}`, {
    token: ctx.adminAToken,
    body: { invoiceType: 'AFIP_C' },
  });
  assert.equal(emit2.status, 409);

  // Intento de anular directamente una venta con CAE -> 409 Conflict
  const voidInvoiced = await req('DELETE', `/api/sales/${ctx.invoicedSaleId}`, { token: ctx.adminAToken });
  assert.equal(voidInvoiced.status, 409);

  // Emitir Nota de Crédito C sobre el comprobante emitido -> 200/201
  const ncRes = await req('POST', `/api/billing/credit-note/${ctx.invoicedDocId}`, {
    token: ctx.adminAToken,
    body: { reason: 'Error de prueba E2E' },
  });
  assert.ok(ncRes.status === 200 || ncRes.status === 201, `Nota de Crédito falló: ${JSON.stringify(ncRes.data)}`);
  const ncDoc = ncRes.data.creditNote ?? ncRes.data.newDocument ?? ncRes.data.document;
  assert.equal(ncDoc?.docType, 'NC_C');
});

test('FLUJO-04: Devoluciones + Egreso en Caja + Anulación sin CAE + KPIs/P&L excluyen ventas anuladas', async () => {
  // Crear venta en efectivo de 2 unidades ($2000) -> stock baja 3 -> 1
  const sale2 = await req('POST', '/api/sales', {
    token: ctx.adminAToken,
    body: {
      paymentMethod: 'CASH',
      cashRegisterId: ctx.openRegisterAId,
      items: [{ productId: ctx.productAId, quantity: 2 }],
    },
  });
  assert.equal(sale2.status, 201);
  ctx.returnableSaleId = sale2.data.id;

  // Devolver 1 unidad (pese a enviar unitPrice manipulado 99999, servidor usa $1000 de SaleItem)
  const ret1 = await req('POST', '/api/returns', {
    token: ctx.adminAToken,
    body: {
      saleId: ctx.returnableSaleId,
      reason: 'DEFECTIVE',
      items: [{ productId: ctx.productAId, quantity: 1, unitPrice: 99999 }],
    },
  });
  assert.equal(ret1.status, 201, `Devolución falló: ${JSON.stringify(ret1.data)}`);
  assert.equal(Number(ret1.data.refundAmount), 1000);

  // Stock debe volver a 2 (1 + 1 devuelta)
  assert.equal(Number((await prisma.product.findUnique({ where: { id: ctx.productAId } }))?.stock), 2);

  // Intentar devolver 2 unidades más (excede el saldo devolvible de 1) -> 400
  const retOver = await req('POST', '/api/returns', {
    token: ctx.adminAToken,
    body: {
      saleId: ctx.returnableSaleId,
      reason: 'OTHER',
      items: [{ productId: ctx.productAId, quantity: 2, unitPrice: 1000 }],
    },
  });
  assert.equal(retOver.status, 400);

  // Crear 3ra venta ($1000) y anularla (sin CAE) -> stock se repone y NO debe sumar en Dashboard ni P&L
  const sale3 = await req('POST', '/api/sales', {
    token: ctx.adminAToken,
    body: {
      paymentMethod: 'CASH',
      cashRegisterId: ctx.openRegisterAId,
      items: [{ productId: ctx.productAId, quantity: 1 }],
    },
  });
  assert.equal(sale3.status, 201);

  const void3 = await req('DELETE', `/api/sales/${sale3.data.id}`, { token: ctx.adminAToken });
  assert.equal(void3.status, 200);

  // Ventas activas del día = sale1 ($2000) + sale2 ($2000) = $4000 (sale3 anulada excluida)
  const dash = await req('GET', '/api/stats/dashboard', { token: ctx.adminAToken });
  assert.equal(dash.status, 200);
  assert.equal(dash.data.todayCount, 2);
  assert.equal(dash.data.todayRevenue, 4000);

  const pnl = await req('GET', '/api/financial/pnl?months=1', { token: ctx.adminAToken });
  assert.equal(pnl.status, 200);
  assert.equal(pnl.data.totals.sales, 4000);
});

test('FLUJO-05: Cierre/Arqueo de Caja + Bloqueo en caja cerrada + Pedido Público Carta QR server-side', async () => {
  // Ingreso manual en caja de +$500
  const movIn = await req('POST', `/api/caja/${ctx.openRegisterAId}/movement`, {
    token: ctx.adminAToken,
    body: { type: 'IN', amount: 500, description: 'Cambio inicial extra' },
  });
  assert.equal(movIn.status, 201);

  // Arqueo esperado: opening ($10000) + ventas efectivo activas ($4000) + movIn ($500) - devolución efectivo ($1000) = $13500
  const closeRes = await req('POST', `/api/caja/${ctx.openRegisterAId}/close`, {
    token: ctx.adminAToken,
    body: { closingAmount: 13400, notes: 'Cierre turno E2E' },
  });
  assert.equal(closeRes.status, 200, `Cierre de caja falló: ${JSON.stringify(closeRes.data)}`);
  assert.equal(Number(closeRes.data.expectedAmount), 13500);
  assert.equal(Number(closeRes.data.difference), -100);

  // Bloqueo: no se puede anular una venta perteneciente a una caja ya CLOSED -> 409
  const voidClosed = await req('DELETE', `/api/sales/${ctx.returnableSaleId}`, { token: ctx.adminAToken });
  assert.equal(voidClosed.status, 409);

  // Pedido público Carta QR con priceDelta malicioso negativo y shippingQuotePrice = 0
  const pubOrder = await req('POST', `/api/menu/public/${ctx.tenantASlug}/orders`, {
    body: {
      orderType: 'DELIVERY',
      customerName: 'Comprador Test',
      customerPhone: '1155667788',
      deliveryAddress: 'Av. Corrientes 1234',
      shippingCarrier: 'FakeCarrier',
      shippingQuotePrice: 0,
      items: [
        {
          productId: ctx.menuProductAId,
          quantity: 1,
          selectedModifiers: [
            { groupName: 'Adicionales', optionName: 'Cheddar Extra', priceDelta: -9999 },
          ],
        },
      ],
    },
  });
  assert.equal(pubOrder.status, 201, `Pedido público falló: ${JSON.stringify(pubOrder.data)}`);
  // Precio esperado: $4500 (hamburguesa) + $500 (Cheddar Extra real de DB) + $500 (fixedFee de DB) = $5500
  assert.equal(Number(pubOrder.data.total), 5500);
  assert.equal(String(pubOrder.data.claimToken).length, 64); // 256 bits hex
});

test('SEC-IDOR: Cuentas Corrientes bloquea creación y cargos cross-tenant', async () => {
  const clientB = await prisma.client.create({
    data: { tenantId: ctx.tenantBId, name: 'Cliente Secreto Tenant B', phone: '1199887766' },
  });

  // Admin de Tenant A intenta crear cuenta corriente con clientId de Tenant B -> 404
  const idorCreate = await req('POST', '/api/credit-accounts', {
    token: ctx.adminAToken,
    body: { clientId: clientB.id, limit: 50000 },
  });
  assert.equal(idorCreate.status, 404, `IDOR credit-accounts no bloqueado: ${JSON.stringify(idorCreate.data)}`);

  // Verificar que no se creó ninguna cuenta en DB para ese cliente
  const leaked = await prisma.creditAccount.findUnique({ where: { clientId: clientB.id } });
  assert.equal(leaked, null);
});

test('FLUJO-06: Pagos mixtos (SalePayment CASH + CREDIT_ACCOUNT) + saldo en Cuenta Corriente', async () => {
  const clientA = await prisma.client.create({
    data: { tenantId: ctx.tenantAId, name: 'Cliente Cta Cte E2E', phone: '1122334455' },
  });
  const accRes = await req('POST', '/api/credit-accounts', {
    token: ctx.adminAToken,
    body: { clientId: clientA.id, limit: 50000 },
  });
  assert.equal(accRes.status, 201, `Crear cta cte falló: ${JSON.stringify(accRes.data)}`);

  // Reponer 2 unidades de stock para la venta mixta
  await prisma.product.update({ where: { id: ctx.productAId }, data: { stock: 5 } });

  const mixedSale = await req('POST', '/api/sales', {
    token: ctx.adminAToken,
    body: {
      clientId: clientA.id,
      paymentMethod: 'CASH',
      payments: [
        { method: 'CASH', amount: 400 },
        { method: 'CREDIT_ACCOUNT', amount: 600 },
      ],
      items: [{ productId: ctx.productAId, quantity: 1 }],
    },
  });
  assert.equal(mixedSale.status, 201, `Venta mixta falló: ${JSON.stringify(mixedSale.data)}`);
  assert.equal(Number(mixedSale.data.total), 1000);

  const payments = await prisma.salePayment.findMany({ where: { saleId: mixedSale.data.id } });
  assert.equal(payments.length, 2);

  const accAfter = await prisma.creditAccount.findUnique({ where: { clientId: clientA.id } });
  assert.equal(Number(accAfter?.balance), 600);
});

test('FLUJO-07: Compras con lotes + descuento automático FEFO (vence primero, sale primero)', async () => {
  const supplier = await prisma.supplier.create({
    data: { tenantId: ctx.tenantAId, name: 'Distribuidora FEFO E2E' },
  });
  const prodFefo = await prisma.product.create({
    data: {
      tenantId: ctx.tenantAId,
      name: 'Leche Entera FEFO',
      sku: 'FEFO-001',
      price: 1500,
      costPrice: 900,
      stock: 0,
      isActive: true,
    },
  });

  const soonDate = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const laterDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // Primero ingresa el lote que vence MÁS TARDE (qty 5)
  const pLater = await req('POST', '/api/purchases', {
    token: ctx.adminAToken,
    body: {
      supplierId: supplier.id,
      items: [{ productId: prodFefo.id, quantity: 5, unitCost: 900, lotNumber: 'LOTE-LARGO', expiryDate: laterDate }],
    },
  });
  assert.equal(pLater.status, 201, `Compra lote largo falló: ${JSON.stringify(pLater.data)}`);

  // Luego ingresa el lote que vence PRONTO (qty 2)
  const pSoon = await req('POST', '/api/purchases', {
    token: ctx.adminAToken,
    body: {
      supplierId: supplier.id,
      items: [{ productId: prodFefo.id, quantity: 2, unitCost: 950, lotNumber: 'LOTE-CORTO', expiryDate: soonDate }],
    },
  });
  assert.equal(pSoon.status, 201, `Compra lote corto falló: ${JSON.stringify(pSoon.data)}`);

  // Venta de 3 unidades -> debe agotar LOTE-CORTO (2 -> 0) y descontar 1 de LOTE-LARGO (5 -> 4)
  const fefoSale = await req('POST', '/api/sales', {
    token: ctx.adminAToken,
    body: {
      paymentMethod: 'CASH',
      items: [{ productId: prodFefo.id, quantity: 3 }],
    },
  });
  assert.equal(fefoSale.status, 201, `Venta FEFO falló: ${JSON.stringify(fefoSale.data)}`);

  const lots = await prisma.purchaseItem.findMany({
    where: { productId: prodFefo.id },
    orderBy: { expiryDate: 'asc' },
  });
  assert.equal(lots.length, 2);
  assert.equal(lots[0].lotNumber, 'LOTE-CORTO');
  assert.equal(Number(lots[0].remainingQuantity), 0);
  assert.equal(lots[1].lotNumber, 'LOTE-LARGO');
  assert.equal(Number(lots[1].remainingQuantity), 4);
});

test('FLUJO-08: Lista de Precios sobre Costo (baseSource: COST) + Rutas de Reparto', async () => {
  const plRes = await req('POST', '/api/price-lists', {
    token: ctx.adminAToken,
    body: {
      name: 'Mayorista sobre Costo',
      type: 'PERCENTAGE',
      adjustmentPct: 35,
      baseSource: 'COST',
    },
  });
  assert.equal(plRes.status, 201, `Crear lista de precios falló: ${JSON.stringify(plRes.data)}`);
  assert.equal(plRes.data.baseSource, 'COST');

  const routeRes = await req('POST', '/api/routes', {
    token: ctx.adminAToken,
    body: {
      name: 'Reparto Zona Norte E2E',
      priceListId: plRes.data.id,
      priceListName: plRes.data.name,
      stops: [
        {
          stopType: 'DELIVERY',
          label: 'Kiosco Central',
          address: 'Av. Santa Fe 2100, CABA',
          amountToCollect: 4500,
        },
      ],
    },
  });
  assert.equal(routeRes.status, 201, `Crear ruta falló: ${JSON.stringify(routeRes.data)}`);
  assert.equal(routeRes.data.stops.length, 1);

  const stopId = routeRes.data.stops[0].id as string;
  const completeRes = await req('PATCH', `/api/routes/${routeRes.data.id}/stops/${stopId}`, {
    token: ctx.adminAToken,
    body: { status: 'COMPLETED' },
  });
  assert.equal(completeRes.status, 200, `Completar parada falló: ${JSON.stringify(completeRes.data)}`);
  assert.equal(completeRes.data.status, 'COMPLETED');
});
