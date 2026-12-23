#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Backup diario automático de PostgreSQL — Prisma POS / Sistema Modular
#
# Uso en cron (ej: todos los días a las 03:30 AM):
#   30 3 * * * DATABASE_URL="postgres://..." BACKUP_DIR="/var/backups/prisma-pos" /app/scripts/backup-postgres.sh
#
# Restaurar un backup en 1 comando:
#   gunzip -c /var/backups/prisma-pos/prisma_pos_YYYYMMDD_HHMMSS.sql.gz | psql "$DATABASE_URL"
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/var/backups/prisma-pos}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
FILENAME="prisma_pos_${TIMESTAMP}.sql.gz"
TARGET="${BACKUP_DIR}/${FILENAME}"

notify_webhook() {
  local msg="$1"
  if [[ -n "${ALERT_WEBHOOK_URL:-}" ]]; then
    curl -sS -X POST -H 'Content-Type: application/json' \
      -d "{\"content\":\"${msg}\",\"text\":\"${msg}\"}" \
      "$ALERT_WEBHOOK_URL" >/dev/null || true
  fi
}

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "❌ DATABASE_URL no definida." >&2
  notify_webhook "🚨 [Prisma POS] Backup fallido: DATABASE_URL no definida."
  exit 1
fi

mkdir -p "$BACKUP_DIR"

echo "⏳ Generando backup en ${TARGET}..."
if ! pg_dump "$DATABASE_URL" --no-owner --no-acl | gzip -9 > "$TARGET"; then
  rm -f "$TARGET"
  echo "❌ Error al ejecutar pg_dump." >&2
  notify_webhook "🚨 [Prisma POS] Backup diario de PostgreSQL FALLÓ (${TIMESTAMP})."
  exit 1
fi

# Verificación mínima de integridad del archivo .gz
if ! gzip -t "$TARGET" || [[ ! -s "$TARGET" ]]; then
  rm -f "$TARGET"
  echo "❌ Archivo de backup corrupto o vacío." >&2
  notify_webhook "🚨 [Prisma POS] Backup corrupto o vacío (${TIMESTAMP})."
  exit 1
fi

SIZE="$(du -h "$TARGET" | cut -f1)"
echo "✅ Backup verificado: ${TARGET} (${SIZE})"

# Respaldo opcional de sesiones de WhatsApp (si WHATSAPP_SESSIONS_DIR existe)
WA_TARGET=""
if [[ -n "${WHATSAPP_SESSIONS_DIR:-}" && -d "${WHATSAPP_SESSIONS_DIR}" ]]; then
  WA_TARGET="${BACKUP_DIR}/whatsapp_sessions_${TIMESTAMP}.tar.gz"
  if tar -czf "$WA_TARGET" -C "$(dirname "$WHATSAPP_SESSIONS_DIR")" "$(basename "$WHATSAPP_SESSIONS_DIR")"; then
    echo "✅ Backup de sesiones WhatsApp: ${WA_TARGET}"
  else
    rm -f "$WA_TARGET"
    WA_TARGET=""
    echo "⚠️  No se pudo respaldar whatsapp_sessions." >&2
  fi
fi

# Subida off-site opcional vía rclone (Cloudflare R2 / S3 / Backblaze B2)
# Ejemplo: BACKUP_RCLONE_REMOTE="r2:prisma-pos-backups/postgres"
if [[ -n "${BACKUP_RCLONE_REMOTE:-}" ]]; then
  if command -v rclone >/dev/null 2>&1; then
    echo "☁️  Subiendo backup off-site a ${BACKUP_RCLONE_REMOTE}..."
    if ! rclone copy "$TARGET" "$BACKUP_RCLONE_REMOTE" --transfers 2 --checkers 4; then
      echo "❌ Falló la subida off-site del backup." >&2
      notify_webhook "🚨 [Prisma POS] Backup local OK (${SIZE}), pero FALLÓ la subida off-site a ${BACKUP_RCLONE_REMOTE}."
      exit 1
    fi
    if [[ -n "$WA_TARGET" ]]; then
      rclone copy "$WA_TARGET" "${BACKUP_RCLONE_REMOTE}" >/dev/null || true
    fi
    echo "✅ Backup replicado off-site."
  else
    echo "⚠️  BACKUP_RCLONE_REMOTE configurado pero rclone no está instalado." >&2
    notify_webhook "⚠️ [Prisma POS] BACKUP_RCLONE_REMOTE configurado pero rclone no está instalado en el servidor."
  fi
fi

# Limpieza de backups mayores a RETENTION_DAYS días
find "$BACKUP_DIR" -name "prisma_pos_*.sql.gz" -type f -mtime +"${RETENTION_DAYS}" -delete
find "$BACKUP_DIR" -name "whatsapp_sessions_*.tar.gz" -type f -mtime +"${RETENTION_DAYS}" -delete
echo "🧹 Retención aplicada (${RETENTION_DAYS} días)."
