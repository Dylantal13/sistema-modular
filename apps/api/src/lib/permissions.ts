import { Request, Response, NextFunction } from 'express';
import { prisma } from './prisma';

export const PERMISSION_KEYS = [
  'void_item',
  'apply_discount',
  'manage_cash',
  'manage_tables',
  'manage_orders',
  'manage_routes',
  'manage_clients',
  'manage_billing',
  'manage_purchases',
  'manage_appointments',
  'manage_online_store',
  'view_reports',
  'manage_staff',
  'manage_inventory',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const PERMISSION_LABELS: Record<PermissionKey, { label: string; desc: string }> = {
  void_item:           { label: 'Anular ítems / ventas',      desc: 'Permite anular productos enviados a cocina o cancelar ventas y devoluciones.' },
  apply_discount:      { label: 'Aplicar descuentos',         desc: 'Permite otorgar descuentos manuales o modificar precios en POS y pedidos.' },
  manage_cash:         { label: 'Abrir / cerrar caja',        desc: 'Permite abrir turnos de caja, registrar retiros y realizar arqueos.' },
  manage_tables:       { label: 'Gestionar mesas y salón',    desc: 'Permite abrir mesas, dividir cuentas, transferir y editar mapa.' },
  manage_orders:       { label: 'Pedidos y Hojas de Depósito', desc: 'Permite tomar pedidos, actualizar estados y completar Hojas de Pesables y No Pesables.' },
  manage_routes:       { label: 'Rutas y entregas',           desc: 'Permite operar hojas de ruta, marcar entregas y cobrar en calle.' },
  manage_clients:      { label: 'Clientes y Cta. Corriente',  desc: 'Permite crear/editar clientes, asignar listas de precios y registrar pagos.' },
  manage_billing:      { label: 'Facturación ARCA / Proformas', desc: 'Permite emitir facturas electrónicas, remitos y proformas.' },
  manage_purchases:    { label: 'Compras y proveedores',      desc: 'Permite cargar compras, proveedores y actualizar costos.' },
  manage_appointments: { label: 'Turnos y agenda',            desc: 'Permite gestionar reservas, agenda y clientes de turnos.' },
  manage_online_store: { label: 'Tienda Online / Carta',      desc: 'Permite editar el catálogo público y gestionar pedidos web.' },
  view_reports:        { label: 'Ver reportes y finanzas',    desc: 'Acceso a estadísticas, rentabilidad y cierres consolidados.' },
  manage_staff:        { label: 'Gestionar personal',         desc: 'Permite gestionar fichajes, perfiles laborales y permisos.' },
  manage_inventory:    { label: 'Gestionar inventario',       desc: 'Permite crear/editar productos, costos, listas de precios y ajustes de stock.' },
};

/**
 * Middleware RBAC granular: ADMIN, FRANCHISE_ADMIN y SUPER_ADMIN siempre pasan;
 * EMPLOYEE requiere tener el permiso explícito en User.permissions.
 */
export function requirePermission(permission: PermissionKey) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user;
      if (!user) { res.status(401).json({ error: 'No autenticado' }); return; }
      if (user.isSuperAdmin || user.role === 'ADMIN' || user.role === 'FRANCHISE_ADMIN') {
        next();
        return;
      }
      const dbUser = await prisma.user.findUnique({
        where: { id: user.userId },
        select: { permissions: true, isActive: true },
      });
      if (!dbUser || !dbUser.isActive) {
        res.status(403).json({ error: 'Usuario inactivo' });
        return;
      }
      if (!dbUser.permissions.includes(permission)) {
        res.status(403).json({ error: `Sin permiso para esta acción (${PERMISSION_LABELS[permission].label})` });
        return;
      }
      next();
    } catch (err) {
      console.error('[requirePermission]', err);
      res.status(500).json({ error: 'Error al verificar permisos' });
    }
  };
}
