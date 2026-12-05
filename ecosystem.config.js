/**
 * PM2 Ecosystem — Sistema Modular
 *
 * Uso:
 *   pm2 start ecosystem.config.js --env production
 *   pm2 save
 *   pm2 startup
 */

module.exports = {
  apps: [
    // ── API (Express) ──────────────────────────────────────────────────────
    {
      name:      'sistema-api',
      script:    'dist/index.js',
      cwd:       './apps/api',
      instances: 1,              // 1 instancia para no duplicar sesiones de WhatsApp (Baileys)
      exec_mode: 'fork',
      watch:     false,

      env_production: {
        NODE_ENV: 'production',
      },

      // Logging
      error_file:      './logs/api-err.log',
      out_file:        './logs/api-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs:      true,
      max_logs:        '7d',

      // Restart policy
      max_restarts:  10,
      restart_delay: 3000,
      min_uptime:    '10s',
    },

    // ── Web (Next.js) ──────────────────────────────────────────────────────
    {
      name:   'sistema-web',
      script: '../../node_modules/.bin/next',
      args:   'start -p 3001',
      cwd:    './apps/web',
      watch:  false,

      env_production: {
        NODE_ENV: 'production',
      },

      error_file:      './logs/web-err.log',
      out_file:        './logs/web-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs:      true,
      max_logs:        '7d',

      max_restarts:  10,
      restart_delay: 3000,
      min_uptime:    '10s',
    },
  ],
};
