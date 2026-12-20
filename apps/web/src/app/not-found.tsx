import ErrorStatusView from '@/components/ui/ErrorStatusView';

export default function NotFoundPage() {
  return (
    <ErrorStatusView
      code={404}
      title="No encontramos esta página"
      description="La dirección que ingresaste no existe, cambió de lugar o fue eliminada."
      hint="Verificá que la URL esté bien escrita o volvé al panel principal de Prisma POS."
      primaryAction={{ label: 'Ir al Inicio', href: '/dashboard', icon: 'home' }}
    />
  );
}
