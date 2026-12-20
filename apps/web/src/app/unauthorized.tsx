import ErrorStatusView from '@/components/ui/ErrorStatusView';

export default function UnauthorizedPage() {
  return (
    <ErrorStatusView
      code={401}
      title="Tenés que iniciar sesión"
      description="Tu sesión venció o todavía no ingresaste con tu usuario y clave."
      hint="Volvé a iniciar sesión para retomar tus operaciones con total seguridad."
      primaryAction={{ label: 'Iniciar sesión', href: '/login', icon: 'login' }}
    />
  );
}
