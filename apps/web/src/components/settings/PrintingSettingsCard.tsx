'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Printer, FolderOpen, AlertTriangle, CheckCircle2, FileText,
  RefreshCw, Trash2, ShieldAlert, Monitor, Save, FolderSync, Copy, ArrowRightLeft, X, Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import {
  getTicketSettings,
  resolveTicketSettings,
  saveTicketSettings,
  getConnectedPrinters,
  requestPrinterAuthorization,
  isWebUsbSupported,
  isDirectoryPickerSupported,
  pickTicketDirectory,
  saveTicketDirHandle,
  clearTicketDirHandle,
  getTicketDirHandle,
  saveTicketPdfToFolder,
  openBrowserPrintTicket,
  checkTicketFolderHealth,
  reactivateTicketFolderPermission,
  verifyAndRepairTicketFolder,
  inspectTicketFolderForMigration,
  migrateTicketFolder,
  type TicketPaperSize,
  type TicketPrintSettings,
  type ConnectedPrinterInfo,
  type TicketFolderHealthStatus,
} from '@/lib/ticket-printer';

const PAPER_SIZES: Array<{ id: TicketPaperSize; title: string; desc: string }> = [
  { id: '58mm', title: '58 mm', desc: 'Comandera térmica chica' },
  { id: '80mm', title: '80 mm', desc: 'Comandera térmica estándar' },
  { id: 'A4',   title: 'Hoja A4', desc: 'Impresora láser o chorro común' },
];

export default function PrintingSettingsCard() {
  const { user, tenant, refreshSession } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [settings, setSettings] = useState<TicketPrintSettings>(() => resolveTicketSettings(tenant));
  const [savingShared, setSavingShared] = useState(false);
  const [printers, setPrinters] = useState<ConnectedPrinterInfo[]>([]);
  const [checkingPrinters, setCheckingPrinters] = useState(true);
  const [authDeniedMsg, setAuthDeniedMsg] = useState<string | null>(null);
  const [hasDirHandle, setHasDirHandle] = useState(false);
  const [folderHealth, setFolderHealth] = useState<TicketFolderHealthStatus>('unconfigured');
  const [busyTest, setBusyTest] = useState(false);
  const [migrationOffer, setMigrationOffer] = useState<{
    oldHandle: any;
    oldName: string;
    newHandle: any;
    newName: string;
    dayFolders: number;
    totalFiles: number;
  } | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });

  useEffect(() => {
    setSettings(resolveTicketSettings(tenant));
  }, [tenant]);

  const refreshPrinters = useCallback(async () => {
    setCheckingPrinters(true);
    try {
      const list = await getConnectedPrinters();
      setPrinters(list);
    } finally {
      setCheckingPrinters(false);
    }
  }, []);

  const refreshFolderHealth = useCallback(async () => {
    const h = await checkTicketFolderHealth();
    setHasDirHandle(h.status !== 'unconfigured');
    setFolderHealth(h.status);
    if (h.status === 'ok') {
      verifyAndRepairTicketFolder().catch(() => {});
    }
  }, []);

  useEffect(() => {
    refreshPrinters();
    refreshFolderHealth();

    if (isWebUsbSupported()) {
      const usb = (navigator as any).usb;
      const onChange = () => refreshPrinters();
      usb.addEventListener?.('connect', onChange);
      usb.addEventListener?.('disconnect', onChange);
      return () => {
        usb.removeEventListener?.('connect', onChange);
        usb.removeEventListener?.('disconnect', onChange);
      };
    }
  }, [refreshPrinters, refreshFolderHealth]);

  const updateLocalSettings = (partial: Partial<TicketPrintSettings>) => {
    const next = saveTicketSettings(partial);
    setSettings((prev) => ({ ...prev, ...next }));
  };

  const updateSharedTenantSettings = async (patch: {
    ticketPaperSize?: TicketPaperSize;
    ticketFooterText?: string;
    ticketAutoSavePdf?: boolean;
    ticketCopies?: 1 | 2;
  }, successMsg?: string) => {
    if (!isAdmin) return;
    setSavingShared(true);
    try {
      await api.patch('/auth/tenant', patch);
      saveTicketSettings({
        ...(patch.ticketPaperSize !== undefined ? { paperSize: patch.ticketPaperSize } : {}),
        ...(patch.ticketFooterText !== undefined ? { footerText: patch.ticketFooterText } : {}),
        ...(patch.ticketAutoSavePdf !== undefined ? { autoSavePdf: patch.ticketAutoSavePdf } : {}),
        ...(patch.ticketCopies !== undefined ? { copies: patch.ticketCopies } : {}),
      });
      await refreshSession();
      if (successMsg) toast.success(successMsg);
    } catch {
      toast.error('Error al guardar la configuración compartida');
    } finally {
      setSavingShared(false);
    }
  };

  const handleRequestPrinter = async () => {
    setAuthDeniedMsg(null);
    const res = await requestPrinterAuthorization();
    if (res.ok && res.printer) {
      toast.success(`Impresora autorizada: ${res.printer.name}`);
      await refreshPrinters();
    } else if (res.denied) {
      setAuthDeniedMsg(res.error ?? 'Necesitás dar autorización en el navegador para detectar tu impresora.');
    } else {
      toast.error(res.error ?? 'No se pudo detectar la impresora');
    }
  };

  const commitNewFolder = async (newHandle: any, newName: string) => {
    await saveTicketDirHandle(newHandle);
    setHasDirHandle(true);
    setFolderHealth('ok');
    updateLocalSettings({ folderName: newName, autoSavePdf: true });
    if (isAdmin) {
      await updateSharedTenantSettings({ ticketAutoSavePdf: true });
    }
    verifyAndRepairTicketFolder({ force: true }).catch(() => {});
    toast.success(`Carpeta configurada: /${newName} (guardado automático activado)`);
  };

  const handlePickFolder = async () => {
    const oldHandle = await getTicketDirHandle();
    const res = await pickTicketDirectory({ commit: false });
    if (!res.ok || !res.handle || !res.folderName) {
      if (res.error) toast.error(res.error);
      return;
    }

    if (oldHandle) {
      const isSame = await oldHandle.isSameEntry?.(res.handle).catch(() => false);
      if (!isSame) {
        const info = await inspectTicketFolderForMigration(oldHandle);
        if (info.ok && info.totalFiles > 0) {
          setMigrationOffer({
            oldHandle,
            oldName: info.folderName,
            newHandle: res.handle,
            newName: res.folderName,
            dayFolders: info.dayFolders,
            totalFiles: info.totalFiles,
          });
          return;
        }
      }
    }

    await commitNewFolder(res.handle, res.folderName);
  };

  const handleRunMigration = async (mode: 'copy' | 'move' | 'skip') => {
    if (!migrationOffer) return;
    const { oldHandle, newHandle, newName } = migrationOffer;
    if (mode === 'skip') {
      setMigrationOffer(null);
      await commitNewFolder(newHandle, newName);
      return;
    }

    setMigrating(true);
    setMigrationProgress({ done: 0, total: migrationOffer.totalFiles });
    try {
      const res = await migrateTicketFolder(oldHandle, newHandle, mode, (done, total) => {
        setMigrationProgress({ done, total });
      });
      await commitNewFolder(newHandle, newName);
      if (res.ok) {
        toast.success(
          mode === 'move'
            ? `Se movieron ${res.migratedFiles} ticket(s) a /${newName}`
            : `Se copiaron ${res.migratedFiles} ticket(s) a /${newName} (respaldo mantenido)`,
        );
      } else {
        toast.error(res.error ?? 'Hubo un problema al mudar algunos tickets');
      }
      setMigrationOffer(null);
    } finally {
      setMigrating(false);
    }
  };

  const handleReactivateFolder = async () => {
    const res = await reactivateTicketFolderPermission();
    if (res.ok) {
      setFolderHealth('ok');
      setHasDirHandle(true);
      if (res.folderName) updateLocalSettings({ folderName: res.folderName });
      toast.success(`Acceso reactivado a /${res.folderName ?? settings.folderName}`);
    } else if (res.error) {
      toast.error(res.error);
    }
  };

  const handleClearFolder = async () => {
    await clearTicketDirHandle();
    setHasDirHandle(false);
    setFolderHealth('unconfigured');
    setSettings(getTicketSettings());
    toast.info('Carpeta de tickets desvinculada');
  };

  const sampleTicket = {
    storeName: tenant?.name ?? 'Mi Comercio',
    storeAddress: tenant?.address ?? null,
    storePhone: tenant?.phone ?? null,
    ticketNumber: 'PRUEBA001',
    orderNumber: 1,
    dateLabel: new Date().toLocaleString('es-AR'),
    paymentMethodLabel: 'Efectivo',
    items: [
      { name: 'Producto de prueba A', qty: 2, unitPrice: 3500, subtotal: 7000 },
      { name: 'Producto de prueba B', qty: 1, unitPrice: 2500, subtotal: 2500 },
    ],
    total: 9500,
  };

  const handleTestPdf = async () => {
    setBusyTest(true);
    try {
      const res = await saveTicketPdfToFolder(sampleTicket, settings);
      if (res.ok) {
        toast.success(
          res.mode === 'folder'
            ? `PDF guardado en /${settings.folderName}/${res.fileName}`
            : `PDF descargado: ${res.fileName}`,
        );
      } else {
        toast.error(res.error ?? 'Error al guardar el PDF de prueba');
      }
    } finally {
      setBusyTest(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 0. Referencia al dispositivo vinculado */}
      <div className="bg-navy-light border border-gold/15 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Monitor className="w-4 h-4 text-gold shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ivory truncate">
              Dispositivo actual: <span className="text-gold">{settings.stationName.trim() || 'Sin vincular'}</span>
            </p>
            <p className="text-[11px] text-ivory/45">
              La impresora y carpeta local se guardan en este equipo. Administrá tus PCs y tablets desde Dispositivos vinculados.
            </p>
          </div>
        </div>
        <a
          href="/settings#dispositivos"
          className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/10 hover:border-gold/35 text-[11px] font-semibold text-ivory/75 hover:text-gold transition-colors whitespace-nowrap"
        >
          Gestionar dispositivos →
        </a>
      </div>

      {/* 1. Detección y autorización de impresoras */}
      <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-gold" />
            <div>
              <h3 className="text-sm font-semibold text-ivory">Impresoras conectadas</h3>
              <p className="text-[11px] text-ivory/45">
                Autorizá el acceso del navegador para detectar automáticamente tus impresoras conectadas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={refreshPrinters}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/60 hover:text-gold transition-colors"
            title="Volver a comprobar"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingPrinters ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          {printers.length > 0 ? (
            <div className="space-y-2">
              {printers.map((p, i) => (
                <div
                  key={`${p.vendorId}-${p.productId}-${i}`}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-emerald-200 truncate">{p.name}</p>
                      {p.manufacturer && (
                        <p className="text-[11px] text-emerald-300/70 truncate">{p.manufacturer}</p>
                      )}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                    Conectada
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
              <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
              <span>
                <strong>No hay una impresora conectada</strong> o todavía no otorgaste autorización para detectarla.
              </span>
            </div>
          )}

          {authDeniedMsg && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200">
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-red-300">Autorización requerida</p>
                  <p className="text-red-200/80 mt-0.5">{authDeniedMsg}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRequestPrinter}
                className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-100 font-bold text-xs whitespace-nowrap flex-shrink-0"
              >
                Pedir autorización de nuevo
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleRequestPrinter}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              {printers.length > 0 ? 'Agregar / cambiar impresora' : 'Autorizar y detectar impresora'}
            </button>
            <button
              type="button"
              onClick={() => openBrowserPrintTicket(sampleTicket, settings)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory text-xs font-semibold transition-colors"
            >
              Imprimir ticket de prueba
            </button>
          </div>
        </div>
      </div>

      {/* 2. Tamaño de hoja y formato de ticket */}
      <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10">
          <h3 className="text-sm font-semibold text-ivory">Tamaño de hoja y formato</h3>
          <p className="text-[11px] text-ivory/45 mt-0.5">
            Se aplica tanto al imprimir tickets como al generar el PDF automático.
          </p>
        </div>
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {PAPER_SIZES.map((p) => {
              const active = settings.paperSize === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={!isAdmin || savingShared}
                  onClick={() => updateSharedTenantSettings({ ticketPaperSize: p.id }, `Tamaño de hoja para todo el negocio: ${p.title}`)}
                  className={`text-left rounded-xl p-3.5 border transition-all disabled:opacity-60 ${
                    active
                      ? 'bg-gold/15 border-gold text-ivory'
                      : 'bg-navy/50 border-ivory/15 text-ivory/75 hover:border-gold/35'
                  }`}
                >
                  <p className={`text-sm font-bold ${active ? 'text-gold' : 'text-ivory'}`}>{p.title}</p>
                  <p className="text-[11px] text-ivory/55 mt-0.5">{p.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-ivory/70">Copias por impresión de ticket</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {([
                { copies: 1 as const, title: '1 copia (Estándar)', desc: 'Un solo ticket para el cliente' },
                { copies: 2 as const, title: '2 copias (Cliente + Comercio)', desc: 'Imprime Original Cliente y Duplicado Comercio' },
              ]).map((opt) => {
                const active = settings.copies === opt.copies;
                return (
                  <button
                    key={opt.copies}
                    type="button"
                    disabled={!isAdmin || savingShared}
                    onClick={() =>
                      updateSharedTenantSettings(
                        { ticketCopies: opt.copies },
                        opt.copies === 2
                          ? 'Impresión doble activada: Original Cliente + Duplicado Comercio'
                          : 'Impresión estándar (1 copia) activada',
                      )
                    }
                    className={`text-left rounded-xl p-3 border transition-all disabled:opacity-60 ${
                      active
                        ? 'bg-gold/15 border-gold text-ivory'
                        : 'bg-navy/50 border-ivory/15 text-ivory/75 hover:border-gold/35'
                    }`}
                  >
                    <p className={`text-xs font-bold ${active ? 'text-gold' : 'text-ivory'}`}>{opt.title}</p>
                    <p className="text-[11px] text-ivory/55 mt-0.5">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-ivory/70">Mensaje al pie del ticket (compartido en todos los puestos)</label>
            <div className="flex gap-2">
              <input
                value={settings.footerText}
                disabled={!isAdmin}
                onChange={(e) => setSettings((s) => ({ ...s, footerText: e.target.value }))}
                maxLength={120}
                placeholder="¡Gracias por tu compra!"
                className="flex-1 bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory placeholder:text-ivory/30 outline-none disabled:opacity-60"
              />
              {isAdmin && (
                <button
                  type="button"
                  disabled={savingShared}
                  onClick={() => updateSharedTenantSettings({ ticketFooterText: settings.footerText }, 'Pie de ticket actualizado para todos los puestos')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" /> Guardar
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Carpeta automática en la PC para tickets en PDF */}
      <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10 flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-gold" />
          <div>
            <h3 className="text-sm font-semibold text-ivory">Guardado automático de tickets en PDF (PC)</h3>
            <p className="text-[11px] text-ivory/45">
              Elegí una carpeta en tu PC para que cada ticket se guarde directo en PDF sin mostrar el cuadro de &ldquo;Guardar como&rdquo;.
            </p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {!isDirectoryPickerSupported() && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
              Este navegador no soporta escritura directa en carpetas. Usá Chrome, Edge o Brave en PC para guardado silencioso (aquí se descargará el PDF normalmente).
            </div>
          )}

          {hasDirHandle && settings.folderName ? (
            <div className="space-y-2.5">
              <div
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border ${
                  folderHealth === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/30'
                    : 'bg-amber-500/10 border-amber-500/35'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FolderOpen
                    className={`w-5 h-5 flex-shrink-0 ${
                      folderHealth === 'ok' ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-bold truncate ${
                        folderHealth === 'ok' ? 'text-emerald-200' : 'text-amber-200'
                      }`}
                    >
                      Carpeta configurada: /{settings.folderName}
                    </p>
                    <p
                      className={`text-[11px] ${
                        folderHealth === 'ok' ? 'text-emerald-300/75' : 'text-amber-200/80'
                      }`}
                    >
                      {folderHealth === 'missing'
                        ? 'La carpeta fue eliminada o movida en Windows. Volvé a seleccionarla.'
                        : folderHealth === 'needs_permission'
                          ? 'El navegador requiere reactivar el permiso de escritura (1 clic).'
                          : 'Organiza automáticamente en subcarpetas DD-MM-YYYY y se auto-verifica en segundo plano.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
                  {(folderHealth === 'needs_permission' || folderHealth === 'missing') && (
                    <button
                      type="button"
                      onClick={handleReactivateFolder}
                      className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-navy text-xs font-extrabold"
                    >
                      {folderHealth === 'missing' ? 'Re-seleccionar' : 'Reactivar acceso'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePickFolder}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-ivory text-xs font-semibold"
                  >
                    Cambiar
                  </button>
                  <button
                    type="button"
                    onClick={handleClearFolder}
                    className="p-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300"
                    title="Quitar carpeta"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handlePickFolder}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-gold text-xs font-bold transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
              Elegir carpeta en mi PC
            </button>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-ivory/10">
            <div>
              <p className="text-xs font-semibold text-ivory">Guardar PDF automáticamente al cobrar</p>
              <p className="text-[11px] text-ivory/45">
                Al finalizar cada venta en el POS, genera y guarda el ticket PDF en la carpeta sin preguntar.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoSavePdf}
              disabled={!isAdmin || savingShared}
              onClick={() => {
                const next = !settings.autoSavePdf;
                if (next && !hasDirHandle && isDirectoryPickerSupported()) {
                  handlePickFolder();
                  return;
                }
                updateSharedTenantSettings(
                  { ticketAutoSavePdf: next },
                  next ? 'Guardado automático de PDF activado para el negocio' : 'Guardado automático de PDF desactivado',
                );
              }}
              className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors flex-shrink-0 disabled:opacity-50 ${
                settings.autoSavePdf ? 'bg-gold border-gold' : 'bg-ivory/20 border-ivory/25'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  settings.autoSavePdf ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="pt-1">
            <button
              type="button"
              disabled={busyTest}
              onClick={handleTestPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory text-xs font-semibold disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-gold" />
              {busyTest ? 'Generando PDF...' : 'Probar guardado de ticket PDF'}
            </button>
          </div>
        </div>
      </div>
      {/* Modal de mudanza de tickets al cambiar de carpeta */}
      {migrationOffer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-navy-light border border-gold/30 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center shrink-0">
                  <FolderSync className="w-5 h-5 text-gold" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">¿Mudar tickets a la nueva carpeta?</h3>
                  <p className="text-xs text-ivory/65 mt-1">
                    Encontramos <span className="font-bold text-gold">{migrationOffer.totalFiles}</span> ticket(s)
                    {migrationOffer.dayFolders > 0 ? ` en ${migrationOffer.dayFolders} día(s)` : ''} dentro de{' '}
                    <span className="font-semibold text-ivory">/{migrationOffer.oldName}</span>.
                  </p>
                </div>
              </div>
              {!migrating && (
                <button
                  type="button"
                  onClick={() => setMigrationOffer(null)}
                  className="text-ivory/40 hover:text-ivory"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {migrating ? (
              <div className="space-y-2 py-2">
                <div className="flex items-center justify-between text-xs text-ivory/75">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" />
                    Mudando tickets a /{migrationOffer.newName}...
                  </span>
                  <span className="font-mono text-gold">
                    {migrationProgress.done}/{migrationProgress.total}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gold transition-all"
                    style={{
                      width: `${migrationProgress.total > 0 ? Math.round((migrationProgress.done / migrationProgress.total) * 100) : 100}%`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => handleRunMigration('copy')}
                  className="w-full flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-xs transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <Copy className="w-4 h-4" /> Copiar todo (dejar respaldo)
                  </span>
                  <span className="text-[10px] uppercase opacity-75">Recomendado</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRunMigration('move')}
                  className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-ivory/15 text-ivory font-bold text-xs transition-colors"
                >
                  <ArrowRightLeft className="w-4 h-4 text-gold" /> Mover todo (limpiar carpeta anterior)
                </button>
                <button
                  type="button"
                  onClick={() => handleRunMigration('skip')}
                  className="w-full px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-ivory/65 hover:text-ivory text-xs font-semibold transition-colors"
                >
                  Empezar vacía en /{migrationOffer.newName}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
