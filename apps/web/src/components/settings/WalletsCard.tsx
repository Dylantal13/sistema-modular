'use client';

import { confirmDialog } from '@/components/ui/ConfirmDialog';

import { useEffect, useState, useCallback } from 'react';
import {
  CreditCard, Plus, ExternalLink, Trash2, Check, X, Loader2, Landmark, Power,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

interface WalletProviderMeta {
  key: string;
  name: string;
  subtitle: string;
  supportsOAuth: boolean;
  oauthReady: boolean;
}

interface WalletAccountItem {
  id: string;
  provider: string;
  label: string;
  isActive: boolean;
  status: 'CONNECTED' | 'PENDING' | 'DISCONNECTED' | string;
  accountIdentifier?: string | null;
  hasCredentials: boolean;
  config?: {
    posEnabled?: boolean;
    onlineEnabled?: boolean;
    pointEnabled?: boolean;
    alias?: string;
    cbu?: string;
    holderName?: string;
  } | null;
}

export default function WalletsPage() {
  const [providers, setProviders] = useState<WalletProviderMeta[]>([]);
  const [accounts, setAccounts] = useState<WalletAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Modal agregar cuenta
  const [addProvider, setAddProvider] = useState<WalletProviderMeta | null>(null);
  const [label, setLabel] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [alias, setAlias] = useState('');
  const [cbu, setCbu] = useState('');
  const [holderName, setHolderName] = useState('');
  const [posEnabled, setPosEnabled] = useState(true);
  const [onlineEnabled, setOnlineEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{ providers: WalletProviderMeta[]; accounts: WalletAccountItem[] }>('/wallets');
      setProviders(data.providers ?? []);
      setAccounts(data.accounts ?? []);
    } catch {
      toast.error('No se pudieron cargar las billeteras');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openAddModal = (p: WalletProviderMeta) => {
    setAddProvider(p);
    setLabel('');
    setIdentifier('');
    setAccessToken('');
    setAlias('');
    setCbu('');
    setHolderName('');
    setPosEnabled(true);
    setOnlineEnabled(true);
  };

  const handleOAuthLogin = async (p: WalletProviderMeta) => {
    setBusyId(`oauth:${p.key}`);
    try {
      const { data } = await api.post<{ ready: boolean; url?: string; message?: string }>(`/wallets/${p.key}/connect-link`);
      if (data.ready && data.url) {
        window.open(data.url, '_blank', 'noopener,noreferrer');
      } else {
        toast.info(data.message || `Cargá una cuenta manual de ${p.name} mientras se habilita el inicio de sesión automático.`);
        openAddModal(p);
      }
    } catch {
      toast.error('No se pudo abrir el inicio de sesión de la billetera');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addProvider || !label.trim()) return;
    setSaving(true);
    try {
      const isBank = addProvider.key === 'BANK_TRANSFER';
      await api.post('/wallets', {
        provider: addProvider.key,
        label: label.trim(),
        accountIdentifier: isBank ? (alias.trim() || cbu.trim() || undefined) : (identifier.trim() || undefined),
        accessToken: !isBank && accessToken.trim() ? accessToken.trim() : undefined,
        activateNow: true,
        config: {
          posEnabled,
          onlineEnabled,
          ...(isBank ? { alias: alias.trim() || undefined, cbu: cbu.trim() || undefined, holderName: holderName.trim() || undefined } : {}),
        },
      });
      toast.success(`Cuenta agregada en ${addProvider.name}`);
      setAddProvider(null);
      await load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al guardar la cuenta');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (acc: WalletAccountItem) => {
    setBusyId(acc.id);
    try {
      await api.patch(`/wallets/${acc.id}/${acc.isActive ? 'deactivate' : 'activate'}`);
      toast.success(acc.isActive ? `"${acc.label}" pausada` : `"${acc.label}" activada`);
      await load();
    } catch {
      toast.error('No se pudo cambiar el estado');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleChannel = async (acc: WalletAccountItem, field: 'posEnabled' | 'onlineEnabled') => {
    const nextVal = !(acc.config?.[field] ?? true);
    try {
      await api.patch(`/wallets/${acc.id}`, { config: { [field]: nextVal } });
      await load();
    } catch {
      toast.error('No se pudo actualizar el canal');
    }
  };

  const handleDelete = async (acc: WalletAccountItem) => {
    if (!(await confirmDialog({ title: 'Eliminar cuenta', message: `¿Eliminar la cuenta "${acc.label}"?`, confirmLabel: 'Eliminar' }))) return;
    setBusyId(acc.id);
    try {
      await api.delete(`/wallets/${acc.id}`);
      toast.success('Cuenta eliminada');
      await load();
    } catch {
      toast.error('No se pudo eliminar');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl animate-fade-in">
      <div>
        <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-gold" /> Billeteras y Medios de Pago
        </h2>
        <p className="text-xs text-ivory/45 mt-0.5">
          Centralizá todas tus billeteras digitales. Podés cargar varias cuentas por proveedor y mantener una activa.
        </p>
      </div>

      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-ivory/40">
          <Loader2 className="w-4 h-4 animate-spin" /> Cargando billeteras...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {providers.map((p) => {
            const list = accounts.filter((a) => a.provider === p.key);
            const activeAcc = list.find((a) => a.isActive);
            const isBank = p.key === 'BANK_TRANSFER';

            return (
              <div
                key={p.key}
                className="rounded-2xl bg-navy-light border border-ivory/10 p-4 flex flex-col justify-between gap-3.5"
              >
                {/* Header tarjeta */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {isBank ? (
                        <Landmark className="w-4 h-4 text-gold shrink-0" />
                      ) : (
                        <CreditCard className="w-4 h-4 text-gold shrink-0" />
                      )}
                      <h3 className="text-sm font-semibold text-ivory truncate">{p.name}</h3>
                    </div>
                    <p className="text-[11px] text-ivory/45 mt-0.5 leading-snug">{p.subtitle}</p>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                      activeAcc
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                        : 'bg-white/5 border-ivory/10 text-ivory/45'
                    }`}
                  >
                    {activeAcc ? 'Activa' : list.length > 0 ? 'Pausada' : 'Sin cuentas'}
                  </span>
                </div>

                {/* Cuentas cargadas para este proveedor */}
                {list.length > 0 ? (
                  <div className="divide-y divide-ivory/10 rounded-xl border border-ivory/10 bg-navy/40">
                    {list.map((acc) => {
                      const posOn = acc.config?.posEnabled !== false;
                      const webOn = acc.config?.onlineEnabled !== false;
                      return (
                        <div key={acc.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-medium text-ivory truncate">{acc.label}</span>
                              {acc.isActive && (
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" title="Cuenta activa" />
                              )}
                            </div>
                            {acc.accountIdentifier && acc.accountIdentifier !== acc.label ? (
                              <p className="text-[11px] text-ivory/40 truncate">{acc.accountIdentifier}</p>
                            ) : !acc.accountIdentifier ? (
                              <p className="text-[11px] text-ivory/40 truncate">
                                {acc.hasCredentials ? 'Credenciales vinculadas' : 'Pendiente de conexión'}
                              </p>
                            ) : null}
                            {acc.isActive && (
                              <div className="flex items-center gap-1.5 mt-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggleChannel(acc, 'posEnabled')}
                                  className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                                    posOn
                                      ? 'bg-gold/15 border-gold/35 text-gold'
                                      : 'bg-white/5 border-ivory/10 text-ivory/40'
                                  }`}
                                >
                                  POS {posOn ? '✓' : '—'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleChannel(acc, 'onlineEnabled')}
                                  className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                                    webOn
                                      ? 'bg-gold/15 border-gold/35 text-gold'
                                      : 'bg-white/5 border-ivory/10 text-ivory/40'
                                  }`}
                                >
                                  Web / Tienda {webOn ? '✓' : '—'}
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={busyId === acc.id}
                              onClick={() => handleToggleActive(acc)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                acc.isActive
                                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25'
                                  : 'bg-white/5 border-ivory/15 text-ivory/65 hover:text-ivory'
                              }`}
                              title={acc.isActive ? 'Pausar esta cuenta' : 'Activar esta cuenta (desactiva las demás del proveedor)'}
                            >
                              {acc.isActive ? <Check className="w-3 h-3" /> : <Power className="w-3 h-3" />}
                              {acc.isActive ? 'Activa' : 'Activar'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === acc.id}
                              onClick={() => handleDelete(acc)}
                              className="p-1.5 text-ivory/35 hover:text-red-400 rounded-lg hover:bg-red-500/10"
                              title="Eliminar cuenta"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-ivory/35 py-2 border-t border-ivory/10">
                    Todavía no vinculaste ninguna cuenta de {p.name}.
                  </p>
                )}

                {/* Acciones */}
                {(() => {
                  const isProviderEnabled = p.key === 'MERCADO_PAGO' || p.key === 'BANK_TRANSFER';
                  const hasConnectedOAuth =
                    p.supportsOAuth &&
                    list.some((acc) => acc.hasCredentials || acc.status === 'CONNECTED' || acc.isActive);
                  return (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      {p.supportsOAuth ? (
                        hasConnectedOAuth ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                            <Check className="w-3.5 h-3.5" />
                            Cuenta conectada
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!isProviderEnabled || busyId === `oauth:${p.key}`}
                            onClick={() => isProviderEnabled && handleOAuthLogin(p)}
                            className={
                              isProviderEnabled
                                ? 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold text-navy text-xs font-semibold hover:opacity-90 disabled:opacity-50'
                                : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-ivory/10 text-ivory/35 text-xs font-medium cursor-not-allowed'
                            }
                          >
                            {busyId === `oauth:${p.key}` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ExternalLink className="w-3.5 h-3.5" />
                            )}
                            {isProviderEnabled ? `Iniciar sesión en ${p.name}` : 'Próximamente'}
                          </button>
                        )
                      ) : (
                        <span className="text-[11px] text-ivory/40">Sin comisión bancaria</span>
                      )}

                      <button
                        type="button"
                        disabled={!isProviderEnabled}
                        onClick={() => isProviderEnabled && openAddModal(p)}
                        className={
                          isProviderEnabled
                            ? 'inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-medium text-ivory/80'
                            : 'inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-ivory/10 text-xs font-medium text-ivory/30 cursor-not-allowed'
                        }
                      >
                        <Plus className="w-3.5 h-3.5" /> Agregar cuenta
                      </button>
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal minimalista para agregar cuenta */}
      {addProvider && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handleCreateAccount}
            className="bg-navy border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-ivory">Agregar cuenta · {addProvider.name}</h3>
                <p className="text-[11px] text-ivory/45 mt-0.5">
                  Podés cargar varias cuentas y alternar cuál está activa en 1 clic.
                </p>
              </div>
              <button type="button" onClick={() => setAddProvider(null)} className="p-1.5 text-ivory/40 hover:text-ivory rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div>
                <label className="block text-[11px] text-ivory/55 mb-1">Nombre de la cuenta *</label>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  required
                  placeholder="Ej: Cuenta Titular / Caja 1 / Sucursal Centro"
                  className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                />
              </div>

              {addProvider.key === 'BANK_TRANSFER' ? (
                <>
                  <div>
                    <label className="block text-[11px] text-ivory/55 mb-1">Alias</label>
                    <input
                      value={alias}
                      onChange={(e) => setAlias(e.target.value)}
                      placeholder="mi.comercio.mp"
                      className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs font-mono text-ivory outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-ivory/55 mb-1">CBU / CVU (opc.)</label>
                      <input
                        value={cbu}
                        onChange={(e) => setCbu(e.target.value)}
                        placeholder="22 dígitos"
                        className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs font-mono text-ivory outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-ivory/55 mb-1">Titular (opc.)</label>
                      <input
                        value={holderName}
                        onChange={(e) => setHolderName(e.target.value)}
                        placeholder="Razón social / Nombre"
                        className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-[11px] text-ivory/55 mb-1">Email o ID de comercio (opc.)</label>
                    <input
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="cuenta@comercio.com"
                      className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-ivory/55 mb-1">Access Token / API Key (opc. · se guarda cifrado)</label>
                    <input
                      type="password"
                      value={accessToken}
                      onChange={(e) => setAccessToken(e.target.value)}
                      placeholder="Pegá el token si ya lo tenés"
                      className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs font-mono text-ivory outline-none"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center gap-4 pt-1 text-xs text-ivory/75">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={posEnabled} onChange={(e) => setPosEnabled(e.target.checked)} className="accent-gold" />
                  Habilitar en POS
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={onlineEnabled} onChange={(e) => setOnlineEnabled(e.target.checked)} className="accent-gold" />
                  Habilitar en Tienda / Web
                </label>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-ivory/10 flex justify-end gap-2">
              <button type="button" onClick={() => setAddProvider(null)} className="px-4 py-2 text-xs text-ivory/55 hover:text-ivory">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || !label.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold text-navy text-xs font-semibold hover:opacity-90 disabled:opacity-40"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Guardar y activar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
