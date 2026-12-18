'use client';

import { useState, useEffect } from 'react';
import { Palette, Save, RotateCcw, Loader2, Check, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { DEFAULT_THEME_ACCENT, applyThemeAccentColor } from '@/lib/theme-accent';

export default function ThemeColorsCard() {
  const { tenant, refreshSession } = useAuth();
  const [color, setColor] = useState<string>(tenant?.themeAccentColor || DEFAULT_THEME_ACCENT);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const initial = tenant?.themeAccentColor || DEFAULT_THEME_ACCENT;
    setColor(initial);
  }, [tenant?.themeAccentColor]);

  const handleColorChange = (next: string) => {
    setColor(next);
    if (/^#[0-9a-f]{6}$/i.test(next)) {
      applyThemeAccentColor(next);
    }
  };

  const handleReset = async () => {
    setColor(DEFAULT_THEME_ACCENT);
    applyThemeAccentColor(null);
    setSaving(true);
    try {
      await api.patch('/auth/tenant', { themeAccentColor: null });
      await refreshSession();
      toast.success('Paleta restaurada al dorado original');
    } catch {
      toast.error('No se pudo restaurar el color');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!/^#[0-9a-f]{6}$/i.test(color)) {
      toast.error('Ingresá un color hexadecimal válido (ej. #38bdf8)');
      return;
    }
    setSaving(true);
    try {
      await api.patch('/auth/tenant', { themeAccentColor: color });
      applyThemeAccentColor(color);
      await refreshSession();
      toast.success('Color del sistema guardado para todo tu comercio');
    } catch {
      toast.error('No se pudo guardar el color');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-gold/10 flex items-center gap-2.5">
        <Palette className="w-4 h-4 text-gold" />
        <div>
          <h3 className="text-sm font-semibold text-ivory">Paleta de colores del sistema</h3>
          <p className="text-[11px] text-ivory/45">
            Personalizá el color principal de botones, totales, pestañas activas e íconos en todo tu POS y panel.
          </p>
        </div>
      </div>

      <div className="p-5 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* Selector de color único con muestra en vivo */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-navy/70 border border-ivory/10">
          <label className="relative w-16 h-16 rounded-2xl overflow-hidden border-2 border-ivory/20 cursor-pointer shrink-0 shadow-lg">
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_THEME_ACCENT}
              onChange={(e) => handleColorChange(e.target.value)}
              className="absolute -inset-2 w-24 h-24 cursor-pointer border-0 bg-transparent"
            />
          </label>
          <div className="flex-1 space-y-2">
            <p className="text-xs font-bold text-ivory">Color principal de tu negocio</p>
            <p className="text-[11px] text-ivory/50">
              Tocá el cuadrado de color para elegir cualquier tono de la paleta. Los cambios se previsualizan al instante en toda la pantalla.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={color}
                maxLength={7}
                onChange={(e) => handleColorChange(e.target.value)}
                placeholder="#f5ba46"
                className="w-28 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory font-mono uppercase outline-none"
              />
              <button
                type="button"
                disabled={saving}
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/70 hover:text-ivory transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restaurar original
              </button>
            </div>
          </div>
        </div>

        {/* Muestra en vivo de componentes */}
        <div className="space-y-2 flex flex-col justify-between p-4 rounded-xl bg-navy/70 border border-ivory/10">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ivory/45">
            Muestra en vivo
          </p>
          <div className="rounded-xl bg-navy border border-gold/25 p-4 flex flex-wrap items-center justify-between gap-3 my-auto">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gold/15 border border-gold/35 flex items-center justify-center text-gold">
                <ShoppingCart className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-ivory">Pedido #014</p>
                <p className="text-xs font-extrabold text-gold tabular-nums">$ 24.500</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold/15 border border-gold/35 text-gold text-[11px] font-bold">
                <Check className="w-3 h-3" /> Activo
              </span>
              <span className="px-4 py-2 rounded-xl bg-gold text-navy text-xs font-extrabold shadow-md shadow-gold/20">
                Cobrar venta
              </span>
            </div>
          </div>
        </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-ivory/10">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-50 transition-colors"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Guardar color
          </button>
        </div>
      </div>
    </div>
  );
}
