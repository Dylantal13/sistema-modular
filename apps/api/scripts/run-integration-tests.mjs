import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const repoRoot = resolve(__dirname, '../../..');
const apiDir = resolve(__dirname, '..');

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    ...opts,
  });
  return res.status ?? 1;
}

const PG_PORT = process.env.TEST_PG_PORT || '55432';
const PG_DATA = process.env.TEST_PG_DATA || join(tmpdir(), 'sistema_modular_pgtest');
const PG_BIN_WIN = 'C:\\Program Files\\PostgreSQL\\16\\bin';

let startedEphemeral = false;
let pgCtlPath = null;
let databaseUrl = process.env.TEST_DATABASE_URL || '';

if (!databaseUrl) {
  if (process.platform === 'win32' && existsSync(join(PG_BIN_WIN, 'pg_ctl.exe'))) {
    pgCtlPath = join(PG_BIN_WIN, 'pg_ctl.exe');
    const initdbPath = join(PG_BIN_WIN, 'initdb.exe');
    const createdbPath = join(PG_BIN_WIN, 'createdb.exe');

    if (!existsSync(join(PG_DATA, 'PG_VERSION'))) {
      console.log(`🔧 Inicializando cluster PostgreSQL de pruebas en ${PG_DATA}...`);
      const initStatus = spawnSync(initdbPath, ['-D', PG_DATA, '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--no-locale'], {
        stdio: 'inherit',
      }).status;
      if (initStatus !== 0) process.exit(initStatus ?? 1);
    }

    const pgLog = join(tmpdir(), 'sistema_modular_pgtest.log');
    const statusCheck = spawnSync(pgCtlPath, ['-D', PG_DATA, 'status'], { stdio: 'ignore' }).status;
    if (statusCheck !== 0) {
      console.log(`🚀 Iniciando PostgreSQL efímero de pruebas en puerto ${PG_PORT}...`);
      const startStatus = spawnSync(pgCtlPath, ['-D', PG_DATA, '-l', pgLog, '-o', `-p ${PG_PORT}`, 'start'], {
        stdio: 'inherit',
      }).status;
      if (startStatus !== 0) process.exit(startStatus ?? 1);
      startedEphemeral = true;
    }

    spawnSync(createdbPath, ['-h', '127.0.0.1', '-p', PG_PORT, '-U', 'postgres', 'sistema_modular_test'], {
      stdio: 'ignore',
    });
    databaseUrl = `postgresql://postgres@127.0.0.1:${PG_PORT}/sistema_modular_test?schema=public`;
  } else {
    databaseUrl = 'postgresql://postgres:postgres@127.0.0.1:5432/sistema_modular_test?schema=public';
  }
}

const env = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: databaseUrl,
  API_SECRET_KEY: process.env.API_SECRET_KEY || 'test-secret-key-with-at-least-32-characters-long',
};

let exitCode = 1;
try {
  console.log('📦 Sincronizando esquema Prisma en base de datos de prueba...');
  exitCode = run('npx', ['prisma', 'db', 'push', '--schema', 'packages/database/prisma/schema.prisma', '--skip-generate', '--accept-data-loss'], {
    cwd: repoRoot,
    env,
  });
  if (exitCode === 0) {
    console.log('🔨 Compilando API TypeScript...');
    exitCode = run('npx', ['tsc'], { cwd: apiDir, env });
  }
  if (exitCode === 0) {
    console.log('🧪 Ejecutando suite completa (Unitarios + Integración E2E contra PostgreSQL)...');
    exitCode = run('node', ['--test', 'dist/__tests__/critical.test.js', 'dist/__tests__/integration.e2e.test.js'], {
      cwd: apiDir,
      env,
    });
  }
} finally {
  if (startedEphemeral && pgCtlPath) {
    console.log('🛑 Deteniendo PostgreSQL efímero de pruebas...');
    spawnSync(pgCtlPath, ['-D', PG_DATA, 'stop', '-m', 'fast'], { stdio: 'ignore' });
  }
}

process.exit(exitCode);
