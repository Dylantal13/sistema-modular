# ============================================================
#  demo.ps1 — Lanzar Sistema Modular con tunnel público
#  Uso: .\demo.ps1
#  Requisitos: Node.js, npm, conexión a internet
# ============================================================

$ErrorActionPreference = "Continue"
$envPath   = "$PSScriptRoot\.env"
$origEnv   = Get-Content $envPath -Raw
$processes = @()

function Cleanup {
    Write-Host "`n`n🛑 Cerrando todo..." -ForegroundColor Yellow
    foreach ($p in $processes) {
        try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
    # Restaurar .env original
    Set-Content $envPath $origEnv -NoNewline
    Write-Host "✅ .env restaurado. Hasta luego!" -ForegroundColor Green
}

# Capturar Ctrl+C
$null = Register-EngineEvent -SourceIdentifier PowerShell.Exiting -Action { Cleanup }
trap { Cleanup; break }

Clear-Host
Write-Host "╔══════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║   Sistema Modular — Demo con tunnel público  ║" -ForegroundColor Cyan
Write-Host "╚══════════════════════════════════════════════╝`n" -ForegroundColor Cyan

# ── 1. Verificar que el .env existe ────────────────────────────────────────
if (-not (Test-Path $envPath)) {
    Write-Host "❌ No se encontró .env. Copiá .env.example a .env primero." -ForegroundColor Red
    exit 1
}

# ── 2. Instalar localtunnel si no está disponible ─────────────────────────
Write-Host "📦 Verificando localtunnel..." -ForegroundColor Yellow
npx --yes localtunnel --version 2>&1 | Out-Null
Write-Host "   localtunnel OK`n" -ForegroundColor DarkGray

# ── 3. Iniciar API (puerto 4000) ───────────────────────────────────────────
Write-Host "⚙️  Iniciando API en puerto 4000..." -ForegroundColor Yellow
$apiProc = Start-Process powershell `
    -ArgumentList "-NoExit -Command `"cd '$PSScriptRoot'; npm run dev --workspace=apps/api`"" `
    -PassThru -WindowStyle Minimized
$processes += $apiProc
Write-Host "   Esperando que la API arranque..." -ForegroundColor DarkGray
Start-Sleep 6

# ── 4. Tunnel para la API ─────────────────────────────────────────────────
Write-Host "🌐 Abriendo tunnel para API..." -ForegroundColor Yellow
$apiTmpFile = [System.IO.Path]::GetTempFileName()
$apiLtProc  = Start-Process npx `
    -ArgumentList "localtunnel --port 4000" `
    -RedirectStandardOutput $apiTmpFile `
    -PassThru -NoNewWindow -WindowStyle Hidden
$processes += $apiLtProc
Start-Sleep 8

$apiLtOut = Get-Content $apiTmpFile -Raw 2>$null
if ($apiLtOut -match "(https://[^\s]+\.loca\.lt)") {
    $apiTunnelUrl = $Matches[1].Trim()
} else {
    Write-Host "❌ No se pudo obtener la URL del tunnel de la API." -ForegroundColor Red
    Write-Host "   Salida obtenida: $apiLtOut" -ForegroundColor DarkGray
    Cleanup; exit 1
}
Write-Host "   ✅ API tunnel: $apiTunnelUrl" -ForegroundColor Green

# ── 5. Actualizar NEXT_PUBLIC_API_URL en .env ─────────────────────────────
Write-Host "`n📝 Actualizando NEXT_PUBLIC_API_URL en .env..." -ForegroundColor Yellow
$newEnv = $origEnv -replace "NEXT_PUBLIC_API_URL=.+", "NEXT_PUBLIC_API_URL=$apiTunnelUrl/api"
Set-Content $envPath $newEnv -NoNewline
Write-Host "   ✅ NEXT_PUBLIC_API_URL=$apiTunnelUrl/api" -ForegroundColor Green

# ── 6. Iniciar Web (puerto 3001) ───────────────────────────────────────────
Write-Host "`n🖥️  Iniciando Web en puerto 3001..." -ForegroundColor Yellow
$webProc = Start-Process powershell `
    -ArgumentList "-NoExit -Command `"cd '$PSScriptRoot'; npm run dev --workspace=apps/web`"" `
    -PassThru -WindowStyle Minimized
$processes += $webProc
Write-Host "   Compilando Next.js (puede demorar ~20 segundos)..." -ForegroundColor DarkGray
Start-Sleep 20

# ── 7. Tunnel para la Web ─────────────────────────────────────────────────
Write-Host "🌐 Abriendo tunnel para Web..." -ForegroundColor Yellow
$webTmpFile = [System.IO.Path]::GetTempFileName()
$webLtProc  = Start-Process npx `
    -ArgumentList "localtunnel --port 3001" `
    -RedirectStandardOutput $webTmpFile `
    -PassThru -NoNewWindow -WindowStyle Hidden
$processes += $webLtProc
Start-Sleep 8

$webLtOut = Get-Content $webTmpFile -Raw 2>$null
if ($webLtOut -match "(https://[^\s]+\.loca\.lt)") {
    $webTunnelUrl = $Matches[1].Trim()
} else {
    Write-Host "❌ No se pudo obtener la URL del tunnel de la Web." -ForegroundColor Red
    Write-Host "   Salida obtenida: $webLtOut" -ForegroundColor DarkGray
    Cleanup; exit 1
}

# ── 8. Mostrar resultado ───────────────────────────────────────────────────
Write-Host "`n"
Write-Host "╔══════════════════════════════════════════════════════════════╗" -ForegroundColor Green
Write-Host "║                  ✅  DEMO LISTA PARA COMPARTIR              ║" -ForegroundColor Green
Write-Host "╠══════════════════════════════════════════════════════════════╣" -ForegroundColor Green
Write-Host "║                                                              ║" -ForegroundColor Green
Write-Host "║  🔗 Link para compartir con tu cliente:                     ║" -ForegroundColor Green
Write-Host "║                                                              ║" -ForegroundColor Green
Write-Host "║  $webTunnelUrl" -ForegroundColor White
Write-Host "║                                                              ║" -ForegroundColor Green
Write-Host "║  ⚠️  NOTA: Al abrir el link, el visitante verá una         ║" -ForegroundColor Yellow
Write-Host "║  pantalla de localtunnel — debe hacer clic en              ║" -ForegroundColor Yellow
Write-Host "║  'Click to Continue' para acceder al sistema.              ║" -ForegroundColor Yellow
Write-Host "║                                                              ║" -ForegroundColor Green
Write-Host "║  Credenciales de demo:                                       ║" -ForegroundColor Green
Write-Host "║    Slug:  pesca-del-sur                                      ║" -ForegroundColor Cyan
Write-Host "║    Email: admin@pescadelsur.com                              ║" -ForegroundColor Cyan
Write-Host "║    Pass:  Admin1234!                                         ║" -ForegroundColor Cyan
Write-Host "║                                                              ║" -ForegroundColor Green
Write-Host "╠══════════════════════════════════════════════════════════════╣" -ForegroundColor Green
Write-Host "║  Presioná ENTER para cerrar la demo y restaurar .env        ║" -ForegroundColor DarkGray
Write-Host "╚══════════════════════════════════════════════════════════════╝" -ForegroundColor Green

# Copiar URL al portapapeles
$webTunnelUrl | Set-Clipboard
Write-Host "`n📋 URL copiada al portapapeles!" -ForegroundColor Cyan

# Abrir en navegador local también
Start-Process $webTunnelUrl

Read-Host "`nPresioná ENTER para terminar la demo"
Cleanup
