'use client';

import { useState } from 'react';
import {
  BookOpen, ChevronDown, ChevronUp, Copy, Check, ExternalLink,
  AlertCircle, CheckCircle2, KeyRound, FileBadge, ShieldCheck, Store, Download, Loader2, Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

interface Props {
  cuit?: string;
  storeName?: string;
  onGeneratedKey?: (privateKeyPem: string, cuit: string) => void;
}

export default function ArcaSetupTutorial({ cuit, storeName, onGeneratedKey }: Props) {
  const [open, setOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [genCuit, setGenCuit] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generatedCsr, setGeneratedCsr] = useState<string | null>(null);
  const [showCliCommands, setShowCliCommands] = useState(false);

  const effectiveCuitInput = (genCuit || cuit || '').replace(/\D/g, '');
  const cleanCuit = effectiveCuitInput || '20123456789';

  const downloadTextFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/x-pem-file;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleGenerateOneClick = async () => {
    const targetCuit = effectiveCuitInput;
    if (targetCuit.length !== 11) {
      toast.warning('Ingresá tu CUIT de 11 dígitos sin guiones para generar las claves');
      return;
    }
    setGenerating(true);
    try {
      const { data } = await api.post<{ cuit: string; privateKeyPem: string; csrPem: string }>(
        '/billing/afip-config/generate-csr',
        { cuit: targetCuit, orgName: storeName },
      );
      setGeneratedCsr(data.csrPem);
      downloadTextFile(`arca-pedido-${data.cuit}.csr`, data.csrPem);
      downloadTextFile(`arca-privada-${data.cuit}.key`, data.privateKeyPem);
      onGeneratedKey?.(data.privateKeyPem, data.cuit);
      toast.success('¡Listo! Se descargaron el .csr y el .key y ya cargamos tu Clave Privada abajo.');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudieron generar las claves');
    } finally {
      setGenerating(false);
    }
  };
  const cleanOrg = (storeName || 'MiComercio')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .trim()
    .slice(0, 32) || 'MiComercio';

  const cmdKey = 'openssl genrsa -out arca-privada.key 2048';
  const cmdCsr = `openssl req -new -key arca-privada.key -subj "/C=AR/O=${cleanOrg}/CN=PrismaPOS/serialNumber=CUIT ${cleanCuit}" -out arca-pedido.csr`;

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success('Comando copiado');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      toast.error('No se pudo copiar');
    }
  };

  return (
    <div className="rounded-xl border border-sky-500/25 bg-sky-500/[0.06] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-sky-500/10 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-sky-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-sky-200">
              ¿Cómo obtener el Certificado, Clave Privada y Punto de Venta en ARCA?
            </p>
            <p className="text-[11px] text-ivory/50 truncate">
              Guía paso a paso para habilitar facturación electrónica real (ex AFIP) en 5 minutos
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/30 text-[11px] font-bold text-sky-200 shrink-0">
          {open ? 'Ocultar guía' : 'Ver tutorial'}
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </span>
      </button>

      {open && (
        <div className="border-t border-sky-500/20 px-4 py-4 space-y-4 text-xs text-ivory/80 bg-navy/40">
          {/* Requisitos previos */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-white/[0.03] border border-ivory/10">
            <span className="text-[11px] text-ivory/65">
              <strong className="text-ivory">Requisito:</strong> Clave Fiscal nivel 3 o superior en ARCA (ex AFIP). Podés hacerlo vos o compartirle esta guía a tu contador.
            </span>
            <a
              href="https://auth.afip.gob.ar/contribuyente_/login.xhtml"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-[11px] font-bold transition-colors shrink-0"
            >
              Ir al portal ARCA <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          {/* Paso 1 */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-gold/20 border border-gold/40 text-gold text-[11px] font-extrabold flex items-center justify-center shrink-0">1</span>
              <Store className="w-3.5 h-3.5 text-gold shrink-0" />
              <h4 className="font-bold text-ivory">Crear un Punto de Venta exclusivo para Web Services</h4>
            </div>
            <div className="pl-7 space-y-1 text-[11px] text-ivory/70 leading-relaxed">
              <p>
                Ingresá a ARCA → <strong className="text-ivory">Administración de Puntos de Venta y Domicilios</strong> → elegí tu razón social → <strong className="text-ivory">A/B/M de Puntos de Venta</strong> → <strong className="text-ivory">Agregar</strong>.
              </p>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>
                  Elegí un número libre (ej. <code className="px-1 py-0.5 rounded bg-white/10 text-gold">2</code> o <code className="px-1 py-0.5 rounded bg-white/10 text-gold">3</code>). <strong className="text-amber-300">No uses</strong> el mismo punto de venta que usás en <em>Comprobantes en Línea</em>.
                </li>
                <li>
                  En <strong>Sistema</strong> elegí:
                  {' '}<strong className="text-ivory">Factura Electrónica - Monotributo - Web Services</strong> (si sos Monotributista) o
                  {' '}<strong className="text-ivory">RECE para aplicativo y Web Services</strong> (si sos Responsable Inscripto).
                </li>
              </ul>
            </div>
          </div>

          {/* Paso 2 */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-gold/20 border border-gold/40 text-gold text-[11px] font-extrabold flex items-center justify-center shrink-0">2</span>
              <KeyRound className="w-3.5 h-3.5 text-gold shrink-0" />
              <h4 className="font-bold text-ivory">Generar tu Clave Privada (.key) y Pedido de Certificado (.csr)</h4>
            </div>
            <div className="pl-7 space-y-2.5 text-[11px] text-ivory/70 leading-relaxed">
              {/* Generador automático en 1 clic (sin instalar OpenSSL) */}
              <div className="rounded-xl bg-emerald-500/[0.08] border border-emerald-500/30 p-3 space-y-2">
                <p className="text-emerald-200 font-semibold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  Opción recomendada: generarlos automáticamente acá (sin instalar OpenSSL)
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={genCuit || cuit || ''}
                    onChange={(e) => setGenCuit(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    placeholder="Tu CUIT (11 dígitos sin guiones)"
                    className="flex-1 min-w-[190px] bg-navy border border-ivory/20 focus:border-emerald-400 rounded-lg px-3 py-1.5 text-xs font-mono text-ivory outline-none"
                  />
                  <button
                    type="button"
                    disabled={generating || effectiveCuitInput.length !== 11}
                    onClick={handleGenerateOneClick}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-navy text-xs font-extrabold disabled:opacity-45 transition-colors"
                  >
                    {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    Generar .key y .csr en 1 clic
                  </button>
                </div>
                <p className="text-[10px] text-ivory/55">
                  Descarga ambos archivos y auto-completa la <strong>Clave Privada (PEM)</strong> en el formulario de abajo. Solo te queda subir el archivo <code className="text-sky-300">.csr</code> en ARCA (Paso 3).
                </p>
                {generatedCsr && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => downloadTextFile(`arca-pedido-${cleanCuit}.csr`, generatedCsr)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[10px] font-bold"
                    >
                      <Download className="w-3 h-3" /> Volver a descargar .csr
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy('csr-text', generatedCsr)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 border border-ivory/15 text-ivory/80 text-[10px] font-bold"
                    >
                      {copiedId === 'csr-text' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      Copiar contenido .csr
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowCliCommands((v) => !v)}
                className="text-[10px] text-ivory/45 hover:text-gold underline"
              >
                {showCliCommands ? 'Ocultar comandos manuales de OpenSSL' : '¿Preferís generarlos por terminal con OpenSSL? Ver comandos'}
              </button>

              {showCliCommands && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 rounded-lg bg-navy border border-ivory/10 px-3 py-2">
                    <code className="flex-1 text-[11px] font-mono text-emerald-300 break-all">{cmdKey}</code>
                    <button
                      type="button"
                      onClick={() => handleCopy('key', cmdKey)}
                      className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-ivory/70 hover:text-gold shrink-0"
                      title="Copiar comando"
                    >
                      {copiedId === 'key' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="flex items-center gap-2 rounded-lg bg-navy border border-ivory/10 px-3 py-2">
                    <code className="flex-1 text-[11px] font-mono text-sky-300 break-all">{cmdCsr}</code>
                    <button
                      type="button"
                      onClick={() => handleCopy('csr', cmdCsr)}
                      className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-ivory/70 hover:text-gold shrink-0"
                      title="Copiar comando"
                    >
                      {copiedId === 'csr' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Paso 3 */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-gold/20 border border-gold/40 text-gold text-[11px] font-extrabold flex items-center justify-center shrink-0">3</span>
              <FileBadge className="w-3.5 h-3.5 text-gold shrink-0" />
              <h4 className="font-bold text-ivory">Descargar el Certificado X.509 (.crt) desde ARCA</h4>
            </div>
            <div className="pl-7 space-y-1 text-[11px] text-ivory/70 leading-relaxed">
              <ol className="list-decimal pl-4 space-y-0.5">
                <li>
                  En ARCA, entrá a <strong className="text-ivory">Administración de Certificados Digitales</strong>.
                  <span className="text-ivory/50"> (Si no lo ves, habilitalo primero en <em>Administrador de Relaciones de Clave Fiscal → Adherir Servicio → ARCA → Servicios Interactivos</em> y volvé a iniciar sesión).</span>
                </li>
                <li>Elegí tu CUIT y tocá <strong className="text-ivory">Agregar alias</strong> (ej. <code className="px-1 rounded bg-white/10 text-gold">prismapos</code>).</li>
                <li>Subí el archivo <code className="text-sky-300">arca-pedido.csr</code> y tocá <strong className="text-ivory">Agregar alias</strong>.</li>
                <li>En la lista, tocá <strong className="text-ivory">Ver</strong> y descargá el archivo <code className="text-gold">.crt</code> (ese es tu <strong>Certificado X.509 PEM</strong>; dura 2 años).</li>
              </ol>
            </div>
          </div>

          {/* Paso 4 */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-gold/20 border border-gold/40 text-gold text-[11px] font-extrabold flex items-center justify-center shrink-0">4</span>
              <ShieldCheck className="w-3.5 h-3.5 text-gold shrink-0" />
              <h4 className="font-bold text-ivory">Autorizar el Web Service de Factura Electrónica (wsfe)</h4>
            </div>
            <div className="pl-7 space-y-1.5 text-[11px] text-ivory/70 leading-relaxed">
              <ol className="list-decimal pl-4 space-y-0.5">
                <li>En ARCA entrá a <strong className="text-ivory">Administrador de Relaciones de Clave Fiscal</strong> → <strong className="text-ivory">Nueva Relación</strong>.</li>
                <li>En <strong>Servicio</strong> tocá <strong>Buscar</strong> → <strong className="text-ivory">ARCA → Web Services → Facturación Electrónica</strong>.</li>
                <li>En <strong>Representante</strong> tocá <strong>Buscar</strong>, elegí el <strong>Computador Fiscal</strong> con el alias que creaste (<code className="text-gold">prismapos</code>) y tocá <strong className="text-ivory">Confirmar</strong>.</li>
              </ol>
              <div className="flex items-start gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200/90">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  <strong>Paso obligatorio:</strong> si omitís esta autorización, ARCA rechazará la conexión aunque el certificado sea válido.
                </span>
              </div>
            </div>
          </div>

          {/* Paso 5 */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-extrabold flex items-center justify-center shrink-0">5</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <h4 className="font-bold text-ivory">Cargar los datos acá abajo y probar conexión</h4>
            </div>
            <div className="pl-7 space-y-1 text-[11px] text-ivory/70 leading-relaxed">
              <p>
                Cargá tu <strong className="text-ivory">CUIT</strong> (11 dígitos sin guiones), el <strong className="text-ivory">Punto de venta</strong> del Paso 1, y subí (o pegá con Bloc de notas) el contenido completo de tu archivo <code className="text-gold">.crt</code> y tu <code className="text-emerald-300">.key</code>.
              </p>
              <p>
                Por último, activá <strong className="text-red-300">PRODUCCIÓN (ARCA real)</strong> (salvo que estés usando un certificado de homologación WSASS), tocá <strong className="text-ivory">Guardar configuración ARCA</strong> y luego <strong className="text-gold">Probar conexión ARCA</strong>.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
