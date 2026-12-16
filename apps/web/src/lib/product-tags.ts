export const DEFAULT_TAGS_BY_PROFILE: Record<string, string[]> = {
  GASTRONOMY: ['Destacado', 'Veggie', 'Sin TACC', 'Picante', 'Casero', 'Nuevo'],
  RETAIL:     ['Destacado', 'Nuevo', 'Más vendido', 'Últimas unidades', 'Importado'],
  SERVICES:   ['Destacado', 'Más elegido', 'Express', 'Nuevo'],
  HYBRID:     ['Destacado', 'Nuevo', 'Más vendido', 'Veggie', 'Sin TACC'],
};

export function getDefaultTagsForProfile(businessProfile?: string | null): string[] {
  const key = (businessProfile || 'GASTRONOMY').toUpperCase();
  return DEFAULT_TAGS_BY_PROFILE[key] ?? DEFAULT_TAGS_BY_PROFILE.GASTRONOMY;
}

export function getTenantProductTags(
  customProductTags?: string[] | null,
  businessProfile?: string | null,
): string[] {
  if (Array.isArray(customProductTags) && customProductTags.length > 0) {
    return customProductTags;
  }
  return getDefaultTagsForProfile(businessProfile);
}
