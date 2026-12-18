'use client';

import {
  WheatOff,
  Leaf,
  Sprout,
  MilkOff,
  HeartPulse,
  Flame,
  AlertTriangle,
  Sparkles,
  Tag,
} from 'lucide-react';
import { getTagBadgeClasses } from '@/lib/color-system';

export function TagIcon({ tag, className = 'w-3 h-3 shrink-0' }: { tag: string; className?: string }) {
  const norm = tag.trim().toLowerCase();
  if (norm === 'sin tacc') return <WheatOff className={className} />;
  if (norm === 'vegano') return <Leaf className={className} />;
  if (norm === 'vegetariano' || norm === 'veggie') return <Sprout className={className} />;
  if (norm === 'sin lactosa') return <MilkOff className={className} />;
  if (norm === 'sin azúcar' || norm === 'sin azucar') return <HeartPulse className={className} />;
  if (norm === 'picante') return <Flame className={className} />;
  if (norm === 'con alérgenos' || norm === 'con alergenos') return <AlertTriangle className={className} />;
  if (norm === 'destacado') return <Sparkles className={className} />;
  return <Tag className={className} />;
}

export function ProductTagBadge({
  tag,
  size = 'sm',
}: {
  tag: string;
  size?: 'xs' | 'sm';
}) {
  const cls = getTagBadgeClasses(tag);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border font-semibold ${
        size === 'xs' ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
      } ${cls}`}
    >
      <TagIcon tag={tag} className={size === 'xs' ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
      {tag}
    </span>
  );
}
