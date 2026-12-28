'use client';

import { useState, useRef, useEffect } from 'react';
import {
  X, Copy, Check, Upload, FileText, ArrowRight, ArrowLeft,
  Loader2, Landmark, ShieldCheck, CheckCircle2,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import {
  BANK_TRANSFER_CONFIG,
  PlanTierUI,
  fmtARS,
} from '@/lib/plan-catalog';

export interface InitialSignupData {
  storeName: string;
  slug: string;
  storeEmail?: string;
  storePhone?: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  businessPreset?: string;
  rememberMe?: boolean;
}

interface BankTransferModalProps {
  mode: 'signup' | 'upgrade' | 'renewal';
  plan: PlanTierUI;
  billingCycle: 'MONTHLY' | 'ANNUAL';
  customModules?: string[];
  initialSignupData?: InitialSignupData;
  onClose: () => void;
  onSuccess?: () => void;
}

function toSlug(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40);
}

export default function BankTransferModal({
  mode,
  plan,
  billingCycle,
  customModules,
  initialSignupData,
  onClose,
  onSuccess,
}: BankTransferModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [copied, setCopied] = useState<'alias' | 'cbu' | null>(null);
  const [bankCfg, setBankCfg] = useState(BANK_TRANSFER_CONFIG);

  useEffect(() => {
    api.get('/plans/billing-config')
      .then(({ data }) => {
        if (data?.alias) {
          setBankCfg({
            alias: data.alias,
            holder: data.holder || BANK_TRANSFER_CONFIG.holder,
            bank: data.bank || BANK_TRANSFER_CONFIG.bank,
            cbu: data.cbu || '',
            instructions: data.instructions || BANK_TRANSFER_CONFIG.instructions,
          });
        }
      })
      .catch(() => {});
  }, []);

  // Receipt upload state
  const [receiptDataUrl, setReceiptDataUrl] = useState<string>('');
  const [receiptFileName, setReceiptFileName] = useState<string>('');
  const [receiptIsImage, setReceiptIsImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Signup credentials (only for mode === 'signup')
  const [form, setForm] = useState({
    storeName: initialSignupData?.storeName ?? '',
    slug: initialSignupData?.slug ?? '',
    storePhone: initialSignupData?.storePhone ?? '',
    adminName: initialSignupData?.adminName ?? '',
    adminEmail: initialSignupData?.adminEmail ?? '',
    adminPassword: initialSignupData?.adminPassword ?? '',
  });
  const [slugTouched, setSlugTouched] = useState(Boolean(initialSignupData?.slug));
  const hasPreloadedSignup = Boolean(
    mode === 'signup' &&
    initialSignupData?.storeName &&
    initialSignupData?.adminName &&
    initialSignupData?.adminEmail &&
    initialSignupData?.adminPassword,
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  const unitMonthly = billingCycle === 'ANNUAL' ? plan.annualPrice : plan.monthlyPrice;
  const totalToPay = billingCycle === 'ANNUAL' ? plan.annualPrice * 12 : plan.monthlyPrice;

  const handleCopy = (field: 'alias' | 'cbu', value: string) => {
    navigator.clipboard.writeText(value);
    setCopied(field);
    toast.success(field === 'alias' ? 'Alias copiado al portapapeles' : 'CBU / CVU copiado al portapapeles');
    setTimeout(() => setCopied(null), 2000);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isImg = file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf';
    if (!isImg && !isPdf) {
      toast.error('Subí una imagen (JPG, PNG, WebP) o un PDF del comprobante');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error('El comprobante no puede superar los 4 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptDataUrl(String(reader.result));
      setReceiptFileName(file.name);
      setReceiptIsImage(isImg);
      setError(null);
    };
    reader.onerror = () => toast.error('No se pudo leer el archivo');
    reader.readAsDataURL(file);
  };

  const handleUpgradeSubmit = async () => {
    if (!receiptDataUrl) {
      setError('Subí el comprobante de transferencia para continuar.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const endpoint = mode === 'renewal' ? '/auth/submit-payment-proof' : '/auth/upgrade-plan';
      const { data } = await api.post(endpoint, {
        targetPlan: plan.key,
        billingCycle,
        ...(customModules && customModules.length > 0 ? { customModules } : {}),
        receiptDataUrl,
        receiptFileName,
      });
      toast.success(
        data.message ??
          (mode === 'renewal'
            ? 'Comprobante enviado correctamente para verificación.'
            : `¡Plan actualizado a ${plan.name}!`),
      );
      setDoneMessage(
        data.message ??
          (mode === 'renewal'
            ? 'Recibimos tu comprobante de pago. Un administrador lo verificará a la brevedad para regularizar tu cuenta.'
            : `Tu cuenta fue actualizada al Plan ${plan.name}.`),
      );
      onSuccess?.();
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Error al procesar el comprobante');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!receiptDataUrl) {
      setError('Falta subir el comprobante de transferencia.');
      return;
    }
    if (form.adminPassword.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const apiBase = typeof window !== 'undefined' ? '/backend-api' : (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/tenants/signup`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storeName: form.storeName.trim(),
          slug: (form.slug || toSlug(form.storeName)).trim(),
          storeEmail: (initialSignupData?.storeEmail || form.adminEmail).trim(),
          storePhone: form.storePhone.trim() || undefined,
          adminName: form.adminName.trim(),
          adminEmail: form.adminEmail.trim().toLowerCase(),
          adminPassword: form.adminPassword,
          ...(initialSignupData?.businessPreset ? { businessPreset: initialSignupData.businessPreset } : {}),
          planKey: plan.key,
          ...(customModules && customModules.length > 0 ? { customModules } : {}),
          billingCycle,
          receiptDataUrl,
          receiptFileName,
          rememberMe: initialSignupData?.rememberMe ?? true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo crear la cuenta');

      // La cookie HttpOnly `sm_session` fue seteada por el backend; solo marcamos indicador booleano para middleware
      if (json.ok || json.token) {
        const keep = initialSignupData?.rememberMe ?? true;
        localStorage.removeItem('auth_token');
        sessionStorage.removeItem('auth_token');
        const secure = window.location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = `sm_logged_in=1; path=/${keep ? `; max-age=${30 * 24 * 60 * 60}` : ''}; SameSite=Lax${secure}`;
        document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
      }

      toast.success(`¡Cuenta creada con Plan ${plan.name}!`);
      setDoneMessage(
        `Creamos tu comercio "${form.storeName}" (código: ${json.tenantSlug}) con el Plan ${plan.name} activo. Verificaremos tu comprobante manualmente.`,
      );
      onSuccess?.();
    } catch (err: any) {
      setError(err?.message ?? 'Error al crear la cuenta');
    } finally {
      setSubmitting(false);
    }
  };

  const totalSteps = mode === 'signup' && !hasPreloadedSignup ? 3 : 2;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Contratación Plan ${plan.name}`}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
    >
      <div className="w-full max-w-lg bg-navy border border-gold/30 rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col animate-scale-in">
        {/* Header */}
        <div className="px-6 py-4 bg-navy-light border-b border-ivory/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold flex-shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-ivory">
                  {mode === 'signup'
                    ? `Contratar Plan ${plan.name}`
                    : mode === 'renewal'
                      ? `Regularizar pago · Plan ${plan.name}`
                      : `Upgradear a Plan ${plan.name}`}
                </h3>
                <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${plan.badgeClass}`}>
                  {plan.name}
                </span>
              </div>
              <p className="text-xs text-ivory/50">
                {mode === 'renewal'
                  ? 'Transferencia bancaria · Enviá el comprobante para verificación administrativa'
                  : 'Pago por transferencia bancaria · Activación inmediata al subir comprobante'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 rounded-lg text-ivory/60 hover:text-ivory hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {doneMessage ? (
            <div className="text-center py-4 space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-400">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1.5">
                <h4 className="text-lg font-extrabold text-ivory">¡Todo listo!</h4>
                <p className="text-xs text-ivory/70 leading-relaxed max-w-sm mx-auto">{doneMessage}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (mode === 'signup') {
                    window.location.href = '/dashboard';
                  } else {
                    onClose();
                  }
                }}
                className="w-full py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm inline-flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                {mode === 'signup' ? 'Entrar a mi panel ahora' : 'Continuar en el sistema'}
              </button>
            </div>
          ) : (
            <>
              {/* Stepper */}
              <div className="flex items-center gap-2">
                {Array.from({ length: totalSteps }, (_, idx) => {
                  const s = idx + 1;
                  const label =
                    s === 1
                      ? '1. Transferir'
                      : s === 2
                        ? '2. Comprobante'
                        : '3. Tus credenciales';
                  return (
                    <div
                      key={s}
                      className={`flex-1 text-center py-1.5 px-2 rounded-xl text-[11px] font-semibold border transition-colors ${
                        step === s
                          ? 'bg-gold/15 border-gold/40 text-gold'
                          : step > s
                            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                            : 'bg-white/5 border-ivory/10 text-ivory/40'
                      }`}
                    >
                      {label}
                    </div>
                  );
                })}
              </div>

              {/* STEP 1: BANK TRANSFER DETAILS */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-navy-light border border-gold/25 p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-ivory/10 pb-3">
                      <div>
                        <p className="text-xs text-ivory/50">Plan seleccionado</p>
                        <p className="text-sm font-bold text-ivory">
                          Plan {plan.name} ({billingCycle === 'ANNUAL' ? 'Anual -20%' : 'Mensual'})
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xl font-extrabold text-gold tabular-nums">{fmtARS(totalToPay)}</p>
                        {billingCycle === 'ANNUAL' && (
                          <p className="text-[10px] text-emerald-400">{fmtARS(unitMonthly)}/mes × 12</p>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2 bg-navy rounded-xl px-3.5 py-2.5 border border-gold/20">
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-ivory/45">Alias para transferir</p>
                          <p className="text-sm font-extrabold font-mono text-gold mt-0.5">{bankCfg.alias}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy('alias', bankCfg.alias)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-semibold transition-colors"
                        >
                          {copied === 'alias' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied === 'alias' ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>

                      {bankCfg.cbu && (
                        <div className="flex items-center justify-between gap-2 bg-navy rounded-xl px-3.5 py-2 border border-ivory/10">
                          <div className="min-w-0">
                            <p className="text-[10px] uppercase tracking-wider text-ivory/45">CBU / CVU</p>
                            <p className="text-xs font-mono text-ivory truncate mt-0.5">{bankCfg.cbu}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy('cbu', bankCfg.cbu)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 text-[11px] font-semibold flex-shrink-0"
                          >
                            {copied === 'cbu' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            {copied === 'cbu' ? 'Copiado' : 'Copiar'}
                          </button>
                        </div>
                      )}

                      <div className="flex justify-between text-ivory/65 px-1">
                        <span>Titular</span>
                        <span className="text-ivory font-medium">{bankCfg.holder}</span>
                      </div>
                      <div className="flex justify-between text-ivory/65 px-1">
                        <span>Banco / Billetera</span>
                        <span className="text-ivory font-medium">{bankCfg.bank}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/5 border border-ivory/10 text-xs text-ivory/65">
                    <ShieldCheck className="w-4 h-4 text-gold flex-shrink-0 mt-0.5" />
                    <p>
                      {bankCfg.instructions || `Realizá la transferencia por ${fmtARS(totalToPay)} y en el siguiente paso subí el comprobante.`}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="w-full py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm inline-flex items-center justify-center gap-2"
                  >
                    Ya transferí, subir comprobante <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* STEP 2: UPLOAD RECEIPT */}
              {step === 2 && (
                <div className="space-y-4">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-2xl border-2 border-dashed border-gold/30 hover:border-gold/60 bg-navy-light/70 p-6 flex flex-col items-center justify-center gap-2.5 transition-colors text-center"
                  >
                    {receiptDataUrl ? (
                      <>
                        {receiptIsImage ? (
                          <img
                            src={receiptDataUrl}
                            alt="Comprobante"
                            className="max-h-44 rounded-xl border border-ivory/15 object-contain"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
                            <FileText className="w-6 h-6" />
                          </div>
                        )}
                        <p className="text-xs font-semibold text-emerald-400">
                          ✓ Comprobante cargado: {receiptFileName}
                        </p>
                        <span className="text-[11px] text-ivory/45 underline">Cambiar archivo</span>
                      </>
                    ) : (
                      <>
                        <div className="w-12 h-12 rounded-2xl bg-gold/10 border border-gold/25 flex items-center justify-center text-gold">
                          <Upload className="w-6 h-6" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-ivory">Subí tu comprobante de transferencia</p>
                          <p className="text-xs text-ivory/45 mt-0.5">Captura de pantalla, foto (JPG/PNG) o PDF (máx. 4 MB)</p>
                        </div>
                      </>
                    )}
                  </button>

                  {error && (
                    <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3.5 py-2">
                      {error}
                    </p>
                  )}

                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="px-4 py-2.5 rounded-xl bg-white/5 border border-ivory/10 text-xs font-semibold text-ivory/70 hover:text-ivory inline-flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> Volver
                    </button>
                    {mode === 'upgrade' || mode === 'renewal' ? (
                      <button
                        type="button"
                        disabled={!receiptDataUrl || submitting}
                        onClick={handleUpgradeSubmit}
                        className="flex-1 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-45"
                      >
                        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                        {mode === 'renewal' ? 'Enviar comprobante para verificación' : `Confirmar y activar Plan ${plan.name}`}
                      </button>
                    ) : hasPreloadedSignup ? (
                      <button
                        type="button"
                        disabled={!receiptDataUrl || submitting}
                        onClick={() => handleSignupSubmit()}
                        className="flex-1 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-45"
                      >
                        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                        Confirmar y crear mi comercio
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!receiptDataUrl}
                        onClick={() => setStep(3)}
                        className="flex-1 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-45"
                      >
                        Siguiente: Crear mi cuenta <ArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* STEP 3: CREATE ACCOUNT CREDENTIALS (SIGNUP ONLY) */}
              {step === 3 && mode === 'signup' && (
                <form onSubmit={handleSignupSubmit} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-ivory/60 mb-1">Nombre de tu comercio *</label>
                      <input
                        required
                        value={form.storeName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((f) => ({
                            ...f,
                            storeName: val,
                            slug: slugTouched ? f.slug : toSlug(val),
                          }));
                        }}
                        placeholder="Ej: Café Central"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-navy-light border border-gold/20 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-ivory/60 mb-1">Código del comercio (slug) *</label>
                      <input
                        required
                        value={form.slug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setForm((f) => ({ ...f, slug: toSlug(e.target.value) }));
                        }}
                        placeholder="cafe-central"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-navy-light border border-gold/20 text-sm text-ivory font-mono outline-none focus:border-gold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-ivory/60 mb-1">Tu nombre *</label>
                      <input
                        required
                        value={form.adminName}
                        onChange={(e) => setForm((f) => ({ ...f, adminName: e.target.value }))}
                        placeholder="Ej: Lucas Gómez"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-navy-light border border-gold/20 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-ivory/60 mb-1">WhatsApp / Teléfono</label>
                      <input
                        value={form.storePhone}
                        onChange={(e) => setForm((f) => ({ ...f, storePhone: e.target.value }))}
                        placeholder="+54 9 11 ..."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-navy-light border border-gold/20 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-ivory/60 mb-1">Email de acceso *</label>
                      <input
                        type="email"
                        required
                        value={form.adminEmail}
                        onChange={(e) => setForm((f) => ({ ...f, adminEmail: e.target.value }))}
                        placeholder="vos@tucomercio.com"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-navy-light border border-gold/20 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-ivory/70 mb-1">Contraseña *</label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={form.adminPassword}
                        onChange={(e) => setForm((f) => ({ ...f, adminPassword: e.target.value }))}
                        placeholder="Mínimo 8 caracteres"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-navy-light border border-gold/20 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                    <label className="flex items-start gap-2.5 text-xs text-ivory/75 cursor-pointer select-none pt-1">
                      <input
                        type="checkbox"
                        required
                        className="mt-0.5 w-4 h-4 rounded accent-gold cursor-pointer"
                      />
                      <span>
                        Acepto los{' '}
                        <a href="/terminos" target="_blank" rel="noopener noreferrer" className="text-gold underline hover:text-gold-light">
                          Términos y Condiciones
                        </a>{' '}
                        y la{' '}
                        <a href="/privacidad" target="_blank" rel="noopener noreferrer" className="text-gold underline hover:text-gold-light">
                          Política de Privacidad
                        </a>{' '}
                        (Ley 25.326).
                      </span>
                    </label>
                  </div>

                  {error && (
                    <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3.5 py-2">
                      {error}
                    </p>
                  )}

                  <div className="flex gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="px-4 py-2.5 rounded-xl bg-white/5 border border-ivory/10 text-xs font-semibold text-ivory/70 hover:text-ivory inline-flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> Volver
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      Crear cuenta con Plan {plan.name}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
