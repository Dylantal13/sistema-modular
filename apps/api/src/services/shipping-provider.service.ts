export type ShippingProviderType = 'NONE' | 'ZIPPIN' | 'ENVIOPACK';

export interface ShippingProviderConfig {
  provider: ShippingProviderType;
  apiKey?: string;
  apiSecret?: string;
  accountId?: string;
  originId?: string;
  originPostalCode?: string;
  defaultWeightGrams?: number;
  defaultLengthCm?: number;
  defaultWidthCm?: number;
  defaultHeightCm?: number;
}

export interface LiveShippingQuote {
  id: string;
  provider: 'ZIPPIN' | 'ENVIOPACK';
  carrier: string;
  serviceName: string;
  deliveryType: 'HOME' | 'BRANCH';
  price: number;
  estimatedDays: string;
  carrierId?: string;
  serviceType?: string;
}

export interface CreateShipmentInput {
  orderNumber: number;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  postalCode: string;
  city?: string;
  declaredValue: number;
  carrierName?: string | null;
  serviceName?: string | null;
  weightGrams?: number;
}

export interface CreateShipmentResult {
  externalId: string;
  trackingNumber: string | null;
  labelUrl: string | null;
  carrier: string;
}

function zippinAuthHeader(apiKey: string, apiSecret: string): string {
  return `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}`;
}

async function getEnviopackToken(apiKey: string, apiSecret: string): Promise<string> {
  const res = await fetch('https://api.enviopack.com/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ 'api-key': apiKey, 'secret-key': apiSecret }).toString(),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json?.token) {
    throw new Error(json?.message || 'Credenciales de Envíopack inválidas');
  }
  return String(json.token);
}

/**
 * Valida las credenciales contra la API real de Zippin o Envíopack.
 */
export async function testShippingProviderConnection(
  cfg: ShippingProviderConfig,
): Promise<{ ok: boolean; message: string }> {
  if (cfg.provider === 'NONE') {
    return { ok: false, message: 'Seleccioná Zippin o Envíopack para probar la conexión.' };
  }
  if (!cfg.apiKey?.trim() || !cfg.apiSecret?.trim()) {
    return { ok: false, message: 'Completá API Key y Secret Key antes de probar.' };
  }

  try {
    if (cfg.provider === 'ZIPPIN') {
      const res = await fetch('https://api.zippin.com.ar/v2/addresses', {
        headers: {
          Authorization: zippinAuthHeader(cfg.apiKey.trim(), cfg.apiSecret.trim()),
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        const errBody: any = await res.json().catch(() => ({}));
        return {
          ok: false,
          message: errBody?.message || `Zippin rechazó las credenciales (HTTP ${res.status}).`,
        };
      }
      return { ok: true, message: 'Conexión exitosa con Zippin.' };
    }

    if (cfg.provider === 'ENVIOPACK') {
      await getEnviopackToken(cfg.apiKey.trim(), cfg.apiSecret.trim());
      return { ok: true, message: 'Conexión exitosa con Envíopack.' };
    }

    return { ok: false, message: 'Proveedor no soportado.' };
  } catch (err: any) {
    return { ok: false, message: err?.message || 'No se pudo conectar con el proveedor de envíos.' };
  }
}

/**
 * Cotiza opciones reales de envío por Código Postal en Zippin o Envíopack.
 */
export async function quoteLiveShipping(
  cfg: ShippingProviderConfig | null | undefined,
  params: { postalCode: string; declaredValue: number; weightGrams?: number },
): Promise<LiveShippingQuote[]> {
  if (!cfg || cfg.provider === 'NONE' || !cfg.apiKey || !cfg.apiSecret) return [];
  const cp = params.postalCode.replace(/\D/g, '');
  if (cp.length < 4) return [];

  const weightGrams = Math.max(100, params.weightGrams || cfg.defaultWeightGrams || 500);
  const length = Math.max(5, cfg.defaultLengthCm || 20);
  const width = Math.max(5, cfg.defaultWidthCm || 15);
  const height = Math.max(2, cfg.defaultHeightCm || 10);
  const declared = Math.max(100, Math.round(params.declaredValue || 1000));

  try {
    if (cfg.provider === 'ZIPPIN') {
      if (!cfg.accountId || !cfg.originId) return [];
      const res = await fetch('https://api.zippin.com.ar/v2/shipments/quote', {
        method: 'POST',
        headers: {
          Authorization: zippinAuthHeader(cfg.apiKey, cfg.apiSecret),
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          account_id: cfg.accountId,
          origin_id: cfg.originId,
          declared_value: declared,
          items: [
            {
              weight: weightGrams,
              height,
              width,
              length,
              description: 'Pedido Tienda Online',
              classification_id: 1,
            },
          ],
          destination: {
            zipcode: cp,
          },
        }),
      });
      if (!res.ok) return [];
      const json: any = await res.json().catch(() => ({}));
      const results: any[] = Array.isArray(json?.all_results) ? json.all_results : [];
      return results
        .filter((r) => r?.amounts?.price_incl_tax != null || r?.amounts?.price != null)
        .slice(0, 6)
        .map((r, idx): LiveShippingQuote => {
          const price = Math.round(Number(r.amounts?.price_incl_tax ?? r.amounts?.price ?? 0));
          const daysMin = r.delivery_time?.min;
          const daysMax = r.delivery_time?.max;
          const estimatedDays =
            daysMin && daysMax
              ? daysMin === daysMax
                ? `${daysMin} día${daysMin > 1 ? 's' : ''}`
                : `${daysMin} a ${daysMax} días`
              : '2 a 5 días';
          const isBranch = String(r.service_type || '').includes('pickup');
          return {
            id: `zippin-${r.carrier?.id ?? idx}-${r.service_type ?? 'std'}`,
            provider: 'ZIPPIN',
            carrier: String(r.carrier?.name || 'Correo'),
            serviceName: isBranch ? 'Retiro en sucursal' : 'Envío a domicilio',
            deliveryType: isBranch ? 'BRANCH' : 'HOME',
            price,
            estimatedDays,
            carrierId: r.carrier?.id ? String(r.carrier.id) : undefined,
            serviceType: r.service_type ? String(r.service_type) : undefined,
          };
        })
        .sort((a, b) => a.price - b.price);
    }

    if (cfg.provider === 'ENVIOPACK') {
      const token = await getEnviopackToken(cfg.apiKey, cfg.apiSecret);
      const pesoKg = (weightGrams / 1000).toFixed(2);
      const paquete = `${height}x${width}x${length}`;
      const qs = new URLSearchParams({
        access_token: token,
        provincia: 'C',
        codigo_postal: cp,
        peso: pesoKg,
        paquetes: paquete,
        ...(cfg.originPostalCode ? { codigo_postal_origen: cfg.originPostalCode.replace(/\D/g, '') } : {}),
      });
      const res = await fetch(`https://api.enviopack.com/cotizar/precio/a-domicilio?${qs.toString()}`);
      if (!res.ok) return [];
      const list: any = await res.json().catch(() => []);
      if (!Array.isArray(list)) return [];
      return list
        .filter((r) => r?.valor != null)
        .slice(0, 6)
        .map((r, idx): LiveShippingQuote => {
          const hrs = Number(r.horas_entrega || 72);
          const days = Math.max(1, Math.round(hrs / 24));
          return {
            id: `enviopack-${r.correo?.id ?? idx}-${r.servicio ?? 'N'}`,
            provider: 'ENVIOPACK',
            carrier: String(r.correo?.nombre || r.correo?.id || 'Correo'),
            serviceName: r.servicio === 'P' ? 'Prioritario a domicilio' : 'Estándar a domicilio',
            deliveryType: 'HOME',
            price: Math.round(Number(r.valor)),
            estimatedDays: `${days} a ${days + 2} días`,
            carrierId: r.correo?.id ? String(r.correo.id) : undefined,
            serviceType: r.servicio ? String(r.servicio) : 'N',
          };
        })
        .sort((a, b) => a.price - b.price);
    }
  } catch (err) {
    console.warn('[ShippingQuote]', err);
  }
  return [];
}

/**
 * Crea un envío real en Zippin o Envíopack y devuelve externalId, tracking y URL de etiqueta PDF.
 */
export async function createLiveShipment(
  cfg: ShippingProviderConfig,
  input: CreateShipmentInput,
): Promise<CreateShipmentResult> {
  if (cfg.provider === 'NONE' || !cfg.apiKey || !cfg.apiSecret) {
    throw new Error('No tenés un proveedor de correos configurado en Tienda Online.');
  }
  const cp = input.postalCode.replace(/\D/g, '');
  if (cp.length < 4) {
    throw new Error('El pedido no tiene un Código Postal válido en la dirección de envío.');
  }

  const weightGrams = Math.max(100, input.weightGrams || cfg.defaultWeightGrams || 500);
  const length = Math.max(5, cfg.defaultLengthCm || 20);
  const width = Math.max(5, cfg.defaultWidthCm || 15);
  const height = Math.max(2, cfg.defaultHeightCm || 10);

  if (cfg.provider === 'ZIPPIN') {
    if (!cfg.accountId || !cfg.originId) {
      throw new Error('Falta configurar Account ID u Origin ID de Zippin.');
    }
    const res = await fetch('https://api.zippin.com.ar/v2/shipments', {
      method: 'POST',
      headers: {
        Authorization: zippinAuthHeader(cfg.apiKey, cfg.apiSecret),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        account_id: cfg.accountId,
        origin_id: cfg.originId,
        external_id: `PED-${input.orderNumber}`,
        declared_value: Math.max(100, Math.round(input.declaredValue)),
        service_type: 'standard_delivery',
        items: [
          {
            weight: weightGrams,
            height,
            width,
            length,
            description: `Pedido #${input.orderNumber}`,
            classification_id: 1,
          },
        ],
        destination: {
          name: input.customerName || 'Cliente',
          phone: input.customerPhone || '',
          street: input.deliveryAddress,
          city: input.city || '',
          zipcode: cp,
        },
      }),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.message || `Zippin no pudo crear el envío (HTTP ${res.status})`);
    }
    const shipmentId = String(json.id || json.shipment_id || '');
    return {
      externalId: shipmentId,
      trackingNumber: json.tracking_external || json.tracking_number || shipmentId || null,
      labelUrl: shipmentId ? `https://api.zippin.com.ar/v2/shipments/${shipmentId}/documentation?what=label&format=pdf` : null,
      carrier: json.carrier?.name || input.carrierName || 'Zippin',
    };
  }

  if (cfg.provider === 'ENVIOPACK') {
    const token = await getEnviopackToken(cfg.apiKey, cfg.apiSecret);
    const orderRes = await fetch(`https://api.enviopack.com/pedidos?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id_externo: `PED-${input.orderNumber}`,
        nombre: input.customerName || 'Cliente',
        apellido: '-',
        telefono: input.customerPhone || '',
        monto: Math.max(1, Math.round(input.declaredValue)),
        fecha_alta: new Date().toISOString().slice(0, 19).replace('T', ' '),
        pagado: true,
      }),
    });
    const orderJson: any = await orderRes.json().catch(() => ({}));
    if (!orderRes.ok || !orderJson?.id) {
      throw new Error(orderJson?.message || `Envíopack no pudo crear el pedido (HTTP ${orderRes.status})`);
    }
    const pedidoId = String(orderJson.id);
    const envioRes = await fetch(`https://api.enviopack.com/envios?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pedido: pedidoId,
        modalidad: 'D',
        servicio: 'N',
        destinatario: input.customerName || 'Cliente',
        calle: input.deliveryAddress,
        numero: 'S/N',
        codigo_postal: cp,
        localidad: input.city || 'Argentina',
        provincia: 'C',
        paquetes: [{ alto: height, ancho: width, largo: length, peso: Number((weightGrams / 1000).toFixed(2)) }],
      }),
    });
    const envioJson: any = await envioRes.json().catch(() => ({}));
    if (!envioRes.ok || !envioJson?.id) {
      throw new Error(envioJson?.message || `Envíopack creó el pedido #${pedidoId} pero falló al generar el envío`);
    }
    const envioId = String(envioJson.id);
    return {
      externalId: envioId,
      trackingNumber: envioJson.tracking_number || envioId,
      labelUrl: `https://api.enviopack.com/envios/${envioId}/etiqueta?access_token=${encodeURIComponent(token)}`,
      carrier: envioJson.correo?.nombre || input.carrierName || 'Envíopack',
    };
  }

  throw new Error('Proveedor de envíos no soportado');
}
