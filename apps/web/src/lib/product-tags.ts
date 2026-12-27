export const PROTECTED_DIETARY_TAGS = [
  'Sin TACC',
  'Vegano',
  'Vegetariano',
  'Sin Lactosa',
  'Sin Azúcar',
  'Picante',
  'Con Alérgenos',
] as const;

const PROTECTED_TAG_SET = new Set(
  PROTECTED_DIETARY_TAGS.map((t) => t.toLowerCase()),
);

export function isProtectedSystemTag(tag: string): boolean {
  return PROTECTED_TAG_SET.has(tag.trim().toLowerCase());
}

export const DEFAULT_TAGS_BY_PROFILE: Record<string, string[]> = {
  GASTRONOMY: [...PROTECTED_DIETARY_TAGS, 'Destacado', 'Casero', 'Nuevo'],
  RETAIL:     ['Destacado', 'Nuevo', 'Más vendido', 'Últimas unidades', 'Importado'],
  SERVICES:   ['Destacado', 'Más elegido', 'Express', 'Nuevo'],
  HYBRID:     [...PROTECTED_DIETARY_TAGS, 'Destacado', 'Nuevo', 'Más vendido'],
};

export function getDefaultTagsForProfile(businessProfile?: string | null): string[] {
  const key = (businessProfile || 'GASTRONOMY').toUpperCase();
  return DEFAULT_TAGS_BY_PROFILE[key] ?? DEFAULT_TAGS_BY_PROFILE.GASTRONOMY;
}

/** Marcador interno cuando el comercio borró explícitamente todas sus etiquetas (evita que reaparezcan las por defecto) */
export const EMPTY_TAGS_SENTINEL = '__EMPTY__';

export function getTenantProductTags(
  customProductTags?: string[] | null,
  businessProfile?: string | null,
  includeProtectedFoodTags?: boolean,
): string[] {
  const profile = (businessProfile || 'GASTRONOMY').toUpperCase();
  const shouldIncludeProtected =
    includeProtectedFoodTags ?? (profile === 'GASTRONOMY' || profile === 'HYBRID');

  const isExplicitlyCleared =
    Array.isArray(customProductTags) &&
    customProductTags.includes(EMPTY_TAGS_SENTINEL);

  const cleanedCustom = Array.isArray(customProductTags)
    ? customProductTags.filter((t) => t && t !== EMPTY_TAGS_SENTINEL)
    : [];

  const base = isExplicitlyCleared
    ? cleanedCustom
    : cleanedCustom.length > 0
      ? cleanedCustom
      : getDefaultTagsForProfile(businessProfile);

  if (!shouldIncludeProtected) return base;

  // Garantiza que las etiquetas protegidas del sistema estén siempre presentes y primero, sin duplicados
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const tag of [...PROTECTED_DIETARY_TAGS, ...base]) {
    const norm = tag.trim().toLowerCase();
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    merged.push(tag);
  }
  return merged;
}
