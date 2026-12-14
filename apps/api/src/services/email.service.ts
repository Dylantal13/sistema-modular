/**
 * Email service — Resend HTTPS API (primario) + Nodemailer SMTP (fallback)
 *
 * Variables de entorno:
 *   RESEND_API_KEY   API Key de Resend (recomendado en producción / Dokploy)
 *   SMTP_FROM_NAME   nombre del remitente (default: "Sistema Modular POS")
 *   SMTP_FROM_EMAIL  email del remitente verificado (default: "consultas@helmdevs.com.ar")
 *   SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS (fallback SMTP)
 */

import nodemailer from 'nodemailer';

function getTransporter(): nodemailer.Transporter | null {
  const host = process.env.SMTP_HOST;
  if (!host) return null;

  return nodemailer.createTransport({
    host,
    port:   Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER ?? '',
      pass: process.env.SMTP_PASS ?? '',
    },
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getSiteHostLabel(resetUrl: string): string {
  try {
    return new URL(resetUrl).host;
  } catch {
    return 'pos.crmprisma.com.ar';
  }
}

// ── Templates ─────────────────────────────────────────────────────────────

function resetTemplate(resetUrl: string, tenantName: string): string {
  const hostLabel = getSiteHostLabel(resetUrl);
  const safeTenant = escapeHtml(tenantName);
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Restablecer contraseña — ${hostLabel}</title>
</head>
<body style="margin:0;padding:0;background:#0a0d14;font-family:Arial,Helvetica,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0d14;padding:40px 16px">
  <tr><td align="center">
    <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#111622;border:1px solid #262e42;border-radius:14px;overflow:hidden">
      <!-- Header -->
      <tr>
        <td style="background:#0d111b;padding:26px 32px;text-align:center;border-bottom:1px solid #262e42">
          <div style="color:#f5ba46;font-size:18px;font-weight:800;letter-spacing:1.2px">SISTEMA MODULAR · POS</div>
          <div style="color:#94a3b8;font-size:12px;margin-top:4px">${escapeHtml(hostLabel)}</div>
        </td>
      </tr>
      <!-- Body -->
      <tr>
        <td style="padding:32px 32px 24px;color:#e2e8f0">
          <h2 style="margin:0 0 12px;font-size:20px;color:#ffffff">Restablecer tu contraseña</h2>
          <p style="margin:0 0 14px;color:#cbd5e1;font-size:14px;line-height:1.6">
            Recibimos una solicitud para restablecer la contraseña de tu cuenta en
            <strong style="color:#ffffff">${safeTenant}</strong> desde <strong style="color:#f5ba46">${escapeHtml(hostLabel)}</strong>.
          </p>
          <p style="margin:0 0 26px;color:#cbd5e1;font-size:14px;line-height:1.6">
            Hacé clic en el siguiente botón para crear una nueva contraseña. Este enlace es válido durante <strong style="color:#ffffff">1 hora</strong>.
          </p>
          <table cellpadding="0" cellspacing="0">
            <tr>
              <td style="border-radius:10px;background:#f5ba46">
                <a href="${resetUrl}"
                   style="display:inline-block;padding:13px 28px;color:#0a0d14;font-weight:800;font-size:14px;text-decoration:none;border-radius:10px">
                  Restablecer contraseña
                </a>
              </td>
            </tr>
          </table>
          <p style="margin:26px 0 0;font-size:12px;color:#94a3b8;line-height:1.5">
            Si no solicitaste este cambio en ${escapeHtml(hostLabel)}, podés ignorar este correo y tu contraseña seguirá igual.<br><br>
            O copiá y pegá este enlace en tu navegador:<br>
            <a href="${resetUrl}" style="color:#f5ba46;word-break:break-all">${resetUrl}</a>
          </p>
        </td>
      </tr>
      <!-- Footer -->
      <tr>
        <td style="padding:18px 32px;background:#0d111b;border-top:1px solid #262e42;text-align:center">
          <p style="margin:0;font-size:11px;color:#64748b">
            Enviado por Sistema Modular POS (${escapeHtml(hostLabel)}) · Desarrollado por Helm Devs (consultas@helmdevs.com.ar)
          </p>
        </td>
      </tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Envía email de recuperación de contraseña.
 * Prioriza API HTTPS de Resend (`RESEND_API_KEY`) y cae a SMTP si no está definida.
 */
export async function sendPasswordResetEmail(
  to:         string,
  resetUrl:   string,
  tenantName: string,
): Promise<boolean> {
  const fromName  = process.env.SMTP_FROM_NAME?.trim() || 'Sistema Modular POS';
  const fromEmail = process.env.SMTP_FROM_EMAIL?.trim() || 'consultas@helmdevs.com.ar';
  const hostLabel = getSiteHostLabel(resetUrl);
  const subject   = `Restablecer contraseña (${hostLabel}) — ${tenantName}`;
  const html      = resetTemplate(resetUrl, tenantName);
  const text      = `Restablecer contraseña en ${tenantName} (${hostLabel})\n\nVisitá: ${resetUrl}\n\nVálido por 1 hora.`;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `${fromName} <${fromEmail}>`,
          to: [to],
          reply_to: 'consultas@helmdevs.com.ar',
          subject,
          html,
          text,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Resend HTTP ${res.status}: ${errBody}`);
      }
      console.info(`[EMAIL:Resend] Reset email enviado a ${to} (${hostLabel})`);
      return true;
    } finally {
      clearTimeout(timer);
    }
  }

  const transporter = getTransporter();
  if (!transporter) {
    console.warn('[EMAIL] Ni RESEND_API_KEY ni SMTP_HOST están configurados — email NO enviado. URL:', resetUrl);
    return false;
  }

  await transporter.sendMail({
    from: `"${fromName}" <${fromEmail}>`,
    to,
    replyTo: 'consultas@helmdevs.com.ar',
    subject,
    html,
    text,
  });

  console.info(`[EMAIL:SMTP] Reset email enviado a ${to}`);
  return true;
}
