export interface ArgentinaProvince {
  code: string;
  name: string;
  rentasLabel: string;
}

export const ARGENTINA_PROVINCES: ArgentinaProvince[] = [
  { code: 'MISIONES', name: 'Misiones', rentasLabel: 'ATM Misiones' },
  { code: 'BUENOS_AIRES', name: 'Buenos Aires', rentasLabel: 'ARBA' },
  { code: 'CABA', name: 'CABA', rentasLabel: 'AGIP' },
  { code: 'CORDOBA', name: 'Córdoba', rentasLabel: 'Rentas Córdoba' },
  { code: 'SANTA_FE', name: 'Santa Fe', rentasLabel: 'API Santa Fe' },
  { code: 'MENDOZA', name: 'Mendoza', rentasLabel: 'ATM Mendoza' },
  { code: 'TUCUMAN', name: 'Tucumán', rentasLabel: 'DGR Tucumán' },
  { code: 'SALTA', name: 'Salta', rentasLabel: 'DGR Salta' },
  { code: 'ENTRE_RIOS', name: 'Entre Ríos', rentasLabel: 'ATER Entre Ríos' },
  { code: 'CORRIENTES', name: 'Corrientes', rentasLabel: 'DGR Corrientes' },
  { code: 'CHACO', name: 'Chaco', rentasLabel: 'ATP Chaco' },
  { code: 'FORMOSA', name: 'Formosa', rentasLabel: 'ATP Formosa' },
  { code: 'SANTIAGO_DEL_ESTERO', name: 'Santiago del Estero', rentasLabel: 'DGR Sgo. del Estero' },
  { code: 'JUJUY', name: 'Jujuy', rentasLabel: 'DPR Jujuy' },
  { code: 'CATAMARCA', name: 'Catamarca', rentasLabel: 'ARCA Catamarca' },
  { code: 'LA_RIOJA', name: 'La Rioja', rentasLabel: 'DGIP La Rioja' },
  { code: 'SAN_JUAN', name: 'San Juan', rentasLabel: 'DGR San Juan' },
  { code: 'SAN_LUIS', name: 'San Luis', rentasLabel: 'DPIP San Luis' },
  { code: 'NEUQUEN', name: 'Neuquén', rentasLabel: 'DPR Neuquén' },
  { code: 'RIO_NEGRO', name: 'Río Negro', rentasLabel: 'ART Río Negro' },
  { code: 'CHUBUT', name: 'Chubut', rentasLabel: 'DGR Chubut' },
  { code: 'SANTA_CRUZ', name: 'Santa Cruz', rentasLabel: 'ASIP Santa Cruz' },
  { code: 'TIERRA_DEL_FUEGO', name: 'Tierra del Fuego', rentasLabel: 'AREF Tierra del Fuego' },
  { code: 'LA_PAMPA', name: 'La Pampa', rentasLabel: 'DGR La Pampa' },
  { code: 'CONVENIO_MULTILATERAL', name: 'Convenio Multilateral', rentasLabel: 'SIFERE' },
];

export function getProvinceInfo(code?: string | null): ArgentinaProvince | null {
  if (!code) return null;
  return ARGENTINA_PROVINCES.find((p) => p.code === code) ?? null;
}
