import ErrorStatusView from '@/components/ui/ErrorStatusView';

export default function ForbiddenPage() {
  return (
    <ErrorStatusView
      code={403}
      title="No tenés permiso para entrar acá"
      description="Esta sección está restringida para tu rol o no está habilitada en tu plan actual."
      hint="Si necesitás acceso, pedile al administrador del comercio que habilite este módulo para tu usuario."
      primaryAction={{ label: 'Ir al Inicio', href: '/dashboard', icon: 'home' }}
    />
  );
}
