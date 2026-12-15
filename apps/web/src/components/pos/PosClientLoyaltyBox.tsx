'use client';

import { useState, useEffect, useRef } from 'react';
import {
  UserRound, Search, Plus, X, Award, Gift, Loader2, Check,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

export interface PosSelectedClient {
  id: string;
  customerCode: string | null;
  name: string;
  phone: string | null;
  document: string | null;
  pointsBalance: number;
}

export interface PosLoyaltyPreview {
  isEnabled: boolean;
  pointsLabel: string;
  currentBalance: number;
  estimatedEarn: number;
  selectedRewardDiscount: number;
  selectedRewardPointsCost: number;
  projectedBalance: number;
  rewards: Array<{
    id: string;
    name: string;
    pointsCost: number;
    rewardType: string;
    hasEnoughPoints: boolean;
    applicable: boolean;
    discountAmount: number;
    reason?: string;
  }>;
}

interface PosClientLoyaltyBoxProps {
  selectedClient: PosSelectedClient | null;
  onSelectClient: (client: PosSelectedClient | null) => void;
  selectedRewardId: string | null;
  onSelectRewardId: (rewardId: string | null) => void;
  cartItems: Array<{ productId: string; categoryId?: string | null; quantity: number; unitPrice: number }>;
  subtotal: number;
  manualDiscount: number;
  onPreviewChange?: (preview: PosLoyaltyPreview | null) => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function PosClientLoyaltyBox({
  selectedClient,
  onSelectClient,
  selectedRewardId,
  onSelectRewardId,
  cartItems,
  subtotal,
  manualDiscount,
  onPreviewChange,
}: PosClientLoyaltyBoxProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PosSelectedClient[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  // Alta rápida de cliente
  const [quickOpen, setQuickOpen] = useState(false);
  const [qName, setQName] = useState('');
  const [qPhone, setQPhone] = useState('');
  const [qDoc, setQDoc] = useState('');
  const [creating, setCreating] = useState(false);

  // Preview de puntos y premios
  const [preview, setPreview] = useState<PosLoyaltyPreview | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // Cerrar dropdown al hacer clic fuera
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Buscar clientes con debounce
  useEffect(() => {
    if (selectedClient) return;
    if (!dropdownOpen && !query.trim()) return;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const { data } = await api.get<PosSelectedClient[]>('/loyalty/clients/search', {
          params: { q: query.trim() },
        });
        setResults(Array.isArray(data) ? data : []);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [query, dropdownOpen, selectedClient]);

  // Calcular preview de puntos y recompensas cuando hay cliente o cambia el carrito
  useEffect(() => {
    if (!selectedClient) {
      setPreview(null);
      onPreviewChange?.(null);
      return;
    }
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post<PosLoyaltyPreview>('/loyalty/preview', {
          clientId: selectedClient.id,
          subtotal,
          manualDiscount,
          redeemRewardId: selectedRewardId,
          items: cartItems,
        });
        if (!alive) return;
        setPreview(data);
        onPreviewChange?.(data);
        // Si la recompensa seleccionada dejó de ser aplicable (ej. sacaron el producto del carrito), limpiar selección
        if (selectedRewardId) {
          const stillOk = data.rewards.find((r) => r.id === selectedRewardId && r.applicable);
          if (!stillOk) onSelectRewardId(null);
        }
      } catch {
        if (!alive) return;
        setPreview(null);
        onPreviewChange?.(null);
      }
    }, 150);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClient?.id, subtotal, manualDiscount, selectedRewardId, JSON.stringify(cartItems)]);

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (qName.trim().length < 2) {
      toast.error('Ingresá el nombre del cliente');
      return;
    }
    if (qPhone.replace(/\D/g, '').length < 6) {
      toast.error('Ingresá un teléfono válido');
      return;
    }
    setCreating(true);
    try {
      const { data } = await api.post<PosSelectedClient & { alreadyExisted?: boolean }>('/loyalty/clients/quick', {
        name: qName.trim(),
        phone: qPhone.trim(),
        document: qDoc.trim() || null,
      });
      onSelectClient(data);
      onSelectRewardId(null);
      setQuickOpen(false);
      setQName('');
      setQPhone('');
      setQDoc('');
      setQuery('');
      setDropdownOpen(false);
      toast.success(
        data.alreadyExisted
          ? `Cliente "${data.name}" encontrado y asignado al ticket`
          : `Cliente "${data.name}" creado y asignado al ticket`,
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo crear el cliente');
    } finally {
      setCreating(false);
    }
  };

  const eligibleRewards = (preview?.rewards ?? []).filter((r) => r.hasEnoughPoints);

  return (
    <div ref={boxRef} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-ivory/55 inline-flex items-center gap-1.5">
          <UserRound className="w-3.5 h-3.5 text-gold" />
          Cliente / Puntos <span className="text-ivory/30 font-normal">(opcional)</span>
        </span>
        {!selectedClient && (
          <button
            type="button"
            onClick={() => { setQuickOpen((v) => !v); setDropdownOpen(false); }}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-gold hover:text-gold-light transition-colors"
          >
            <Plus className="w-3 h-3" />
            {quickOpen ? 'Cerrar' : 'Nuevo rápido'}
          </button>
        )}
      </div>

      {/* Cliente seleccionado */}
      {selectedClient ? (
        <div className="rounded-xl bg-gold/8 border border-gold/25 p-2.5 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-ivory truncate">{selectedClient.name}</span>
                {selectedClient.customerCode && (
                  <span className="px-1.5 py-0.5 rounded bg-navy/80 border border-ivory/10 text-[10px] font-mono text-ivory/60">
                    {selectedClient.customerCode}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-ivory/50 truncate">
                {selectedClient.phone || selectedClient.document || 'Sin teléfono'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                onSelectClient(null);
                onSelectRewardId(null);
                setPreview(null);
                onPreviewChange?.(null);
              }}
              className="p-1 rounded-lg text-ivory/45 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
              title="Quitar cliente del ticket"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Saldo actual y puntos estimados */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-navy/80 border border-gold/25 text-gold font-bold tabular-nums">
              <Award className="w-3 h-3" />
              {selectedClient.pointsBalance} {preview?.pointsLabel ?? 'pts'}
            </span>
            {preview?.isEnabled && preview.estimatedEarn > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold tabular-nums">
                +{preview.estimatedEarn} con este ticket
              </span>
            )}
          </div>

          {/* Canje voluntario de recompensas */}
          {preview?.isEnabled && eligibleRewards.length > 0 && (
            <div className="pt-2 border-t border-gold/15 space-y-1.5">
              <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                <Gift className="w-3 h-3" />
                Canje voluntario disponible
              </label>
              <select
                value={selectedRewardId ?? ''}
                onChange={(e) => onSelectRewardId(e.target.value || null)}
                className="w-full bg-navy border border-emerald-500/35 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
              >
                <option value="">No canjear (guardar puntos para después)</option>
                {eligibleRewards.map((rw) => (
                  <option key={rw.id} value={rw.id} disabled={!rw.applicable}>
                    {rw.name} (-{rw.pointsCost} pts
                    {rw.applicable
                      ? ` · ahorra ${fmtARS(rw.discountAmount)}`
                      : ` · ${rw.reason || 'no aplica al carrito'}`}
                    )
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      ) : quickOpen ? (
        /* Alta rápida inline */
        <form onSubmit={handleQuickCreate} className="rounded-xl bg-navy/80 border border-gold/25 p-3 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              value={qName}
              onChange={(e) => setQName(e.target.value)}
              placeholder="Nombre y apellido *"
              required
              autoFocus
              className="bg-navy-light border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
            />
            <input
              value={qPhone}
              onChange={(e) => setQPhone(e.target.value)}
              placeholder="Teléfono / WhatsApp *"
              required
              className="bg-navy-light border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              value={qDoc}
              onChange={(e) => setQDoc(e.target.value)}
              placeholder="DNI / CUIT (opcional)"
              className="flex-1 bg-navy-light border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
            />
            <button
              type="submit"
              disabled={creating}
              className="px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold inline-flex items-center gap-1 disabled:opacity-50 shrink-0"
            >
              {creating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
              Crear
            </button>
          </div>
        </form>
      ) : (
        /* Buscador de cliente */
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ivory/35 pointer-events-none" />
          <input
            value={query}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => { setQuery(e.target.value); setDropdownOpen(true); }}
            placeholder="Buscar por código, teléfono, nombre o DNI..."
            className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl pl-8 pr-3 py-2 text-xs text-ivory placeholder:text-ivory/30 outline-none transition-colors"
          />
          {dropdownOpen && (
            <div className="absolute left-0 right-0 top-full mt-1 z-40 max-h-52 overflow-y-auto rounded-xl bg-navy border border-gold/25 shadow-2xl divide-y divide-ivory/8">
              {searching ? (
                <div className="px-3 py-3 text-xs text-ivory/45 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" /> Buscando…
                </div>
              ) : results.length === 0 ? (
                <div className="px-3 py-3 text-xs text-ivory/45 flex items-center justify-between gap-2">
                  <span>Sin coincidencias</span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickOpen(true);
                      setDropdownOpen(false);
                      if (query.trim()) {
                        if (/^\d+$/.test(query.replace(/[\s+-]/g, ''))) setQPhone(query.trim());
                        else setQName(query.trim());
                      }
                    }}
                    className="text-gold font-bold hover:underline"
                  >
                    + Crear cliente
                  </button>
                </div>
              ) : (
                results.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      onSelectClient(c);
                      onSelectRewardId(null);
                      setDropdownOpen(false);
                      setQuery('');
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-gold/10 transition-colors flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ivory truncate">
                        {c.name}
                        {c.customerCode && <span className="ml-1.5 text-[10px] font-mono text-ivory/40">{c.customerCode}</span>}
                      </p>
                      <p className="text-[10px] text-ivory/45 truncate">
                        {[c.phone, c.document].filter(Boolean).join(' · ') || 'Sin teléfono'}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-gold/15 border border-gold/30 text-[10px] font-bold text-gold shrink-0 tabular-nums">
                      {c.pointsBalance} pts
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
