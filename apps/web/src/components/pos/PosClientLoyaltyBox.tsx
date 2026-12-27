'use client';

import { useState, useEffect, useRef } from 'react';
import {
  UserRound, Search, Plus, X, Award, Gift, Loader2,
} from 'lucide-react';
import api from '@/lib/api';
import ClientFormModal from '@/components/clients/ClientFormModal';
import { CustomSelect } from '@/components/ui/CustomSelect';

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
  onOpenNewClient?: (prefill?: { name?: string; phone?: string }) => void;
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
  onOpenNewClient,
}: PosClientLoyaltyBoxProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PosSelectedClient[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  // Modal compartido de nuevo cliente (fallback si no se delega al padre)
  const [newClientModalOpen, setNewClientModalOpen] = useState(false);
  const [prefillName, setPrefillName] = useState('');
  const [prefillPhone, setPrefillPhone] = useState('');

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

  const openNewClientModal = (prefill?: { name?: string; phone?: string }) => {
    setDropdownOpen(false);
    if (onOpenNewClient) {
      onOpenNewClient(prefill);
      return;
    }
    setPrefillName(prefill?.name ?? '');
    setPrefillPhone(prefill?.phone ?? '');
    setNewClientModalOpen(true);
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
            onClick={() => openNewClientModal()}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-gold hover:text-gold-light transition-colors"
          >
            <Plus className="w-3 h-3" />
            Nuevo cliente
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
              <CustomSelect
                value={selectedRewardId ?? ''}
                onChange={(v) => onSelectRewardId(v || null)}
                searchable={eligibleRewards.length > 5}
                options={[
                  { value: '', label: 'No canjear (guardar puntos para después)' },
                  ...eligibleRewards.map((rw) => ({
                    value: rw.id,
                    label: `${rw.name} (-${rw.pointsCost} pts${
                      rw.applicable
                        ? ` · ahorra ${fmtARS(rw.discountAmount)}`
                        : ` · ${rw.reason || 'no aplica al carrito'}`
                    })`,
                    disabled: !rw.applicable,
                  })),
                ]}
                buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg !bg-navy !border-emerald-500/35"
              />
            </div>
          )}
        </div>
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
                      const trimmed = query.trim();
                      if (trimmed && /^\d+$/.test(trimmed.replace(/[\s+-]/g, ''))) {
                        openNewClientModal({ phone: trimmed });
                      } else {
                        openNewClientModal({ name: trimmed });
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

      {newClientModalOpen && (
        <ClientFormModal
          mode="pos"
          initialName={prefillName}
          initialPhone={prefillPhone}
          onClose={() => setNewClientModalOpen(false)}
          onSaved={(created) => {
            onSelectClient({
              id: created.id,
              customerCode: created.customerCode ?? null,
              name: created.name,
              phone: created.phone ?? null,
              document: created.document ?? null,
              pointsBalance: created.pointsBalance ?? 0,
            });
            onSelectRewardId(null);
            setNewClientModalOpen(false);
            setQuery('');
          }}
        />
      )}
    </div>
  );
}
