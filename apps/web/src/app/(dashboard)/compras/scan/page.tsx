'use client';

import { useState, useEffect, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';
import {
  Camera, Upload, Loader2, ScanLine, CheckCircle2, XCircle, FileText,
  Plus, Trash2, ShoppingBag, AlertCircle, Check, Package,
} from 'lucide-react';
import api from '@/lib/api';
import { CustomDatePicker } from '@/components/ui/CustomDatePicker';
import { useAuth } from '@/context/AuthContext';
import { toast } from 'sonner';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface ParsedItem {
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  subtotal: number | null;
}

interface ParsedInvoice {
  supplierName: string | null;
  cuit: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  total: number | null;
  items: ParsedItem[];
}

interface ScannedResult {
  id: string;
  confidence: number;
  rawText: string;
  parsed: ParsedInvoice;
  status: string;
}

interface Supplier {
  id: string;
  name: string;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  price: string;
  stock: number;
}

interface ReviewItem {
  productId: string;
  description: string;
  quantity: number;
  unitCost: number;
  expiryDate: string;
}

export default function OcrScanPage() {
  const { subscription } = useAuth();
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [result, setResult] = useState<ScannedResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [step, setStep] = useState<'upload' | 'review' | 'done'>('upload');

  useEffect(() => {
    api.get('/suppliers').then(({ data }) => {
      const list = Array.isArray(data) ? data : data?.data ?? [];
      setSuppliers(list);
    }).catch(() => {});
    api.get('/products', { params: { limit: 9999 } }).then(({ data }) => {
      const list = Array.isArray(data) ? data : data?.data ?? [];
      setProducts(list);
    }).catch(() => {});
  }, []);

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return;
    const file = acceptedFiles[0];
    const reader = new FileReader();

    reader.onload = async () => {
      const base64 = (reader.result as string).split(',')[1];
      const fullBase64 = reader.result as string;
      setImageBase64(fullBase64);
      setScanning(true);

      try {
        const { data } = await api.post('/ocr/scan', { imageBase64: fullBase64 });
        setResult(data);
        setStep('review');

        if (data.parsed?.supplierName && suppliers.length > 0) {
          const match = suppliers.find(
            (s) => s.name.toLowerCase().includes(data.parsed.supplierName.toLowerCase()) ||
                   data.parsed.supplierName.toLowerCase().includes(s.name.toLowerCase()),
          );
          if (match) setSelectedSupplierId(match.id);
        }

        const items: ReviewItem[] = (data.parsed?.items || []).map((item: ParsedItem) => {
          const productMatch = products.find(
            (p) => p.name.toLowerCase().includes(item.description?.toLowerCase() || '') ||
                   item.description?.toLowerCase().includes(p.name.toLowerCase()),
          );
          return {
            productId: productMatch?.id || '',
            description: item.description || '',
            quantity: item.quantity || 1,
            unitCost: item.unitPrice || 0,
            expiryDate: '',
          };
        });
        setReviewItems(items);

        toast.success(`Factura escaneada (${Math.round(data.confidence)}% precisión). Revisá los datos.`);
      } catch (err: any) {
        toast.error(err?.response?.data?.error || 'Error al escanear');
      } finally {
        setScanning(false);
      }
    };

    reader.readAsDataURL(file);
  }, [suppliers, products]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] },
    maxFiles: 1,
    maxSize: 10 * 1024 * 1024,
  });

  const handleConfirm = async () => {
    if (!selectedSupplierId || reviewItems.length === 0) {
      toast.error('Seleccioná un proveedor y al menos un producto');
      return;
    }
    if (reviewItems.some((i) => !i.productId)) {
      toast.error('Asigná un producto a cada item');
      return;
    }

    setConfirming(true);
    try {
      await api.post('/ocr/confirm', {
        id: result!.id,
        supplierId: selectedSupplierId,
        items: reviewItems.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          unitCost: i.unitCost,
          expiryDate: i.expiryDate || undefined,
        })),
        updateCostPrice: true,
      });
      setStep('done');
      toast.success('Compra creada exitosamente. Stock actualizado.');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al confirmar');
    } finally {
      setConfirming(false);
    }
  };

  const handleReset = () => {
    setImageBase64(null);
    setResult(null);
    setSelectedSupplierId('');
    setReviewItems([]);
    setStep('upload');
  };

  if (!subscription?.hasSuppliers) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs">
          <ScanLine className="w-12 h-12 text-ivory/20 mx-auto mb-3" />
          <h2 className="text-ivory font-semibold mb-1">Módulo no habilitado</h2>
          <p className="text-ivory/40 text-sm">Se requiere el módulo de Proveedores y Compras.</p>
        </div>
      </div>
    );
  }

  const supplierTotal = reviewItems.reduce((sum, i) => sum + i.quantity * i.unitCost, 0);

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
          <ScanLine className="w-4 h-4 text-gold" /> Escanear Factura de Compra
        </h2>
        <p className="text-sm text-ivory/40 mt-0.5">Sacá una foto a la factura del proveedor y cargá el stock automáticamente</p>
      </div>

      {step === 'upload' && (
        <div
          {...getRootProps()}
          className={`border-2 border-dashed rounded-3xl p-12 text-center transition-all cursor-pointer ${
            isDragActive
              ? 'border-gold bg-gold/5'
              : 'border-gold/15 bg-navy-light hover:border-gold/30 hover:bg-gold/3'
          }`}
        >
          <input {...getInputProps()} />
          {scanning ? (
            <div className="flex flex-col items-center gap-4">
              <Loader2 className="w-10 h-10 text-gold animate-spin" />
              <p className="text-sm text-ivory/50">Procesando imagen con OCR...</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <div className="w-16 h-16 bg-gold/10 rounded-2xl flex items-center justify-center">
                <Camera className="w-7 h-7 text-gold" />
              </div>
              <div>
                <p className="text-ivory font-semibold">Arrastrá una foto o hacé clic</p>
                <p className="text-xs text-ivory/30 mt-1">Formatos: PNG, JPG, WEBP · Máximo 10 MB</p>
              </div>
              <div className="flex items-center gap-2 px-4 py-2 bg-gold/10 border border-gold/20 text-gold text-sm font-semibold rounded-xl">
                <Upload className="w-4 h-4" /> Subir imagen
              </div>
            </div>
          )}
        </div>
      )}

      {step === 'review' && result && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-gold/10">
                <h3 className="text-sm font-semibold text-ivory flex items-center gap-2">
                  <FileText className="w-3.5 h-3.5 text-gold/60" /> Vista previa
                </h3>
              </div>
              <div className="p-5">
                {imageBase64 && (
                  <img src={imageBase64} alt="Factura" className="w-full rounded-xl border border-gold/10" />
                )}
              </div>
            </div>

            <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-gold/10">
                <h3 className="text-sm font-semibold text-ivory flex items-center gap-2">
                  <ShoppingBag className="w-3.5 h-3.5 text-gold/60" /> Datos detectados
                </h3>
                <span className="text-xs text-ivory/30 mt-0.5">Precisión OCR: {Math.round(result.confidence)}%</span>
              </div>
              <div className="p-5 space-y-3 max-h-[40vh] overflow-y-auto">
                <div>
                  <label className="text-xs text-ivory/50">Proveedor</label>
                  <CustomSelect
                    value={selectedSupplierId}
                    onChange={setSelectedSupplierId}
                    searchable
                    searchPlaceholder="Buscar proveedor..."
                    options={[
                      { value: '', label: 'Seleccionar proveedor...' },
                      ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                    ]}
                    className="mt-1"
                    buttonClassName="!py-2 !px-3"
                  />
                  {result.parsed.supplierName && (
                    <p className="text-[10px] text-ivory/30 mt-0.5">Detectado: {result.parsed.supplierName}</p>
                  )}
                </div>

                {result.parsed.invoiceNumber && (
                  <div className="flex justify-between text-xs">
                    <span className="text-ivory/40">N° Factura: {result.parsed.invoiceNumber}</span>
                    {result.parsed.invoiceDate && (
                      <span className="text-ivory/40">Fecha: {result.parsed.invoiceDate}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-gold/10 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ivory flex items-center gap-2">
                <Package className="w-3.5 h-3.5 text-gold/60" /> Productos ({reviewItems.length})
              </h3>
              <button
                onClick={() => setReviewItems([...reviewItems, { productId: '', description: '', quantity: 1, unitCost: 0, expiryDate: '' }])}
                className="flex items-center gap-1 text-xs text-gold hover:text-gold-light transition-colors"
              >
                <Plus className="w-3 h-3" /> Agregar
              </button>
            </div>

            <div className="p-5 space-y-3">
              {reviewItems.map((item, idx) => (
                <div key={idx} className="flex items-center gap-3 bg-white/3 rounded-xl p-3">
                  <CustomSelect
                    value={item.productId}
                    onChange={(val) => {
                      const updated = [...reviewItems];
                      updated[idx].productId = val;
                      setReviewItems(updated);
                    }}
                    searchable
                    searchPlaceholder="Buscar producto..."
                    options={[
                      { value: '', label: 'Buscar producto...' },
                      ...products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` })),
                    ]}
                    className="flex-1 min-w-0"
                    buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg"
                  />
                  <input
                    type="number"
                    value={item.quantity}
                    onChange={(e) => {
                      const updated = [...reviewItems];
                      updated[idx].quantity = parseInt(e.target.value) || 1;
                      setReviewItems(updated);
                    }}
                    className="w-16 bg-white/5 border border-gold/15 rounded-lg px-2 py-1.5 text-xs text-ivory text-center"
                    placeholder="Cant"
                  />
                  <DecimalInput
                    value={item.unitCost || ''}
                    onChange={(e) => {
                      const updated = [...reviewItems];
                      updated[idx].unitCost = parseFloat(e.target.value) || 0;
                      setReviewItems(updated);
                    }}
                    className="w-24 bg-white/5 border border-gold/15 rounded-lg px-2 py-1.5 text-xs text-ivory text-center"
                    placeholder="$ Costo"
                  />
                  <CustomDatePicker
                    value={item.expiryDate}
                    onChange={(v) => {
                      const updated = [...reviewItems];
                      updated[idx].expiryDate = v;
                      setReviewItems(updated);
                    }}
                    placeholder="Vencimiento"
                    allowClear
                    className="w-36"
                    buttonClassName="!py-1.5 !px-2 !rounded-lg !bg-white/5 !border-gold/15"
                  />
                  <span className="text-xs text-gold font-semibold w-20 text-right">
                    ${(item.quantity * item.unitCost).toLocaleString('es-AR')}
                  </span>
                  <button
                    onClick={() => setReviewItems(reviewItems.filter((_, i) => i !== idx))}
                    className="p-1 text-ivory/30 hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}

              {reviewItems.length > 0 && (
                <div className="flex items-center justify-between pt-3 border-t border-gold/10">
                  <span className="text-sm text-ivory/40">Total estimado</span>
                  <span className="text-lg font-bold text-gold">${supplierTotal.toLocaleString('es-AR')}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-3 justify-end">
            <button
              onClick={handleReset}
              disabled={confirming}
              className="px-4 py-2 bg-white/5 border border-gold/10 text-ivory/60 text-sm font-semibold rounded-xl hover:bg-white/10 transition-colors"
            >
              Cancelar
            </button>
            <button
              onClick={handleConfirm}
              disabled={confirming || !selectedSupplierId || reviewItems.length === 0}
              className="flex items-center gap-2 px-5 py-2 bg-gold text-navy text-sm font-bold rounded-xl hover:bg-gold-light disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {confirming ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Confirmar Compra
            </button>
          </div>
        </div>
      )}

      {step === 'done' && (
        <div className="flex flex-col items-center justify-center py-16 gap-4 bg-navy-light border border-gold/10 rounded-2xl">
          <div className="w-20 h-20 bg-green-500/10 border border-green-500/20 rounded-3xl flex items-center justify-center">
            <Check className="w-10 h-10 text-green-400" />
          </div>
          <div className="text-center">
            <h3 className="text-lg font-bold text-ivory">Compra registrada</h3>
            <p className="text-sm text-ivory/40 mt-1">El stock fue actualizado automáticamente</p>
          </div>
          <button
            onClick={handleReset}
            className="flex items-center gap-2 px-6 py-2.5 bg-gold text-navy text-sm font-bold rounded-xl hover:bg-gold-light transition-colors"
          >
            <Camera className="w-4 h-4" /> Escanear otra factura
          </button>
        </div>
      )}
    </div>
  );
}
