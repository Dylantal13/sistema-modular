const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const BASE = 'http://localhost:3001';
const OUTPUT = path.join(__dirname, 'pdfs');
fs.mkdirSync(OUTPUT, { recursive: true });

const COLORS = {
  navy: '#0B1121', gold: '#D4AF37', ivory: '#F5F0E8', 'ivory-muted': '#8B9DB5',
};

async function login(page, tenantSlug) {
  // Get token via API directly (more reliable than UI form)
  const res = await fetch('http://localhost:4000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@pescadelsur.com', password: 'Admin1234!', tenantSlug }),
  });
  const data = await res.json();
  if (!data.token) throw new Error('Login failed: ' + JSON.stringify(data));

  // Set cookie and localStorage before navigating
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
  await page.evaluate((token) => {
    localStorage.setItem('auth_token', token);
    document.cookie = 'auth_token=' + token + '; path=/; max-age=' + (8 * 60 * 60) + '; SameSite=Lax';
  }, data.token);

  // Navigate to dashboard - middleware will see the auth cookie and allow access
  await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle2', timeout: 20000 });
  await new Promise(r => setTimeout(r, 2000));
  console.log(`   Logged in as: ${data.user.name} (${data.tenant.name})`);
}

async function screenshot(page, pagePath) {
  try {
    await page.goto(`${BASE}${pagePath}`, { waitUntil: 'networkidle2', timeout: 20000 });
    await new Promise(r => setTimeout(r, 1200));
    const buf = await page.screenshot({ type: 'png', fullPage: false });
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch (e) {
    console.log(`   ⚠️  Error: ${pagePath}`);
    return '';
  }
}

(async () => {
  console.log('📸 Iniciando generación de PDFs...\n');
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  await page.setDefaultNavigationTimeout(25000);
  await page.setViewport({ width: 1440, height: 900 });

  console.log('1/4 Iniciando sesión...');
  await login(page, 'pesca-del-sur');

  const shots = {};
  const pages = [
    ['/dashboard', 'Dashboard principal'],
    ['/pos', 'Punto de Venta'],
    ['/inventory', 'Inventario'],
    ['/ventas', 'Historial de Ventas'],
    ['/caja', 'Control de Caja'],
    ['/clientes', 'Clientes CRM'],
    ['/cuenta-corriente', 'Cuenta Corriente'],
    ['/cotizaciones', 'Cotizaciones'],
    ['/billing', 'Facturación'],
    ['/proveedores', 'Proveedores'],
    ['/compras', 'Compras'],
    ['/gastos', 'Gastos'],
    ['/devoluciones', 'Devoluciones'],
    ['/turnos', 'Turnos'],
    ['/stats', 'Estadísticas'],
    ['/financiero', 'Reportes Financieros'],
    ['/pedidos-auto', 'Pedidos Automáticos'],
    ['/notificaciones', 'Notificaciones'],
    ['/pagos', 'Cobranzas'],
    ['/ecommerce', 'E-commerce'],
    ['/live', 'Panel en Vivo'],
  ];

  let i = 0;
  for (const [p, name] of pages) {
    i++;
    console.log(`   📷 ${i}/${pages.length} ${name} (${p})`);
    try {
      shots[p] = await screenshot(page, p);
    } catch (e) {
      console.log(`   ⚠️  No se pudo capturar: ${name}`);
      shots[p] = '';
    }
  }

  console.log('\n2/4 Cerrando sesión tenant...');
  await page.goto(`${BASE}/login`);

  console.log('3/4 Generando PDFs...');

  // ============================================================
  // DOCUMENTO 1: Manual de Usuario
  // ============================================================
  const img = (k) => shots[k] ? `<img src="${shots[k]}" style="max-width:100%;border-radius:8px;border:1px solid #D4AF3720;margin:8px 0" />` : '';

  const manualHTML = `<!DOCTYPE html><html><head><meta charset="UTF-8">
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:'Inter',system-ui,sans-serif;color:#F5F0E8;background:#0B1121;line-height:1.5;font-size:12px}
  .cover{page-break-after:always;display:flex;flex-direction:column;justify-content:center;align-items:center;height:100vh;text-align:center;background:linear-gradient(135deg,#0B1121,#1a2a4a)}
  .cover h1{font-size:28px;color:#D4AF37;margin-bottom:8px}
  .cover h2{font-size:16px;color:#8B9DB5;font-weight:400}
  .cover p{font-size:11px;color:#8B9DB5;margin-top:24px}
  .page{page-break-after:always;padding:48px 56px;max-width:900px;margin:0 auto}
  h1{font-size:22px;color:#D4AF37;margin-bottom:6px;border-bottom:2px solid #D4AF3720;padding-bottom:6px}
  h2{font-size:15px;color:#D4AF37;margin:16px 0 8px}
  h3{font-size:13px;color:#8B9DB5;margin:10px 0 6px}
  p,li{font-size:11px;color:#c0c8d4;margin-bottom:6px}
  ul{padding-left:16px;margin-bottom:8px}
  .tip{background:#D4AF3710;border-left:3px solid #D4AF37;padding:8px 12px;margin:10px 0;font-size:11px;border-radius:0 6px 6px 0}
  .box{background:#ffffff05;border:1px solid #D4AF3715;border-radius:8px;padding:12px 16px;margin:12px 0}
  table{width:100%;border-collapse:collapse;margin:10px 0;font-size:10px}
  th{text-align:left;color:#8B9DB5;padding:6px 8px;border-bottom:1px solid #D4AF3715;font-size:10px}
  td{color:#c0c8d4;padding:6px 8px;border-bottom:1px solid #D4AF3710}
  .role{display:inline-block;padding:2px 8px;border-radius:4px;font-size:9px;font-weight:600}
  .role-admin{background:#D4AF3720;color:#D4AF37}
  .role-employee{background:#3b82f620;color:#60a5fa}
  .steps{counter-reset:step;list-style:none;padding:0}
  .steps li{counter-increment:step;padding-left:28px;position:relative;margin-bottom:8px}
  .steps li::before{content:counter(step);position:absolute;left:0;top:0;width:20px;height:20px;background:#D4AF37;color:#0B1121;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700}
  .toc a{color:#D4AF37;text-decoration:none;font-size:11px}
  .toc ul{list-style:none;padding:0}
  .toc li{margin:3px 0}
</style></head><body>
<div class="cover">
  <h1>Sistema Modular</h1>
  <h2>Manual de Usuario</h2>
  <p>Guía práctica para el uso diario del sistema<br>Versión 1.0 — Junio 2026</p>
</div>

<div class="page">
  <h1>Índice</h1>
  <div class="toc">
    <ol>
      <li>Primeros Pasos</li>
      <li>Dashboard</li>
      <li>Punto de Venta</li>
      <li>Clientes (CRM)</li>
      <li>Cuenta Corriente</li>
      <li>Inventario</li>
      <li>Control de Caja</li>
      <li>Historial de Ventas</li>
      <li>Cotizaciones</li>
      <li>Facturación</li>
      <li>Proveedores y Compras</li>
      <li>Gastos Operativos</li>
      <li>Devoluciones</li>
      <li>Turnos / Agenda</li>
      <li>Estadísticas y Reportes</li>
      <li>Reportes Financieros</li>
      <li>Pedidos Automáticos</li>
      <li>Notificaciones</li>
      <li>Cobranzas</li>
      <li>Panel en Vivo</li>
      <li>Configuración</li>
    </ol>
  </div>
</div>

<!-- 1. Primeros Pasos -->
<div class="page">
  <h1>1. Primeros Pasos</h1>
  <p>Para ingresar al sistema, dirigite a la URL proporcionada por tu administrador. Ingresá tu email, contraseña y el <strong>código de comercio</strong> (slug) que te asignaron.</p>
  <div class="box">
    <h3>Credenciales de ejemplo</h3>
    <table><tr><th>Código</th><td>pesca-del-sur</td></tr>
    <tr><th>Email Admin</th><td>admin@pescadelsur.com</td></tr>
    <tr><th>Contraseña</th><td>Admin1234!</td></tr></table>
  </div>
  <h2>Roles de Usuario</h2>
  <p><span class="role role-admin">ADMIN</span> Acceso completo: usuarios, inventario, reportes, facturación, configuración.</p>
  <p><span class="role role-employee">EMPLEADO</span> Operaciones diarias: POS, ventas, caja, cotizaciones, turnos.</p>
  <h2>Login con PIN</h2>
  <p>Los empleados pueden acceder rápidamente con un PIN de 4 dígitos (el administrador se los asigna). Ideal para acceso rápido al POS.</p>
  <div class="tip">Siempre cerrá sesión al terminar tu turno, especialmente en computadoras compartidas.</div>
</div>

<!-- 2. Dashboard -->
<div class="page">
  <h1>2. Dashboard</h1>
  <p>Al ingresar, ves el panel principal con indicadores clave de tu negocio.</p>
  <h3>¿Qué muestra?</h3>
  <ul>
    <li><strong>Ventas de hoy:</strong> transacciones y monto total del día</li>
    <li><strong>Usuarios activos:</strong> empleados registrados</li>
    <li><strong>Productos:</strong> total en inventario</li>
    <li><strong>Gráfico de ventas:</strong> últimos 7 días</li>
    <li><strong>Accesos rápidos:</strong> a los módulos que tenés habilitados</li>
  </ul>
  ${img('/dashboard')}
  <div class="tip">El dashboard se actualiza con datos reales. Cada indicador es clickable para ver más detalle.</div>
</div>

<!-- 3. POS -->
<div class="page">
  <h1>3. Punto de Venta (POS)</h1>
  <p>El módulo principal para cobrar. Diseñado para ser rápido.</p>
  <h3>¿Cómo hacer una venta?</h3>
  <ol class="steps">
    <li>Buscá el producto por nombre o SKU en la barra de búsqueda</li>
    <li>Click en el producto para agregarlo al carrito</li>
    <li>Ajustá la cantidad si es necesario</li>
    <li>Elegí método de pago: Efectivo, Tarjeta o Transferencia</li>
    <li>Aplicá descuento si corresponde</li>
    <li>Click en <strong>Finalizar Venta</strong></li>
  </ol>
  ${img('/pos')}
  <h3>Escáner de código de barras</h3>
  <p>Si tenés lector, escaneá el producto y se agrega automáticamente. También funciona con la cámara del celular.</p>
  <div class="tip">El stock se descuenta automáticamente al finalizar la venta. Si un producto se agota, aparece marcado en rojo.</div>
</div>

<!-- 4. Clientes -->
<div class="page">
  <h1>4. Clientes (CRM)</h1>
  <p>Registro centralizado de todos tus clientes.</p>
  <h3>¿Qué podés hacer?</h3>
  <ul>
    <li>Crear, editar y buscar clientes</li>
    <li>Ver historial de compras de cada cliente</li>
    <li>Ver cotizaciones asociadas</li>
    <li>Ver saldo de cuenta corriente</li>
    <li>Agregar notas, tags y datos de contacto</li>
  </ul>
  ${img('/clientes')}
  <div class="tip">Usá los tags para segmentar clientes (ej: "mayorista", "VIP", "moroso").</div>
</div>

<!-- 5. Cuenta Corriente -->
<div class="page">
  <h1>5. Cuenta Corriente</h1>
  <p>Permití que tus clientes compren a crédito con control de saldo y límite.</p>
  <h3>Flujo de trabajo</h3>
  <ol class="steps">
    <li>Creá una cuenta corriente para el cliente</li>
    <li>Establecé un límite de crédito</li>
    <li>Al vender, seleccioná "Vender a crédito" (genera un cargo)</li>
    <li>Cuando el cliente pague, registrá el pago (reduce el saldo)</li>
  </ol>
  ${img('/cuenta-corriente')}
  <h3>Panel de control</h3>
  <p>Ves todas las cuentas activas, saldo de cada una, barra de uso del límite y últimos movimientos.</p>
  <div class="tip">Si el cliente se pasa del límite, el sistema bloquea nuevas ventas a crédito. Ideal para controlar morosidad.</div>
</div>

<!-- 6. Inventario -->
<div class="page">
  <h1>6. Inventario</h1>
  <p>Gestión completa de productos: stock, precios, categorías, importación y exportación.</p>
  <h3>Operaciones principales</h3>
  <ul>
    <li><strong>Crear producto:</strong> nombre, SKU, código de barras, precio, costo, stock, stock mínimo, categoría</li>
    <li><strong>Editar en lote:</strong> aumentar o disminuir precios por porcentaje, por categoría</li>
    <li><strong>Importar:</strong> cargar productos desde Excel (.xlsx)</li>
    <li><strong>Exportar:</strong> descargar inventario como CSV</li>
    <li><strong>Buscar y filtrar:</strong> por nombre, categoría, stock bajo</li>
  </ul>
  ${img('/inventory')}
  <div class="tip">Configurá el <strong>stock mínimo</strong> en cada producto. El sistema te avisa cuando el stock cae por debajo.</div>
</div>

<!-- 7. Caja -->
<div class="page">
  <h1>7. Control de Caja</h1>
  <p>Llevá el control de cada turno: apertura, movimientos y cierre con arqueo.</p>
  <h3>Ciclo de caja</h3>
  <ol class="steps">
    <li><strong>Abrir caja:</strong> ingresá el monto inicial en efectivo</li>
    <li><strong>Durante el turno:</strong> cada venta en efectivo se suma automáticamente. Podés registrar movimientos manuales (ingreso o retiro de dinero)</li>
    <li><strong>Cerrar caja:</strong> el sistema calcula lo esperado. Ingresá el monto real contado y ves la diferencia</li>
  </ol>
  ${img('/caja')}
  <p>Historial completo de todos los cierres con fecha, monto, diferencia y responsable.</p>
  <div class="tip">La diferencia muestra si sobra o falta dinero. Diferencias grandes pueden indicar errores o necesidad de capacitar al personal.</div>
</div>

<!-- 8. Ventas -->
<div class="page">
  <h1>8. Historial de Ventas</h1>
  <p>Consultá todas las ventas realizadas con filtros por fecha, método de pago y empleado.</p>
  ${img('/ventas')}
  <p>Cada venta muestra: monto total, descuento aplicado, método de pago, empleado que la realizó, y si fue facturada.</p>
</div>

<!-- 9. Cotizaciones -->
<div class="page">
  <h1>9. Cotizaciones</h1>
  <p>Creá presupuestos para clientes y hacé seguimiento hasta que se conviertan en venta.</p>
  <h3>Estados</h3>
  <table><tr><th>Borrador</th><td>Estás armando el presupuesto</td></tr>
  <tr><th>Enviado</th><td>Ya lo mandaste al cliente</td></tr>
  <tr><th>Aceptado</th><td>El cliente confirmó</td></tr>
  <tr><th>Rechazado</th><td>No se concretó</td></tr></table>
  ${img('/cotizaciones')}
  <div class="tip">Cuando un presupuesto se acepta, podés convertirlo a venta con un clic.</div>
</div>

<!-- 10. Facturación -->
<div class="page">
  <h1>10. Facturación (AFIP/ARCA)</h1>
  <p>Emití comprobantes electrónicos oficiales para Argentina.</p>
  <h3>Tipos de comprobante</h3>
  <ul>
    <li><strong>Remito:</strong> comprobante de entrega, no fiscal</li>
    <li><strong>Factura Manual:</strong> comprobante interno</li>
    <li><strong>Factura B:</strong> electrónica para responsables inscriptos</li>
    <li><strong>Factura C:</strong> electrónica para monotributistas</li>
  </ul>
  ${img('/billing')}
  <div class="tip">Para factura electrónica necesitás configurar las credenciales AFIP en Settings. Si no las tenés, el sistema usa modo simulación.</div>
</div>

<!-- 11. Proveedores y Compras -->
<div class="page">
  <h1>11. Proveedores y Compras</h1>
  <h2>Proveedores</h2>
  <p>Registrá tus proveedores con datos de contacto. El sistema muestra el total comprado a cada uno en el año.</p>
  ${img('/proveedores')}
  <h2>Órdenes de Compra</h2>
  <p>Creá órdenes con múltiples productos. Al recibir la mercadería, el stock se actualiza automáticamente y se actualiza el costo de los productos.</p>
  ${img('/compras')}
</div>

<!-- 12. Gastos -->
<div class="page">
  <h1>12. Gastos Operativos</h1>
  <p>Registrá todos los gastos del negocio por categoría.</p>
  <h3>Categorías</h3>
  <p>Alquiler, Servicios, Sueldos, Insumos, Mantenimiento, Marketing, Otros</p>
  <h3>¿Qué ves?</h3>
  <ul><li>Listado de gastos con filtro por fecha</li><li>Total por período</li><li>Gráfico de torta por categoría</li></ul>
  ${img('/gastos')}
  <div class="tip">Registrar todos los gastos es clave para que los reportes financieros muestren la ganancia real.</div>
</div>

<!-- 13. Devoluciones -->
<div class="page">
  <h1>13. Devoluciones</h1>
  <p>Registrá productos devueltos por clientes. El stock se repone automáticamente.</p>
  <h3>Razones</h3>
  <p>Defectuoso, Producto incorrecto, Cambio de cliente, Otro</p>
  <p>Cada devolución tiene un monto de reintegro calculado automáticamente.</p>
  ${img('/devoluciones')}
</div>

<!-- 14. Turnos -->
<div class="page">
  <h1>14. Turnos / Agenda</h1>
  <p>Gestioná turnos para negocios con atención programada.</p>
  <h3>Flujo</h3>
  <ol class="steps">
    <li>Creá los servicios que ofrecés (nombre, duración, precio, color)</li>
    <li>Creá turnos asignando cliente, servicio, empleado y horario</li>
    <li>Confirmá, completá o cancelá turnos</li>
    <li>Vista de agenda semanal con código de colores</li>
  </ol>
  ${img('/turnos')}
  <div class="tip">Ideal para peluquerías, talleres, consultorios, estudios y cualquier negocio que maneje turnos.</div>
</div>

<!-- 15. Estadísticas y 16. Financiero -->
<div class="page">
  <h1>15. Estadísticas y Reportes</h1>
  <p>Dashboard con los indicadores principales: ventas del día, del mes, producto más vendido, ranking de empleados, productos sin venta, tendencias de ventas vs compras.</p>
  ${img('/stats')}
  <h1>16. Reportes Financieros</h1>
  <h3>Ganancias y Pérdidas (P&L)</h3>
  <p>Ventas - Compras - Gastos = Ganancia neta, mes a mes.</p>
  <h3>Márgenes por producto</h3>
  <p>Cuánto ganás por cada producto vendido (precio - costo).</p>
  <h3>Flujo de caja</h3>
  <p>Entradas vs salidas de dinero mensuales.</p>
  ${img('/financiero')}
  <div class="tip">Estos reportes son para el dueño. Mostralos en reuniones mensuales para tomar decisiones.</div>
</div>

<!-- 17. Pedidos Automáticos -->
<div class="page">
  <h1>17. Pedidos Automáticos</h1>
  <p>El sistema detecta productos bajo el stock mínimo y sugiere cuánto comprar basado en el consumo diario promedio de los últimos 30 días.</p>
  ${img('/pedidos-auto')}
  <p>Seleccioná los productos, elegí el proveedor y generá la orden de compra con un solo clic.</p>
  <div class="tip">Ahorra horas del encargado de compras cada semana. "El sistema te dice qué y cuánto pedir."</div>
</div>

<!-- 18, 19, 20 -->
<div class="page">
  <h1>18. Notificaciones</h1>
  <p>Configurá alertas automáticas: stock bajo, pagos vencidos, resumen diario por email. El sistema te avisa antes de que sea un problema.</p>
  ${img('/notificaciones')}

  <h1>19. Cobranzas (MercadoPago)</h1>
  <p>Generá links de pago para enviar a clientes. Ideal para cobrar deudas de cuenta corriente o vender a distancia.</p>
  ${img('/pagos')}

  <h1>20. Panel en Vivo</h1>
  <p>Dashboard que se actualiza solo cada 10 segundos. Mostralo en una pantalla en la oficina: ventas del día, caja abierta, stock bajo, últimas transacciones.</p>
  ${img('/live')}
</div>

<!-- 21. Configuración -->
<div class="page">
  <h1>21. Configuración</h1>
  <p>Desde el menú de Configuración podés:</p>
  <ul>
    <li>Cambiar tu contraseña</li>
    <li>Ver tu plan actual y módulos activos</li>
    <li>Configurar AFIP/ARCA: CUIT, punto de venta, certificados</li>
    <li>Gestionar empleados (ADMIN): crear, editar, asignar PIN, desactivar</li>
    <li>Ver auditoría (ADMIN): registro de todas las acciones en el sistema</li>
  </ul>
  <h2>Integración E-commerce</h2>
  <p>Conectá tu catálogo con Tiendanube o Mercado Libre. Sincronizá productos y stock automáticamente.</p>
  ${img('/ecommerce')}
  <div class="tip">El módulo de empleados permite que cada vendedor tenga su propio PIN de 4 dígitos para acceso rápido al POS.</div>
</div>

</body></html>`;

  // ============================================================
  // DOCUMENTO 2: Catálogo de Módulos
  // ============================================================
  const catalogHTML = `<!DOCTYPE html><html><head><meta charset="UTF-8">
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:'Inter',system-ui,sans-serif;color:#F5F0E8;background:#0B1121;line-height:1.55;font-size:11px}
  .cover{page-break-after:always;display:flex;flex-direction:column;justify-content:center;align-items:center;height:100vh;text-align:center;background:linear-gradient(135deg,#0B1121,#1a2a4a)}
  .cover h1{font-size:28px;color:#D4AF37;margin-bottom:8px}
  .cover h2{font-size:15px;color:#8B9DB5;font-weight:400}
  .page{page-break-after:always;padding:36px 48px;max-width:850px;margin:0 auto}
  h1{font-size:20px;color:#D4AF37;margin-bottom:6px;border-bottom:2px solid #D4AF3720;padding-bottom:4px}
  h2{font-size:14px;color:#D4AF37;margin:8px 0 4px}
  h3{font-size:12px;color:#8B9DB5;margin:6px 0 4px}
  p,li{font-size:10px;color:#c0c8d4;margin-bottom:4px}
  ul{padding-left:14px;margin-bottom:4px}
  .module{background:#ffffff05;border:1px solid #D4AF3715;border-radius:10px;padding:20px 24px;margin:16px 0;page-break-inside:avoid}
  .module-header{display:flex;align-items:center;gap:12px;margin-bottom:12px}
  .module-icon{width:40px;height:40px;background:#D4AF3715;border:1px solid #D4AF3730;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:18px}
  .module-title{font-size:15px;color:#D4AF37;font-weight:700}
  .module-subtitle{font-size:10px;color:#8B9DB5}
  .module-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .module-card{background:#ffffff03;border:1px solid #D4AF3708;border-radius:8px;padding:12px}
  .module-card h4{font-size:10px;color:#D4AF37;margin-bottom:4px;text-transform:uppercase;letter-spacing:.5px}
  .module-card p{font-size:9px;color:#8B9DB5}
  .benefit{background:#D4AF3710;border-left:3px solid #D4AF37;padding:8px 12px;margin:10px 0;font-size:10px;border-radius:0 6px 6px 0}
  .benefit strong{color:#D4AF37}
  .price-tag{display:inline-block;background:#D4AF3720;color:#D4AF37;padding:4px 10px;border-radius:6px;font-size:12px;font-weight:700;border:1px solid #D4AF3730}
  .toc{columns:2;column-gap:20px}
  .toc div{break-inside:avoid;margin-bottom:8px}
  .toc h4{color:#D4AF37;font-size:11px;margin-bottom:4px}
  .toc p{font-size:9px;color:#8B9DB5}
</style></head><body>
<div class="cover">
  <h1>Sistema Modular</h1>
  <h2>Catálogo de Módulos</h2>
  <p>Todas las funcionalidades disponibles<br>para potenciar tu comercio<br><br><span class="price-tag">Desde $0/mes — Plan Free</span></p>
</div>

<div class="page">
  <h1>Nuestros Módulos</h1>
  <p style="margin-bottom:16px">Sistema Modular es una plataforma SaaS multi-tenant para comercios argentinos. Elegí los módulos que necesitás y pagá solo por lo que usás.</p>
  <div class="toc">
    <div><h4>🧾 Operaciones</h4><p>POS, Ventas, Caja, Cotizaciones, Devoluciones, Turnos</p></div>
    <div><h4>📦 Inventario</h4><p>Productos, Categorías, Escáner de Barras</p></div>
    <div><h4>👥 Clientes</h4><p>CRM, Cuenta Corriente, Cobranzas</p></div>
    <div><h4>📊 Inteligencia</h4><p>Estadísticas, Reportes Financieros, Panel en Vivo</p></div>
    <div><h4>📄 Documentación</h4><p>Facturación AFIP, Cotizaciones</p></div>
    <div><h4>🏭 Proveedores</h4><p>Proveedores, Compras, Pedidos Automáticos</p></div>
    <div><h4>💰 Finanzas</h4><p>Gastos, Reportes Financieros, Cobranzas</p></div>
    <div><h4>🔌 Integraciones</h4><p>E-commerce, MercadoPago, Notificaciones, App Móvil</p></div>
  </div>
</div>

${[
  {
    title: 'Punto de Venta (POS)', icon: '🧾', img: '/pos', cat: 'Operaciones',
    what: 'Terminal de cobro rápida e intuitiva. Buscá productos, armá el carrito y cobrá en segundos.',
    how: 'Buscás por nombre, SKU o código de barras. Agregás al carrito. Elegís método de pago (efectivo, tarjeta, transferencia). Finalizás. El stock se descuenta solo.',
    gain: 'Velocidad de cobro. Menos errores. Control de stock en tiempo real. Ideal para comercios con alto volumen de ventas.',
  },
  {
    title: 'Inventario Inteligente', icon: '📦', img: '/inventory', cat: 'Inventario',
    what: 'Control total de tu stock. Creá, editá y organizá productos con categorías, SKU, precios de costo y venta.',
    how: 'Cargás productos manualmente o importás desde Excel. Configurás stock mínimo para cada uno. El sistema te alerta cuando algo está por agotarse.',
    gain: 'Nunca más te quedás sin stock de lo que vende. Sabés exactamente cuánto tenés y cuánto vale tu inventario.',
  },
  {
    title: 'Control de Caja', icon: '💵', img: '/caja', cat: 'Operaciones',
    what: 'Apertura y cierre de turnos con arqueo. Cada movimiento queda registrado.',
    how: 'Abrís caja al inicio del turno. Las ventas en efectivo se suman automáticamente. Al cerrar, ingresás el monto contado y el sistema calcula la diferencia.',
    gain: 'Sabés exactamente cuánto debería haber en caja. Detectás diferencias al instante. Responsabilizás a cada empleado por su turno.',
  },
  {
    title: 'CRM de Clientes', icon: '👥', img: '/clientes', cat: 'Clientes',
    what: 'Base de datos centralizada de todos tus clientes con historial completo.',
    how: 'Registrás cada cliente con nombre, teléfono, email, documento. El sistema asocia automáticamente sus compras, cotizaciones y saldo de cuenta corriente.',
    gain: 'Conocés a tus clientes. Sabés qué compran, cuándo, cuánto gastan. Ideal para fidelización y marketing dirigido.',
  },
  {
    title: 'Cuenta Corriente', icon: '📋', img: '/cuenta-corriente', cat: 'Clientes',
    what: 'Vendé a crédito con control de límite y saldo. Registrá pagos parciales o totales.',
    how: 'Creás una cuenta para el cliente con un límite de crédito. Al vender a crédito, se registra un cargo. Cuando el cliente paga, se descuenta del saldo.',
    gain: 'Vendés más porque tus clientes pueden pagar después. Controlás quién debe y cuánto. Reducís la morosidad con límites automáticos.',
  },
  {
    title: 'Cotizaciones', icon: '📝', img: '/cotizaciones', cat: 'Operaciones',
    what: 'Creá presupuestos profesionales y hacé seguimiento hasta que se conviertan en venta.',
    how: 'Armás el presupuesto con los productos y precios. Lo enviás al cliente (por email o impreso). El cliente acepta o rechaza. Si acepta, lo convertís a venta con un clic.',
    gain: 'Profesionalizás tu proceso de venta. No perdés oportunidades. Cada presupuesto aceptado se convierte en venta automáticamente.',
  },
  {
    title: 'Facturación AFIP/ARCA', icon: '📄', img: '/billing', cat: 'Documentación',
    what: 'Emití factura electrónica oficial para Argentina. Remitos, Factura B y C con CAE.',
    how: 'Configurás tus credenciales AFIP una sola vez. Al facturar, el sistema se conecta con ARCA, emite el comprobante y obtiene el CAE. También podés generar remitos y facturas manuales.',
    gain: 'Cumplís con la normativa fiscal argentina. Automatizás un proceso que manualmente lleva horas. Cada comprobante queda registrado y trazable.',
  },
  {
    title: 'Proveedores y Compras', icon: '🏭', img: '/proveedores', cat: 'Proveedores',
    what: 'Gestioná tus proveedores y registrá cada compra. El stock se actualiza solo.',
    how: 'Registrás proveedores con datos de contacto. Creás órdenes de compra con los productos recibidos. El sistema actualiza el stock y el costo de cada producto.',
    gain: 'Sabés cuánto comprás a cada proveedor. Controlás el costo real de tu mercadería. El inventario siempre está actualizado.',
  },
  {
    title: 'Gastos Operativos', icon: '💸', img: '/gastos', cat: 'Finanzas',
    what: 'Registrá todos los gastos del negocio categorizados para tener una visión financiera completa.',
    how: 'Cada gasto se registra con categoría (alquiler, servicios, sueldos, etc.), monto y fecha. El sistema totaliza por período y categoría.',
    gain: 'Sabés exactamente cuánto gastás y en qué. Información clave para los reportes financieros y la toma de decisiones.',
  },
  {
    title: 'Devoluciones', icon: '↩️', img: '/devoluciones', cat: 'Operaciones',
    what: 'Registrá productos devueltos por clientes. El stock se repone automáticamente.',
    how: 'Seleccionás la venta original, los productos devueltos y la razón. El sistema repone el stock y calcula el monto a reintegrar.',
    gain: 'Control total sobre devoluciones. Stock siempre correcto. Reducción de pérdidas por devoluciones no registradas.',
  },
  {
    title: 'Estadísticas', icon: '📊', img: '/stats', cat: 'Inteligencia',
    what: 'Dashboard con todos los indicadores de tu negocio: ventas, productos, empleados, tendencias.',
    how: 'El panel se actualiza automáticamente con los datos reales. Ves ventas del día, del mes, productos más vendidos, empleados top, productos sin venta, tendencias.',
    gain: 'Tomás decisiones con datos, no con intuición. Identificás qué productos no se venden. Sabés qué empleado vende más.',
  },
  {
    title: 'Reportes Financieros', icon: '📈', img: '/financiero', cat: 'Inteligencia',
    what: 'Ganancias y pérdidas, márgenes por producto y flujo de caja. La foto completa de tu negocio.',
    how: 'Ves mes a mes cuánto vendiste, cuánto gastaste en compras y gastos, y cuál fue tu ganancia neta. Analizás el margen de cada producto.',
    gain: 'Sabés si tu negocio es rentable. Identificás los productos que más ganancia dejan. Planificás tus finanzas con datos reales.',
  },
  {
    title: 'Pedidos Automáticos', icon: '🤖', img: '/pedidos-auto', cat: 'Proveedores',
    what: 'El sistema te dice qué comprar y cuánto, basado en tu consumo real.',
    how: 'El sistema detecta productos bajo el stock mínimo. Calcula cuánto vendés por día. Sugiere la cantidad exacta a pedir. Con un clic generás la orden de compra.',
    gain: 'Ahorrás horas cada semana decidiendo qué pedir. Nunca te quedás sin stock de lo que más vende. Reducís el capital inmovilizado en inventario.',
  },
  {
    title: 'Notificaciones Inteligentes', icon: '🔔', img: '/notificaciones', cat: 'Integraciones',
    what: 'Alertas automáticas por email cuando algo necesita tu atención.',
    how: 'Configurás reglas: "avisame cuando un producto tenga stock bajo", "cuando un cliente no pagó", "resumen diario". Elegís quién recibe cada alerta.',
    gain: 'Te enterás antes de que sea tarde. Delegás el monitoreo al sistema. Reducís pérdidas por falta de stock o cobranzas vencidas.',
  },
  {
    title: 'Cobranzas (MercadoPago)', icon: '💳', img: '/pagos', cat: 'Integraciones',
    what: 'Generá links de pago para cobrar a distancia. Ideal para cuenta corriente o ventas por WhatsApp.',
    how: 'Ingresás el monto y generás un link de pago de MercadoPago. Lo compartís con el cliente. Cuando paga, el sistema lo registra automáticamente.',
    gain: 'Cobrás más rápido. Le das a tus clientes una forma fácil de pagar. Reducís la fricción en las cobranzas.',
  },
  {
    title: 'Integración E-commerce', icon: '🌐', img: '/ecommerce', cat: 'Integraciones',
    what: 'Conectá tu catálogo con Tiendanube o Mercado Libre. Sincronizá productos y stock.',
    how: 'Conectás tu tienda con la API key. El sistema sincroniza el catálogo de productos y mantiene el stock actualizado en ambas plataformas.',
    gain: 'Unificás tu operación online y física. No vendés de más por stock desactualizado. Ahorrás horas de carga manual de productos.',
  },
  {
    title: 'Turnos / Agenda', icon: '📅', img: '/turnos', cat: 'Operaciones',
    what: 'Gestioná turnos con agenda visual, servicios configurables y estados.',
    how: 'Creás los servicios que ofrecés (nombre, duración, precio). Agendás turnos para clientes con día y horario. Confirmás, completás o cancelás.',
    gain: 'Ampliás tu negocio a servicios con turnos. Organizás tu día. Tus clientes saben exactamente cuándo los atendés.',
  },
  {
    title: 'Panel en Vivo', icon: '📺', img: '/live', cat: 'Inteligencia',
    what: 'Dashboard que se actualiza solo. Ideal para tener en una pantalla en la oficina o local.',
    how: 'Abrís la página y se actualiza cada 10 segundos. Muestra ventas del día, caja abierta, stock bajo y últimas transacciones en tiempo real.',
    gain: 'Siempre sabés cómo va el día sin tocar nada. Motiva al equipo ver los números en vivo. Detectás problemas al instante.',
  },
  {
    title: 'App Móvil PWA', icon: '📱', img: '', cat: 'Integraciones',
    what: 'El sistema funciona como una app en el celular. Instalable, rápido, con acceso por PIN.',
    how: 'Abrís la URL en el celular y lo agregás a la pantalla de inicio. Se comporta como una app nativa. Tus empleados acceden con PIN.',
    gain: 'Tus vendedores usan su propio celular como terminal. El dueño consulta el negocio desde cualquier lado. Cero costo de hardware.',
  },
  {
    title: 'Escáner de Código de Barras', icon: '📷', img: '', cat: 'Inventario',
    what: 'Agregá productos al carrito del POS escaneando el código de barras.',
    how: 'Conectás un lector de código de barras o usás la cámara del celular. Escaneás y el producto se agrega automáticamente.',
    gain: 'Velocidad de cobro 3x más rápida. Cero errores de selección de producto. Ideal para comercios con muchos SKUs.',
  },
].map((m, idx) => `
<div class="module">
  <div class="module-header">
    <div class="module-icon">${m.icon}</div>
    <div>
      <div class="module-title">${m.title}</div>
      <div class="module-subtitle">${m.cat}</div>
    </div>
  </div>
  <div class="module-grid">
    <div class="module-card"><h4>¿Qué es?</h4><p>${m.what}</p></div>
    <div class="module-card"><h4>¿Cómo se usa?</h4><p>${m.how}</p></div>
  </div>
  <div class="benefit"><strong>💰 ¿Qué ganás?</strong> ${m.gain}</div>
  ${shots[m.img] ? `<img src="${shots[m.img]}" style="max-width:100%;border-radius:8px;border:1px solid #D4AF3720;margin-top:8px" />` : ''}
</div>`).join('\n')}

<div class="page" style="page-break-before:always">
  <h1>Planes y Precios</h1>
  <p style="margin-bottom:16px">Elegí el plan que mejor se adapte a tu negocio. Cada módulo puede contratarse por separado.</p>

  <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px;margin-bottom:24px">
    <div style="background:#ffffff05;border:1px solid #D4AF3715;border-radius:10px;padding:16px;text-align:center">
      <h3 style="color:#8B9DB5">Free</h3>
      <p class="price-tag" style="font-size:16px;margin:8px 0">$0/mes</p>
      <p style="font-size:9px;color:#8B9DB5">POS + Inventario + Caja<br>+ Clientes CRM</p>
    </div>
    <div style="background:#D4AF3708;border:1px solid #D4AF3725;border-radius:10px;padding:16px;text-align:center">
      <h3 style="color:#D4AF37">Básico</h3>
      <p class="price-tag" style="font-size:16px;margin:8px 0">Consultar</p>
      <p style="font-size:9px;color:#8B9DB5">Free + Cuenta Corriente<br>+ Cotizaciones + Devoluciones</p>
    </div>
    <div style="background:#D4AF3710;border:2px solid #D4AF3740;border-radius:10px;padding:16px;text-align:center;position:relative">
      <span style="position:absolute;top:-10px;right:12px;background:#D4AF37;color:#0B1121;padding:2px 8px;border-radius:4px;font-size:8px;font-weight:700">RECOMENDADO</span>
      <h3 style="color:#D4AF37">Pro</h3>
      <p class="price-tag" style="font-size:16px;margin:8px 0">Consultar</p>
      <p style="font-size:9px;color:#8B9DB5">Básico + Facturación AFIP<br>+ Reportes + Notificaciones<br>+ Pedidos Auto + Escáner</p>
    </div>
    <div style="background:#ffffff05;border:1px solid #D4AF3715;border-radius:10px;padding:16px;text-align:center">
      <h3 style="color:#8B9DB5">Enterprise</h3>
      <p class="price-tag" style="font-size:16px;margin:8px 0">Consultar</p>
      <p style="font-size:9px;color:#8B9DB5">Pro + E-commerce<br>+ Turnos + Cobranzas<br>+ Panel en Vivo</p>
    </div>
  </div>

  <div class="benefit">
    <strong>💡 Módulos a la carta:</strong> ¿Necesitás solo POS + Cuenta Corriente + Facturación? Podés armar tu plan personalizado y pagar solo por lo que usás.
  </div>

  <h2 style="margin-top:24px">¿Qué incluye siempre?</h2>
  <ul>
    <li>Soporte ilimitado por email y WhatsApp</li>
    <li>Actualizaciones automáticas continuas</li>
    <li>Backups diarios de tu información</li>
    <li>Acceso multi-usuario (empleados ilimitados)</li>
    <li>Seguridad SSL y datos encriptados</li>
    <li>Sin contratos de permanencia. Cancelá cuando quieras.</li>
  </ul>
</div>

<div style="page-break-before:always;padding:48px;text-align:center;display:flex;flex-direction:column;justify-content:center;height:100vh">
  <h1 style="font-size:24px;color:#D4AF37;border:none;margin-bottom:16px">¿Listo para potenciar tu comercio?</h1>
  <p style="font-size:14px;color:#8B9DB5;margin-bottom:24px">Contactanos para una demo personalizada sin cargo.</p>
  <p style="font-size:12px;color:#c0c8d4">info@sistema-modular.com</p>
</div>
</body></html>`;

  // ── Generar PDFs ────────────────────────────────────────────────────
  console.log('   📄 Generando Manual de Usuario...');
  await page.setContent(manualHTML, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await new Promise(r => setTimeout(r, 3000));
  await page.pdf({ path: path.join(OUTPUT, 'Manual_Usuario_Sistema_Modular.pdf'), format: 'A4', printBackground: true, margin: { top: '0', bottom: '0', left: '0', right: '0' } });

  console.log('   📄 Generando Catálogo de Módulos...');
  await page.setContent(catalogHTML, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await new Promise(r => setTimeout(r, 3000));
  await page.pdf({ path: path.join(OUTPUT, 'Catalogo_Modulos_Sistema_Modular.pdf'), format: 'A4', printBackground: true, margin: { top: '0', bottom: '0', left: '0', right: '0' } });

  await browser.close();
  console.log(`\n✅ PDFs generados en: ${OUTPUT}`);
  console.log(`   📘 Manual_Usuario_Sistema_Modular.pdf`);
  console.log(`   📕 Catalogo_Modulos_Sistema_Modular.pdf`);
})();
