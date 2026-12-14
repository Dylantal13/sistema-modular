'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Printer, FolderOpen, AlertTriangle, CheckCircle2, FileText,
  RefreshCw, Trash2, ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import {
  getTicketSettings,
  saveTicketSettings,
  getConnectedPrinters,
  requestPrinterAuthorization,
  isWebUsbSupported,
  isDirectoryPickerSupported,
  pickTicketDirectory,
  clearTicketDirHandle,
  getTicketDirHandle,
  saveTicketPdfToFolder,
  openBrowserPrintTicket,
  type TicketPaperSize,
  type TicketPrintSettings,
  type ConnectedPrinterInfo,
} from '@/lib/ticket-printer';

const PAPER_SIZES: Array<{ id: TicketPaperSize; title: string; desc: string }> = [
  { id: '58mm', title: '58 mm', desc: 'Comandera térmica chica' },
  { id: '80mm', title: '80 mm', desc: 'Comandera térmica estándar' },
  { id: 'A4',   title: 'Hoja A4', desc: 'Impresora láser o chorro común' },
];

export default function PrintingSettingsCard() {
  const { tenant } = useAuth();
  const [settings, setSettings] = useState<TicketPrintSettings>(() => getTicketSettings());
  const [printers, setPrinters] = useState<ConnectedPrinterInfo[]>([]);
  const [checkingPrinters, setCheckingPrinters] = useState(true);
  const [authDeniedMsg, setAuthDeniedMsg] = useState<string | null>(null);
  const [hasDirHandle, setHasDirHandle] = useState(false);
  const [busyTest, setBusyTest] = useState(false);

  const refreshPrinters = useCallback(async () => {
    setCheckingPrinters(true);
    try {
      const list = await getConnectedPrinters();
      setPrinters(list);
    } finally {
      setCheckingPrinters(false);
    }
  }, []);

  useEffect(() => {
    refreshPrinters();
    getTicketDirHandle().then((h) => setHasDirHandle(Boolean(h)));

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
  }, [refreshPrinters]);

  const updateSettings = (partial: Partial<TicketPrintSettings>) => {
    const next = saveTicketSettings(partial);
    setSettings(next);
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

  const handlePickFolder = async () => {
    const res = await pickTicketDirectory();
    if (res.ok && res.folderName) {
      setHasDirHandle(true);
      updateSettings({ folderName: res.folderName, autoSavePdf: true });
      toast.success(`Carpeta configurada: /${res.folderName} (guardado automático activado)`);
    } else if (res.error) {
      toast.error(res.error);
    }
  };

  const handleClearFolder = async () => {
    await clearTicketDirHandle();
    setHasDirHandle(false);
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
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/60 hover:text-gold transition-colors"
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
                  onClick={() => {
                    updateSettings({ paperSize: p.id });
                    toast.success(`Tamaño de hoja: ${p.title}`);
                  }}
                  className={`text-left rounded-xl p-3.5 border transition-all ${
                    active
                      ? 'bg-gold/15 border-gold text-ivory'
                      : 'bg-navy/50 border-ivory/10 text-ivory/70 hover:border-gold/35'
                  }`}
                >
                  <p className={`text-sm font-bold ${active ? 'text-gold' : 'text-ivory'}`}>{p.title}</p>
                  <p className="text-[11px] text-ivory/50 mt-0.5">{p.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-ivory/70">Mensaje al pie del ticket</label>
            <input
              value={settings.footerText}
              onChange={(e) => updateSettings({ footerText: e.target.value })}
              maxLength={120}
              placeholder="¡Gracias por tu compra!"
              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory placeholder:text-ivory/30 outline-none"
            />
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
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
              <div className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-200 truncate">
                    Carpeta configurada: /{settings.folderName}
                  </p>
                  <p className="text-[11px] text-emerald-300/75">
                    Los PDFs se guardan directamente aquí sin ventana emergente.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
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
              onClick={() => {
                const next = !settings.autoSavePdf;
                if (next && !hasDirHandle && isDirectoryPickerSupported()) {
                  handlePickFolder();
                  return;
                }
                updateSettings({ autoSavePdf: next });
                toast.success(next ? 'Guardado automático de PDF activado' : 'Guardado automático de PDF desactivado');
              }}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0 ${
                settings.autoSavePdf ? 'bg-gold' : 'bg-white/15'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-navy shadow transition-transform ${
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
    </div>
  );
}
