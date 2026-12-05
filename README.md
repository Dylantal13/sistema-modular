# Sistema Modular — SaaS Multitenant

Plataforma SaaS multi-tenant para comercios minoristas argentinos.  
Stack: **Next.js 14** (web) + **Express 4** (api) + **PostgreSQL** + **Prisma 5**.

## Estructura del proyecto

```
sistema-modular/
├── apps/
│   ├── api/          # Node.js + Express — REST API (puerto 4000)
│   └── web/          # Next.js 14 App Router — Frontend (puerto 3001)
├── packages/
│   └── database/     # Prisma schema, migraciones, seed
├── .env.example      # Plantilla de variables de entorno
├── ecosystem.config.js  # PM2 — proceso manager para producción
└── package.json      # Workspace root (npm workspaces)
```

## Desarrollo local

### 1. Prerequisitos
- Node.js ≥ 18
- PostgreSQL ≥ 14

### 2. Variables de entorno
```bash
cp .env.example .env
# Editar .env con tus valores (mínimo: DATABASE_URL y API_SECRET_KEY)
```

### 3. Instalar dependencias
```bash
npm install --legacy-peer-deps
```

### 4. Base de datos
```bash
npm run db:generate   # genera el cliente Prisma
npm run db:migrate    # crea las tablas
npm run db:seed       # carga datos de ejemplo (Pesca del Sur)
```

### 5. Correr en modo desarrollo
```bash
npm run dev
# API  → http://localhost:4000
# Web  → http://localhost:3001
```

### 6. Docker (alternativa rápida)
```bash
docker-compose up -d
# API   → http://localhost:4000
# Web   → http://localhost:3001
# La DB se migra y seedea automáticamente
```
Para detener: `docker-compose down`
Para reiniciar con datos limpios: `docker-compose down -v && docker-compose up -d`

### 7. Prisma Studio
```bash
npm run db:studio     # GUI visual de la base de datos
```

### Credenciales de ejemplo (seed)
| Rol           | Email                     | Contraseña       |
|---------------|---------------------------|------------------|
| Admin (tenant)| admin@pescadelsur.com     | Admin1234!       |
| Empleado      | laura@pescadelsur.com     | Empleado123!     |
| Super Admin   | admin@plataforma.com      | SuperAdmin123!   |
| Slug          | `pesca-del-sur`           |                  |

### Panel de Administración de Plataforma (Super Admin)
Acceso en: `http://localhost:3001/platform/login`

Permite gestionar todos los tenants del SaaS:
- Dashboard con KPIs globales (clientes, ingresos, pagos pendientes)
- Listado de clientes con filtros (estado, plan, pago)
- Detalle por cliente: editar datos, bloquear/activar cuenta
- Gestionar suscripción: plan, precio, estado de pago, módulos habilitados
- Ver ingresos por cliente (gráfico mensual)

---

## Despliegue en producción

### Opción A — Dokploy / Docker Compose (recomendado)

El proyecto incluye `docker-compose.prod.yml` listo para levantar **PostgreSQL 16 + API + Web** en contenedores aislados (sin colisionar puertos con otros proyectos en el mismo VPS). Las migraciones de Prisma se ejecutan automáticamente al iniciar la API.

#### Pasos en Dokploy
1. Crear un nuevo servicio de tipo **Compose** y conectarlo al repositorio de GitHub (`main`).
2. Configurar **Compose Path** en `./docker-compose.prod.yml`.
3. En la pestaña **Environment**, cargar las variables:
   ```env
   POSTGRES_USER=postgres
   POSTGRES_PASSWORD=<password-segura>
   POSTGRES_DB=sistema_modular
   API_SECRET_KEY=<clave-aleatoria-min-32-chars>
   NEXT_PUBLIC_API_URL=https://api.tu-dominio.com/api
   ALLOWED_ORIGIN=https://tu-dominio.com
   WEB_URL=https://tu-dominio.com
   SMTP_HOST=smtp.resend.com
   SMTP_PORT=465
   SMTP_SECURE=true
   SMTP_USER=resend
   SMTP_PASS=<tu-api-key>
   SMTP_FROM_NAME=Sistema Modular
   SMTP_FROM_EMAIL=no-reply@tu-dominio.com
   ```
4. En la pestaña **Domains**, agregar dos dominios con HTTPS (Let's Encrypt):
   - `tu-dominio.com` → servicio **`web`**, puerto **`3001`**
   - `api.tu-dominio.com` → servicio **`api`**, puerto **`4000`**
5. Hacer clic en **Deploy**.
6. *(Opcional, solo primera vez si querés cargar el usuario Super Admin y datos iniciales)*: abrir la terminal del contenedor `api` en Dokploy y ejecutar:
   ```bash
   npx prisma db seed --schema packages/database/prisma/schema.prisma
   ```

---

### Opción B — VPS con PM2 + Nginx

#### Requisitos
- Ubuntu 22.04 / Debian 12
- Node.js 20 LTS (`nvm` recomendado)
- PostgreSQL 16
- PM2 (`npm install -g pm2`)
- Nginx (reverse proxy)

#### Pasos

```bash
# 1. Clonar y entrar al proyecto
git clone <repo> sistema-modular && cd sistema-modular

# 2. Variables de entorno de producción
cp .env.example .env
nano .env   # completar TODOS los campos (ver sección Variables)

# 3. Instalar dependencias (incluye devDependencies necesarias para compilar)
npm install --legacy-peer-deps

# 4. Generar cliente Prisma y aplicar migraciones de producción
npm run db:generate
npm run db:migrate:deploy

# 5. Build
npm run build           # compila API (TypeScript → JS) y Web (Next.js)

# 6. Iniciar con PM2
pm2 start ecosystem.config.js --env production
pm2 save
pm2 startup             # copiar y ejecutar el comando que muestra
```

#### Nginx (reverse proxy)

```nginx
# /etc/nginx/sites-available/sistema-modular
server {
    server_name tu-dominio.com;

    location / {
        proxy_pass         http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection 'upgrade';
        proxy_set_header   Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}

server {
    server_name api.tu-dominio.com;

    location / {
        proxy_pass       http://localhost:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
# Habilitar sitios y SSL
ln -s /etc/nginx/sites-available/sistema-modular /etc/nginx/sites-enabled/
certbot --nginx -d tu-dominio.com -d api.tu-dominio.com
nginx -t && systemctl reload nginx
```

#### Comandos PM2 útiles
```bash
pm2 status              # estado de los procesos
pm2 logs sistema-api    # ver logs en tiempo real
pm2 reload sistema-api  # reload sin downtime
pm2 monit               # monitor de recursos
```

### Opción B — Railway / Render / Fly.io
Para plataformas cloud, cada `app/` se despliega por separado como servicio.  
Agregar las variables de entorno desde el panel del proveedor.

---

## Variables de entorno

| Variable             | Requerida | Descripción                                            |
|----------------------|-----------|--------------------------------------------------------|
| `DATABASE_URL`       | ✅        | PostgreSQL connection string                           |
| `API_SECRET_KEY`     | ✅        | JWT secret — mínimo 32 chars aleatorios                |
| `NODE_ENV`           | ✅        | `production` en prod                                   |
| `API_PORT`           | —         | Puerto API (default: 4000)                             |
| `NEXT_PUBLIC_API_URL`| ✅        | URL pública de la API (ej: `https://api.dominio.com/api`) |
| `ALLOWED_ORIGIN`     | ✅        | URL del frontend para CORS (ej: `https://dominio.com`) |
| `WEB_URL`            | ✅        | URL pública del frontend — usado en emails de reset    |
| `SMTP_HOST`          | —         | Servidor SMTP para emails (sin esto: modo silencioso)  |
| `SMTP_PORT`          | —         | Puerto SMTP (default: 587)                             |
| `SMTP_SECURE`        | —         | `true` para SSL/465, `false` para STARTTLS/587         |
| `SMTP_USER`          | —         | Usuario SMTP                                           |
| `SMTP_PASS`          | —         | Contraseña SMTP                                        |
| `SMTP_FROM_NAME`     | —         | Nombre del remitente en emails                         |
| `SMTP_FROM_EMAIL`    | —         | Email del remitente                                    |

> **Generar `API_SECRET_KEY` segura:**  
> `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

---

## Módulos y Feature Flags

| Módulo            | Flag de suscripción  | Descripción                              |
|-------------------|----------------------|------------------------------------------|
| Punto de Venta    | `hasPOS`             | Ventas, caja, POS táctil                 |
| Facturación ARCA  | `hasBilling`         | Remito, Factura interna, Factura B/C ARCA |
| Estadísticas      | `hasStats`           | Dashboard, gráficos, exportación XLSX    |
| Caja registradora | `hasCashRegister`    | Apertura/cierre de caja                  |
| Proveedores       | `hasSuppliers`       | Gestión de proveedores y compras         |
| Gastos            | `hasExpenses`        | Registro de gastos por categoría         |
| Presupuestos      | `hasQuotes`          | Generación y seguimiento de presupuestos |
| Devoluciones      | `hasReturns`         | Registro de devoluciones de productos    |

## Roles de usuario

| Rol            | Permisos                                                    |
|----------------|-------------------------------------------------------------|
| `SUPER_ADMIN`  | Panel de plataforma: gestionar tenants, suscripciones, cobranza |
| `ADMIN`        | Gestión completa: usuarios, config, reportes, facturación   |
| `EMPLOYEE`     | Operaciones de POS, ventas y consulta                       |

## Facturación ARCA (Argentina)

Las credenciales ARCA se configuran **por tenant** desde el panel de Settings → Facturación ARCA.  
Sin credenciales → modo simulación automático (CAE ficticio, ideal para demos).  
Con credenciales (cert PEM + key PEM) → llama al WSFE real de ARCA/AFIP.

---

## Seguridad implementada

- JWT con expiración de 8 horas
- Contraseñas con bcrypt (10 rounds)
- Rate limiting global (200 req/min) + específico por endpoint sensible
- CORS estricto en producción
- Helmet para security headers HTTP
- Multi-tenancy estricto (todas las queries filtran por `tenantId`)
- Audit log completo de todas las operaciones CRUD
- Validación de input con Zod en todos los endpoints
