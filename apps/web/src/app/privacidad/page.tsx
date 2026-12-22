import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Política de Privacidad',
  description: 'Política de Privacidad y Protección de Datos Personales de Prisma POS conforme a la Ley 25.326 de la República Argentina.',
  alternates: { canonical: '/privacidad' },
};

export default function PrivacidadPage() {
  return (
    <div className="min-h-screen bg-navy text-ivory">
      <nav className="border-b border-gold/10 px-6 py-3">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-ivory/70 hover:text-ivory transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio
        </Link>
      </nav>
      <div className="max-w-3xl mx-auto px-6 py-16">
        <h1 className="text-3xl font-extrabold text-ivory mb-2">Política de Privacidad</h1>
        <p className="text-xs text-ivory/65 mb-10">Última actualización: Diciembre 2026 · Conforme a la Ley 25.326 (República Argentina)</p>
        <div className="space-y-6 text-sm text-ivory/75 leading-relaxed">
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">1. Responsable del Tratamiento</h2>
            <p>
              <strong>Prisma POS</strong> es operado por <strong>Helm Devs</strong> (República Argentina), correo electrónico de contacto{' '}
              <a href="mailto:consultas@helmdevs.com.ar" className="text-gold hover:text-gold-light underline">
                consultas@helmdevs.com.ar
              </a>
              . El tratamiento de datos personales se rige por la <strong>Ley N° 25.326 de Protección de Datos Personales</strong> y normas complementarias.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">2. Datos que Recopilamos y Finalidad</h2>
            <p>
              Recopilamos únicamente los datos necesarios para brindar el servicio: datos identificatorios del comercio (nombre, email, teléfono, dirección, condición fiscal), cuentas de usuarios/empleados y datos operativos cargados por cada comercio (productos, ventas, comprobantes y clientes). No vendemos ni cedemos tus datos personales a terceros con fines publicitarios.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">3. Almacenamiento, Aislamiento y Seguridad</h2>
            <p>
              Los datos se alojan en infraestructura cloud con cifrado en tránsito (HTTPS/TLS) y aislamiento lógico estricto por comercio (<em>multi-tenancy</em> aislado mediante identificador único de comercio en cada consulta). Las contraseñas se almacenan hasheadas con bcrypt y los certificados/claves privadas de ARCA/AFIP y tokens de pasarelas de pago se cifran en reposo con <strong>AES-256-GCM</strong>.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">4. Subprocesadores y Transferencia Internacional</h2>
            <p>
              Para operar el servicio podemos utilizar proveedores de infraestructura, correo transaccional, pagos (Mercado Pago) y servicios fiscales (ARCA/AFIP) que pueden alojar servidores fuera de la República Argentina bajo cláusulas de confidencialidad y seguridad adecuadas conforme al art. 12 de la Ley 25.326.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">5. Retención y Eliminación de Datos</h2>
            <p>
              Conservamos tus datos mientras tu suscripción esté activa. Ante la cancelación o falta de renovación, los datos se resguardan durante <strong>90 días corridos</strong> para facilitar la reactivación o exportación, salvo los comprobantes fiscales que deban conservarse conforme a plazos legales vigentes. Podés solicitar la eliminación definitiva o anonimización en cualquier momento escribiendo a{' '}
              <a href="mailto:consultas@helmdevs.com.ar" className="text-gold hover:text-gold-light underline">
                consultas@helmdevs.com.ar
              </a>
              .
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">6. Derechos ARCO y Autoridad de Control (AAIP)</h2>
            <p className="mb-3">
              El titular de los datos personales tiene la facultad de ejercer el derecho de <strong>acceso</strong> en forma gratuita a intervalos no inferiores a seis meses (salvo que se acredite un interés legítimo, art. 14 inc. 3 Ley 25.326), el cual será respondido dentro de los <strong>10 días corridos</strong>, así como los derechos de <strong>rectificación, actualización y supresión</strong>, que serán resueltos en un plazo máximo de <strong>5 días hábiles</strong>, enviando un correo a{' '}
              <a href="mailto:consultas@helmdevs.com.ar" className="text-gold hover:text-gold-light underline">
                consultas@helmdevs.com.ar
              </a>
              .
            </p>
            <div className="p-4 rounded-xl bg-navy-light border border-gold/20 text-xs text-ivory/80">
              <strong>Disposición DNPDP N° 10/2008:</strong> La Agencia de Acceso a la Información Pública (AAIP), en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.
            </div>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">7. Cookies</h2>
            <p>
              Utilizamos cookies técnicas esenciales (incluyendo cookies <code>HttpOnly</code> de sesión) para mantener tu autenticación segura y recordar preferencias de interfaz. No utilizamos cookies de rastreo publicitario de terceros.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
