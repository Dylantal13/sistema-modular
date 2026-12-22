import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Términos y Condiciones',
  description: 'Términos y Condiciones de uso de Prisma POS, derecho de arrepentimiento y baja del servicio conforme a la Ley 24.240.',
  alternates: { canonical: '/terminos' },
};

export default function TerminosPage() {
  return (
    <div className="min-h-screen bg-navy text-ivory">
      <nav className="border-b border-gold/10 px-6 py-3">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-ivory/70 hover:text-ivory transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio
        </Link>
      </nav>
      <div className="max-w-3xl mx-auto px-6 py-16">
        <h1 className="text-3xl font-extrabold text-ivory mb-2">Términos y Condiciones</h1>
        <p className="text-xs text-ivory/65 mb-10">Última actualización: Diciembre 2026 · Prisma POS (Helm Devs)</p>
        <div className="space-y-6 text-sm text-ivory/75 leading-relaxed">
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">1. Aceptación de los Términos</h2>
            <p>Al registrarte y utilizar <strong>Prisma POS</strong> (operado por Helm Devs), aceptás estos Términos y Condiciones y nuestra <Link href="/privacidad" className="text-gold hover:text-gold-light underline">Política de Privacidad</Link>. Si no estás de acuerdo, no utilices el servicio.</p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">2. Descripción del Servicio</h2>
            <p>Prisma POS es una plataforma SaaS de punto de venta, control de caja, inventario, carta digital y facturación electrónica ARCA/AFIP para comercios y PyMEs de la República Argentina.</p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">3. Cuentas de Usuario y Seguridad</h2>
            <p>Cada comercio es responsable de mantener la confidencialidad de sus credenciales de acceso y de gestionar los roles y permisos de sus empleados desde el panel de administración.</p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">4. Planes, Precios y Baja del Servicio</h2>
            <p>Los precios vigentes están publicados en pesos argentinos (ARS) en la sección de planes sin comisiones por venta. Cualquier actualización de tarifas se informará con al menos 30 días de anticipación. Podés solicitar la <strong>baja del servicio en cualquier momento</strong> sin penalidades ni trámites presenciales escribiendo a <a href="mailto:consultas@helmdevs.com.ar?subject=Solicitud%20de%20Baja%20-%20Prisma%20POS" className="text-gold hover:text-gold-light underline">consultas@helmdevs.com.ar</a> (Resolución SCI 316/2018).</p>
          </section>

          <section id="arrepentimiento">
            <h2 className="text-lg font-semibold text-ivory mb-3">5. Derecho de Arrepentimiento (Ley 24.240 art. 34)</h2>
            <p>Conforme al artículo 34 de la Ley N° 24.240 de Defensa del Consumidor y la Resolución SCI 424/2020, tenés derecho a revocar la contratación dentro de los <strong>10 días corridos</strong> contados desde la contratación o puesta a disposición del servicio, sin responsabilidad alguna y con reintegro total de lo abonado, solicitándolo en <a href="mailto:consultas@helmdevs.com.ar?subject=Bot%C3%B3n%20de%20Arrepentimiento%20-%20Prisma%20POS" className="text-gold hover:text-gold-light underline">consultas@helmdevs.com.ar</a>.</p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">6. Facturación Electrónica ARCA / AFIP</h2>
            <p>El módulo de facturación se conecta con los Web Services oficiales de ARCA (AFIP). Prisma POS no es responsable por caídas de los servidores de ARCA ni por certificados vencidos o datos fiscales mal configurados por el comercio.</p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">7. Defensa de las y los Consumidores y Jurisdicción</h2>
            <p>
              Estos términos se rigen por las leyes de la República Argentina. Para reclamos ante la autoridad de defensa del consumidor podés ingresar en{' '}
              <a href="https://www.argentina.gob.ar/produccion/defensadelconsumidor/formulario" target="_blank" rel="noopener noreferrer" className="text-gold hover:text-gold-light underline">
                Defensa de las y los Consumidores (argentina.gob.ar)
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
