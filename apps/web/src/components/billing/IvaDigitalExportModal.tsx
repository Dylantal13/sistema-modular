'use client';

import { useState, useEffect } from 'react';
import {
  X, FileSpreadsheet, FileText, AlertTriangle, Loader2,
  Share2, Mail, MessageCircle, Plus, Trash2, Check, Download,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { getProvinceInfo } from '@/lib/argentina-provinces';

interface IvaDigitalPayload {
  month: string;
  from: string;
  to: string;
  type: 'ventas' | 'compras';
  province: string | null;
  taxCondition: string;
  isPerceptionAgent: boolean;
  count: number;
  rentasCount: number;
  percepcionIvaCount: number;
  warnings: string[];
  cbteFilename: string;
  alicuotasFilename: string;
  rentasFilename: string;
  percepcionIvaFilename: string;
  cbteTxt: string;
  alicuotasTxt: string;
  rentasTxt: string;
  percepcionIvaTxt: string;
  excelRows: Array<Record<string, string | number>>;
  alicuotasRows: Array<Record<string, string | number>>;
  rentasRows: Array<Record<string, string | number>>;
  percepcionIvaRows: Array<Record<string, string | number>>;
}

interface SavedContact {
  id: string;
  label: string;
  phone: string;
}

interface Props {
  onClose: () => void;
}

const CONTACTS_KEY = 'sm_iva_digital_wa_contacts';

function monthBounds(offsetMonths = 0): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + offsetMonths;
  const first = new Date(y, m, 1);
  const last = new Date(y, m + 1, 0);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: fmt(first), to: fmt(last) };
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export default function IvaDigitalExportModal({ onClose }: Props) {
  const { tenant } = useAuth();
  const initial = monthBounds(0);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [bookType, setBookType] = useState<'ventas' | 'compras'>('ventas');
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<IvaDigitalPayload | null>(null);
  const [fiscalMeta, setFiscalMeta] = useState<{
    province: string | null;
    taxCondition: string;
    isPerceptionAgent: boolean;
    perceptionIibbRate: number;
    perceptionIvaRate: number;
    useCuitPerceptionRates: boolean;
  }>({
    province: tenant?.deliveryConfig?.province ?? null,
    taxCondition: 'MONOTRIBUTO',
    isPerceptionAgent: Boolean(tenant?.deliveryConfig?.isPerceptionAgent),
    perceptionIibbRate: Number(tenant?.deliveryConfig?.perceptionIibbRate ?? 3.31),
    perceptionIvaRate: Number(tenant?.deliveryConfig?.perceptionIvaRate ?? 0),
    useCuitPerceptionRates: false,
  });

  useEffect(() => {
    api.get<{
      province?: string | null;
      taxCondition?: string;
      isPerceptionAgent?: boolean;
      perceptionIibbRate?: number;
      perceptionIvaRate?: number;
      useCuitPerceptionRates?: boolean;
    }>('/billing/fiscal-config')
      .then(({ data }) => {
        setFiscalMeta({
          province: data.province ?? null,
          taxCondition: data.taxCondition ?? 'MONOTRIBUTO',
          isPerceptionAgent: Boolean(data.isPerceptionAgent),
          perceptionIibbRate: Number(data.perceptionIibbRate ?? 3.31),
          perceptionIvaRate: Number(data.perceptionIvaRate ?? 0),
          useCuitPerceptionRates: Boolean(data.useCuitPerceptionRates),
        });
      })
      .catch(() => {});
  }, []);

  // Envío a contactos por WhatsApp / Email
  const [shareOpen, setShareOpen] = useState(false);
  const [contacts, setContacts] = useState<SavedContact[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [newContactLabel, setNewContactLabel] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [sendingWa, setSendingWa] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CONTACTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setContacts(parsed);
          setSelectedContactIds(parsed.map((c: SavedContact) => c.id));
        }
      }
    } catch { /* ignore */ }
  }, []);

  const persistContacts = (next: SavedContact[]) => {
    setContacts(next);
    try {
      localStorage.setItem(CONTACTS_KEY, JSON.stringify(next));
    } catch { /* ignore */ }
  };

  const handleAddContact = () => {
    const cleanPhone = newContactPhone.replace(/\D/g, '');
    if (cleanPhone.length < 8) {
      toast.error('Ingresá un número de WhatsApp válido (con código de área)');
      return;
    }
    const item: SavedContact = {
      id: `c-${Date.now().toString(36)}`,
      label: newContactLabel.trim() || `Contacto ${contacts.length + 1}`,
      phone: cleanPhone,
    };
    const next = [...contacts, item];
    persistContacts(next);
    setSelectedContactIds((prev) => [...prev, item.id]);
    setNewContactLabel('');
    setNewContactPhone('');
  };

  const handleRemoveContact = (id: string) => {
    persistContacts(contacts.filter((c) => c.id !== id));
    setSelectedContactIds((prev) => prev.filter((x) => x !== id));
  };

  const fetchExport = async (): Promise<IvaDigitalPayload | null> => {
    if (!from || !to || from > to) {
      toast.error('Seleccioná un período Desde / Hasta válido');
      return null;
    }
    setLoading(true);
    try {
      const { data } = await api.get<IvaDigitalPayload>('/billing/iva-digital', {
        params: { from, to, type: bookType },
      });
      setPreview(data);
      return data;
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'No se pudo generar el Libro IVA Digital');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const buildGeneratedTxtFiles = (data: IvaDigitalPayload) => {
    const list: Array<{ filename: string; content: string; label: string }> = [];
    if (data.cbteTxt.trim()) {
      list.push({ filename: data.cbteFilename, content: data.cbteTxt, label: 'Detalles (Comprobantes)' });
    }
    if (data.alicuotasTxt.trim()) {
      list.push({ filename: data.alicuotasFilename, content: data.alicuotasTxt, label: 'Alícuotas' });
    }
    if (data.rentasTxt.trim()) {
      list.push({ filename: data.rentasFilename, content: data.rentasTxt, label: 'Rentas (IIBB)' });
    }
    if (data.percepcionIvaTxt.trim()) {
      list.push({ filename: data.percepcionIvaFilename, content: data.percepcionIvaTxt, label: 'Percepción IVA' });
    }
    return list;
  };

  const handleExportSingle = async (kind: 'detalles' | 'alicuotas' | 'rentas' | 'percepcion_iva') => {
    const data = preview && preview.from === from && preview.to === to && preview.type === bookType
      ? preview
      : await fetchExport();
    if (!data) return;

    if (kind === 'detalles') {
      if (!data.cbteTxt.trim()) { toast.info(`No hay facturas legales de ${bookType} en el período`); return; }
      downloadTextFile(data.cbteFilename, data.cbteTxt);
      toast.success(`Detalles RG 4597 descargado (${data.count} comprobantes)`);
    } else if (kind === 'alicuotas') {
      if (!data.alicuotasTxt.trim()) { toast.info('No hay alícuotas de IVA para exportar en el período'); return; }
      downloadTextFile(data.alicuotasFilename, data.alicuotasTxt);
      toast.success('Alícuotas RG 4597 descargado');
    } else if (kind === 'rentas') {
      if (!data.rentasTxt.trim()) {
        toast.info('No hay percepciones de Rentas / IIBB en el período (verificá Agente de Percepción en Configuración Fiscal)');
        return;
      }
      downloadTextFile(data.rentasFilename, data.rentasTxt);
      toast.success(`Rentas descargado (${data.rentasCount} registros)`);
    } else {
      if (!data.percepcionIvaTxt.trim()) {
        toast.info('No hay percepciones de IVA en el período');
        return;
      }
      downloadTextFile(data.percepcionIvaFilename, data.percepcionIvaTxt);
      toast.success(`Percepción IVA SICORE descargado (${data.percepcionIvaCount} registros)`);
    }
  };

  const handleDownloadExcel = async () => {
    const data = await fetchExport();
    if (!data) return;
    if (data.count === 0) {
      toast.info(`No hay comprobantes fiscales de ${bookType} entre ${from} y ${to}`);
      return;
    }
    try {
      const { exportSheetsToExcel } = await import('@/lib/excel-io');
      const sheets: Array<{ name: string; rows: Array<Record<string, string | number>> }> = [
        { name: 'Detalles', rows: data.excelRows },
      ];
      if (data.alicuotasRows.length > 0) sheets.push({ name: 'Alicuotas', rows: data.alicuotasRows });
      if (data.rentasRows.length > 0) sheets.push({ name: 'Rentas_IIBB', rows: data.rentasRows });
      if (data.percepcionIvaRows.length > 0) sheets.push({ name: 'Percepcion_IVA', rows: data.percepcionIvaRows });
      await exportSheetsToExcel(sheets, `IVA_Digital_${bookType}_${from}_a_${to}.xlsx`);
      toast.success(`Excel generado (${data.count} comprobantes)`);
    } catch {
      toast.error('No se pudo generar el archivo Excel');
    }
  };

  const handleNativeShare = async () => {
    const data = preview && preview.from === from && preview.to === to && preview.type === bookType
      ? preview
      : await fetchExport();
    if (!data) return;
    const items = buildGeneratedTxtFiles(data);
    if (items.length === 0) {
      toast.info('No hay comprobantes fiscales para compartir en ese período');
      return;
    }

    const files = items.map(
      (f) => new File([f.content], f.filename, { type: 'text/plain' }),
    );
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (nav?.share && (!nav.canShare || nav.canShare({ files }))) {
      try {
        await nav.share({
          title: `IVA Digital ${bookType.toUpperCase()} (${from} a ${to})`,
          text: `Adjunto archivos de IVA Digital (${items.map((i) => i.label).join(', ')}) del período ${from} al ${to}.`,
          files,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    // Fallback escritorio: descargar todos los .txt + abrir cliente de correo
    items.forEach((f, idx) => setTimeout(() => downloadTextFile(f.filename, f.content), idx * 200));
    const subject = encodeURIComponent(`IVA Digital ${bookType.toUpperCase()} (${from} a ${to})`);
    const body = encodeURIComponent(
      `Hola,\n\nTe envío los archivos de IVA Digital (${items.map((i) => i.filename).join(', ')}) correspondientes al período ${from} al ${to}.\n\n(Adjuntalos desde tu carpeta de Descargas).`,
    );
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
    toast.success('Archivos descargados y correo abierto para adjuntar');
  };

  const handleSendWhatsAppContacts = async () => {
    const targets = contacts.filter((c) => selectedContactIds.includes(c.id));
    if (targets.length === 0) {
      toast.error('Seleccioná o agregá al menos un contacto de WhatsApp');
      return;
    }
    const data = preview && preview.from === from && preview.to === to && preview.type === bookType
      ? preview
      : await fetchExport();
    if (!data) return;
    const items = buildGeneratedTxtFiles(data);
    if (items.length === 0) {
      toast.info('No hay comprobantes fiscales para enviar en ese período');
      return;
    }

    setSendingWa(true);
    try {
      const { data: res } = await api.post('/billing/iva-digital/send-whatsapp', {
        phones: targets.map((t) => t.phone),
        caption: `📊 *IVA Digital (${bookType.toUpperCase()})* · Período ${from} al ${to} (${data.count} comprobantes)`,
        files: items.map((f) => ({
          filename: f.filename,
          contentBase64: textToBase64(f.content),
          mimetype: 'text/plain',
        })),
      });
      toast.success(`Archivos enviados por WhatsApp a ${res.sent}/${res.total} contacto(s)`);
    } catch (err: any) {
      // Si WhatsApp no está vinculado en el servidor, ofrecer descarga + abrir WhatsApp web/app
      const msg = err?.response?.data?.error || 'WhatsApp no vinculado en el servidor';
      toast.error(`${msg}. Podés usar "Compartir (Email / WhatsApp)" desde el celular.`);
    } finally {
      setSendingWa(false);
    }
  };

  const activeProvince = preview?.province ?? fiscalMeta.province;
  const provinceInfo = getProvinceInfo(activeProvince);
  const rentasBtnLabel = provinceInfo ? `Rentas (${provinceInfo.rentasLabel})` : 'Rentas (IIBB)';
  const isRI = (preview?.taxCondition ?? fiscalMeta.taxCondition) === 'RESPONSABLE_INSCRIPTO';
  const showRentasBtn =
    bookType === 'ventas' &&
    isRI &&
    fiscalMeta.isPerceptionAgent &&
    (fiscalMeta.perceptionIibbRate > 0 || fiscalMeta.useCuitPerceptionRates);
  const showPercepcionIvaBtn =
    bookType === 'ventas' &&
    isRI &&
    fiscalMeta.isPerceptionAgent &&
    fiscalMeta.perceptionIvaRate > 0;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-navy-light border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h3 className="text-sm font-bold text-ivory">IVA Digital (ARCA · Rentas · Excel)</h3>
            <p className="text-[11px] text-ivory/50 mt-0.5">
              Exportación sobre facturas legales del período elegido, lista para tu contador.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-ivory/50 hover:text-ivory rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body scrolleable */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Tipo de libro */}
          <div className="inline-flex w-full rounded-xl bg-navy border border-ivory/10 p-0.5">
            {([
              { key: 'ventas' as const,  label: 'IVA Ventas' },
              { key: 'compras' as const, label: 'IVA Compras' },
            ]).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => { setBookType(opt.key); setPreview(null); }}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  bookType === opt.key ? 'bg-gold text-navy shadow-sm' : 'text-ivory/60 hover:text-ivory'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Período Desde / Hasta + atajos */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold text-ivory/65">Período de comprobantes legales</label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => { const r = monthBounds(0); setFrom(r.from); setTo(r.to); setPreview(null); }}
                  className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 border border-ivory/15 text-[10px] font-semibold text-ivory/75"
                >
                  Mes actual
                </button>
                <button
                  type="button"
                  onClick={() => { const r = monthBounds(-1); setFrom(r.from); setTo(r.to); setPreview(null); }}
                  className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 border border-ivory/15 text-[10px] font-semibold text-ivory/75"
                >
                  Mes anterior
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <span className="block text-[10px] text-ivory/45 mb-1">Desde</span>
                <input
                  type="date"
                  value={from}
                  onChange={(e) => { setFrom(e.target.value); setPreview(null); }}
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                />
              </div>
              <div>
                <span className="block text-[10px] text-ivory/45 mb-1">Hasta</span>
                <input
                  type="date"
                  value={to}
                  onChange={(e) => { setTo(e.target.value); setPreview(null); }}
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                />
              </div>
            </div>
          </div>

          {/* Botones de exportación .TXT oficiales */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-ivory/65">Exportaciones oficiales (.txt)</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleExportSingle('detalles')}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 text-xs font-bold transition-colors disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 shrink-0" /> Exportar Detalles
                </span>
                <Download className="w-3.5 h-3.5 opacity-75 shrink-0" />
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleExportSingle('alicuotas')}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 text-xs font-bold transition-colors disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 shrink-0" /> Exportar Alícuotas
                </span>
                <Download className="w-3.5 h-3.5 opacity-75 shrink-0" />
              </button>

              {showRentasBtn && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleExportSingle('rentas')}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <FileText className="w-3.5 h-3.5 shrink-0" /> {rentasBtnLabel}
                  </span>
                  <Download className="w-3.5 h-3.5 opacity-75 shrink-0" />
                </button>
              )}

              {showPercepcionIvaBtn && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleExportSingle('percepcion_iva')}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/20 border border-violet-500/30 text-violet-300 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 shrink-0" /> Percepción IVA
                  </span>
                  <Download className="w-3.5 h-3.5 opacity-75 shrink-0" />
                </button>
              )}
            </div>
          </div>

          {/* Excel completo + Compartir / Enviar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={loading}
              onClick={handleDownloadExcel}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold transition-colors disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
              Planilla Excel (.xlsx)
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={handleNativeShare}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors disabled:opacity-50"
            >
              <Share2 className="w-3.5 h-3.5" />
              Enviar por Email / App
            </button>
          </div>

          {/* Envío directo por WhatsApp a uno o más contactos */}
          <div className="rounded-xl bg-navy/50 border border-ivory/10 p-3 space-y-2.5">
            <button
              type="button"
              onClick={() => setShareOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ivory">
                <MessageCircle className="w-4 h-4 text-emerald-400" />
                Enviar por WhatsApp a 1 o más contactos
              </span>
              <span className="text-[11px] font-semibold text-gold">
                {shareOpen ? 'Ocultar' : `Configurar (${contacts.length})`}
              </span>
            </button>

            {shareOpen && (
              <div className="space-y-2.5 pt-1 border-t border-ivory/10">
                <div className="flex gap-1.5">
                  <input
                    value={newContactLabel}
                    onChange={(e) => setNewContactLabel(e.target.value)}
                    placeholder="Nombre (ej: Contador)"
                    className="w-1/2 bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold"
                  />
                  <input
                    value={newContactPhone}
                    onChange={(e) => setNewContactPhone(e.target.value)}
                    placeholder="5493764..."
                    className="flex-1 min-w-0 bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-ivory outline-none focus:border-gold"
                  />
                  <button
                    type="button"
                    onClick={handleAddContact}
                    className="px-2.5 py-1.5 rounded-lg bg-gold text-navy text-xs font-bold shrink-0"
                    title="Agregar contacto"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {contacts.length > 0 ? (
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {contacts.map((c) => {
                      const checked = selectedContactIds.includes(c.id);
                      return (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-navy border border-ivory/10 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedContactIds((prev) =>
                                checked ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                              )
                            }
                            className="flex items-center gap-2 min-w-0 flex-1 text-left"
                          >
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                checked ? 'bg-gold border-gold text-navy' : 'border-ivory/25'
                              }`}
                            >
                              {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </span>
                            <span className="font-semibold text-ivory truncate">{c.label}</span>
                            <span className="text-[11px] font-mono text-ivory/50 shrink-0">{c.phone}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveContact(c.id)}
                            className="p-1 text-ivory/40 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-ivory/45">
                    Agregá los números de WhatsApp (ej. tu contador y el dueño) para enviarles todos los archivos adjuntos en 1 toque.
                  </p>
                )}

                <button
                  type="button"
                  disabled={sendingWa || selectedContactIds.length === 0}
                  onClick={handleSendWhatsAppContacts}
                  className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  {sendingWa ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
                  Enviar archivos a {selectedContactIds.length} contacto(s)
                </button>
              </div>
            )}
          </div>

          {/* Resumen y advertencias */}
          {preview && (
            <div className="rounded-xl bg-white/5 border border-ivory/10 px-3.5 py-2.5 text-[11px] text-ivory/75 flex flex-wrap items-center justify-between gap-2">
              <span>
                Comprobantes fiscales: <strong className="text-ivory">{preview.count}</strong>
                {bookType === 'ventas' && (
                  <>
                    {' · '}Rentas: <strong className="text-ivory">{preview.rentasCount}</strong>
                    {' · '}Perc. IVA: <strong className="text-ivory">{preview.percepcionIvaCount}</strong>
                  </>
                )}
              </span>
              <span className="text-ivory/45">{preview.from} → {preview.to}</span>
            </div>
          )}

          {preview && preview.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 space-y-1 max-h-24 overflow-y-auto">
              <p className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Avisos ({preview.warnings.length})
              </p>
              {preview.warnings.slice(0, 5).map((w, i) => (
                <p key={i} className="text-[11px] text-amber-200/80">{w}</p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
