import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function TerminosPage() {
  return (
    <div className="min-h-screen bg-navy text-ivory">
      <nav className="border-b border-gold/10 px-6 py-3">
        <Link href="/" className="flex items-center gap-2 text-sm text-ivory/50 hover:text-ivory transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio
        </Link>
      </nav>
      <div className="max-w-3xl mx-auto px-6 py-16">
        <h1 className="text-3xl font-extrabold text-ivory mb-2">Términos y Condiciones</h1>
        <p className="text-xs text-ivory/40 mb-10">Última actualización: Junio 2026</p>
        <div className="space-y-6 text-sm text-ivory/50 leading-relaxed">
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">1. Aceptación de los Términos</h2>
            <p>Al acceder y utilizar Sistema Modular, aceptás estar sujeto a estos Términos y Condiciones. Si no estás de acuerdo, no utilices el servicio.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">2. Descripción del Servicio</h2>
            <p>Sistema Modular es una plataforma SaaS (Software as a Service) de gestión integral para comercios minoristas. El servicio se proporciona "tal cual" y puede estar sujeto a modificaciones, actualizaciones o interrupciones temporales por mantenimiento.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">3. Cuentas de Usuario</h2>
            <p>Sos responsable de mantener la confidencialidad de tus credenciales de acceso. Cada cuenta es personal e intransferible. El administrador del comercio es responsable de gestionar los accesos de sus empleados.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">4. Planes y Pagos</h2>
            <p>Los precios de los planes están publicados en la página de precios. Nos reservamos el derecho de modificar los precios con aviso previo de 30 días. Los pagos se procesan mensualmente y podés cancelar en cualquier momento.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">5. Facturación ARCA/AFIP</h2>
            <p>El módulo de facturación electrónica utiliza los Web Services oficiales de ARCA (AFIP). Sistema Modular no se hace responsable por la indisponibilidad de los servidores de ARCA ni por errores en la emisión de comprobantes derivados de credenciales fiscales incorrectas o vencidas.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">6. Limitación de Responsabilidad</h2>
            <p>Sistema Modular no será responsable por daños indirectos, incidentales o consecuentes derivados del uso del servicio. Nuestra responsabilidad total se limita al monto pagado por el servicio en los últimos 3 meses.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">7. Ley Aplicable</h2>
            <p>Estos términos se rigen por las leyes de la República Argentina. Cualquier disputa será resuelta ante los tribunales ordinarios de la Ciudad de Buenos Aires.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
