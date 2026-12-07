import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function PrivacidadPage() {
  return (
    <div className="min-h-screen bg-navy text-ivory">
      <nav className="border-b border-gold/10 px-6 py-3">
        <Link href="/" className="flex items-center gap-2 text-sm text-ivory/50 hover:text-ivory transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al inicio
        </Link>
      </nav>
      <div className="max-w-3xl mx-auto px-6 py-16">
        <h1 className="text-3xl font-extrabold text-ivory mb-2">Política de Privacidad</h1>
        <p className="text-xs text-ivory/40 mb-10">Última actualización: Junio 2026</p>
        <div className="space-y-6 text-sm text-ivory/50 leading-relaxed">
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">1. Información que Recopilamos</h2>
            <p>Recopilamos únicamente la información necesaria para operar el servicio: datos del comercio (nombre, email, teléfono), datos de administradores y empleados (nombre, email), y datos operativos (productos, ventas, clientes) que vos cargás en el sistema.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">2. Cómo Usamos tu Información</h2>
            <p>Usamos tus datos exclusivamente para: (a) proveer y mantener el servicio, (b) enviar comunicaciones relacionadas con tu cuenta, (c) mejorar la plataforma, (d) cumplir con obligaciones legales. No vendemos ni compartimos tus datos con terceros.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">3. Almacenamiento y Seguridad</h2>
            <p>Tus datos se almacenan en servidores seguros con encriptación en tránsito (HTTPS) y en reposo. Cada comercio tiene su base de datos aislada (multi-tenancy estricto). Realizamos backups diarios automáticos. Las contraseñas se almacenan hasheadas con bcrypt.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">4. Datos Fiscales (ARCA/AFIP)</h2>
            <p>Los certificados y claves privadas de ARCA/AFIP que cargues en la plataforma se almacenan encriptados (AES-256-GCM). Nadie, incluyendo al personal de Sistema Modular, puede acceder a tus credenciales fiscales.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">5. Retención y Eliminación</h2>
            <p>Conservamos tus datos mientras tu cuenta esté activa. Al cancelar tu suscripción, tus datos se conservan por 90 días por si decidís reactivar. Podés solicitar la eliminación definitiva en cualquier momento escribiendo a consultas@helmdevs.com.ar.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">6. Cookies</h2>
            <p>Usamos cookies esenciales para mantener tu sesión activa y recordar tus preferencias (tema claro/oscuro). No usamos cookies de tracking ni publicitarias.</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-ivory mb-3">7. Contacto</h2>
            <p>Para cualquier consulta sobre esta política de privacidad, escribinos a <a href="mailto:consultas@helmdevs.com.ar" className="text-gold hover:text-gold-light transition-colors">consultas@helmdevs.com.ar</a>.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
