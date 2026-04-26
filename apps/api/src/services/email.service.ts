/**
 * Email service — Nodemailer
 *
 * Configuración via variables de entorno:
 *   SMTP_HOST        servidor SMTP (ej: smtp.gmail.com, smtp.sendgrid.net)
 *   SMTP_PORT        puerto (default: 587)
 *   SMTP_SECURE      "true" para SSL/TLS en puerto 465 (default: false → STARTTLS)
 *   SMTP_USER        usuario / API key (SendGrid: "apikey")
 *   SMTP_PASS        contraseña / API key secret
 *   SMTP_FROM_NAME   nombre del remitente (default: "Sistema Modular")
 *   SMTP_FROM_EMAIL  email del remitente (default: SMTP_USER)
 *
 * Si SMTP_HOST no está configurado → modo silencioso (solo log).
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

// ── Templates ─────────────────────────────────────────────────────────────

function resetTemplate(resetUrl: string, tenantName: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Restablecer contraseña</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,Helvetica,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:40px 0">
  <tr><td align="center">
    <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.08)">
      <!-- Header -->
      <tr>
        <td style="background:#1a1a2e;padding:28px 36px;text-align:center">
          <span style="color:#c9a84c;font-size:20px;font-weight:bold;letter-spacing:1px">SISTEMA MODULAR</span>
        </td>
      </tr>
      <!-- Body -->
      <tr>
        <td style="padding:36px 36px 20px">
          <h2 style="margin:0 0 12px;font-size:22px;color:#1a1a2e">Restablecer contraseña</h2>
          <p style="margin:0 0 16px;color:#444;line-height:1.6">
            Recibimos una solicitud para restablecer la contraseña de tu cuenta en
            <strong>${tenantName}</strong>.
          </p>
          <p style="margin:0 0 28px;color:#444;line-height:1.6">
            Hacé clic en el botón para continuar. El enlace es válido por <strong>1 hora</strong>.
          </p>
          <table cellpadding="0" cellspacing="0">
            <tr>
              <td style="border-radius:8px;background:#c9a84c">
                <a href="${resetUrl}"
                   style="display:inline-block;padding:14px 32px;color:#1a1a2e;font-weight:bold;font-size:15px;text-decoration:none;border-radius:8px">
                  Restablecer contraseña
                </a>
              </td>
            </tr>
          </table>
          <p style="margin:28px 0 0;font-size:12px;color:#888;line-height:1.5">
            Si no solicitaste este cambio, podés ignorar este mensaje. Tu contraseña no será modificada.<br>
            O copiá este enlace en tu navegador:<br>
            <a href="${resetUrl}" style="color:#c9a84c;word-break:break-all">${resetUrl}</a>
          </p>
        </td>
      </tr>
      <!-- Footer -->
      <tr>
        <td style="padding:20px 36px;background:#f9f9f9;border-top:1px solid #eee;text-align:center">
          <p style="margin:0;font-size:11px;color:#aaa">
            Este email fue enviado automáticamente por Sistema Modular. No respondas este mensaje.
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
 * Retorna `true` si el email fue enviado, `false` si SMTP no está configurado.
 */
export async function sendPasswordResetEmail(
  to:         string,
  resetUrl:   string,
  tenantName: string,
): Promise<boolean> {
  const transporter = getTransporter();

  if (!transporter) {
    console.warn('[EMAIL] SMTP no configurado — email de reset NO enviado. URL:', resetUrl);
    return false;
  }

  const fromName  = process.env.SMTP_FROM_NAME  ?? 'Sistema Modular';
  const fromEmail = process.env.SMTP_FROM_EMAIL ?? process.env.SMTP_USER ?? '';

  await transporter.sendMail({
    from:    `"${fromName}" <${fromEmail}>`,
    to,
    subject: `Restablecer contraseña — ${tenantName}`,
    html:    resetTemplate(resetUrl, tenantName),
    text:    `Restablecer contraseña en ${tenantName}\n\nVisitá: ${resetUrl}\n\nVálido por 1 hora.`,
  });

  console.info(`[EMAIL] Reset email enviado a ${to}`);
  return true;
}
