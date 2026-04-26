# ============================================================
#  demo.ps1 — Lanzar Sistema Modular con ngrok
#  Uso: .\demo.ps1
#  Requisitos: ngrok instalado y configurado con tu cuenta
# ============================================================

$ErrorActionPreference = "Continue"
$envPath          = "$PSScriptRoot\.env"
$ngrokTunnelsCfg  = "$PSScriptRoot\ngrok-demo-tunnels.yml"
$origEnv          = Get-Content $envPath -Raw
$processes        = @()

function Cleanup {
    Write-Host "`n`n Cerrando todo..." -ForegroundColor Yellow
    foreach ($p in $processes) {
        try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
    Set-Content $envPath $origEnv -NoNewline
    if (Test-Path $ngrokTunnelsCfg) { Remove-Item $ngrokTunnelsCfg -Force }
    Write-Host "✅ .env restaurado. Hasta luego!" -ForegroundColor Green
}

trap { Cleanup; break }

Clear-Host
Write-Host "╔══════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║   Sistema Modular — Demo con ngrok           ║" -ForegroundColor Cyan
Write-Host "╚══════════════════════════════════════════════╝`n" -ForegroundColor Cyan

# ── 1. Verificar ngrok ─────────────────────────────────────────────────────
if (-not (Get-Command ngrok -ErrorAction SilentlyContinue)) {
    Write-Host "❌ ngrok no encontrado. Instalalo desde https://ngrok.com/download" -ForegroundColor Red
    exit 1
}
Write-Host "✅ ngrok encontrado`n" -ForegroundColor Green

# ── 2. Verificar .env ──────────────────────────────────────────────────────
if (-not (Test-Path $envPath)) {
    Write-Host "❌ No se encontró .env. Copiá .env.example a .env primero." -ForegroundColor Red
    exit 1
}

# ── 3. Crear config de túneles para ngrok ─────────────────────────────────
@"
tunnels:
  sistema-api:
    proto: http
    addr: 4000
  sistema-web:
    proto: http
    addr: 3001
"@ | Set-Content $ngrokTunnelsCfg

# Detectar config principal de ngrok (tiene el authtoken)
$ngrokDefaultCfg = "$env:LOCALAPPDATA\ngrok\ngrok.yml"
if (-not (Test-Path $ngrokDefaultCfg)) {
    $ngrokDefaultCfg = "$env:USERPROFILE\.config\ngrok\ngrok.yml"
}

# ── 4. Iniciar API (puerto 4000) ───────────────────────────────────────────
Write-Host "⚙️  Iniciando API en puerto 4000..." -ForegroundColor Yellow
$apiProc = Start-Process powershell `
    -ArgumentList "-NoExit -Command `"cd '$PSScriptRoot'; npm run dev --workspace=apps/api`"" `
    -PassThru -WindowStyle Minimized
$processes += $apiProc
Write-Host "   Esperando que la API arranque (6s)..." -ForegroundColor DarkGray
Start-Sleep 6

# ── 5. Iniciar ngrok con ambos túneles ────────────────────────────────────
Write-Host "🌐 Iniciando ngrok (API:4000 + Web:3001)..." -ForegroundColor Yellow
if (Test-Path $ngrokDefaultCfg) {
    $ngrokArgs = "start --all --config `"$ngrokDefaultCfg`" --config `"$ngrokTunnelsCfg`""
} else {
    $ngrokArgs = "start --all --config `"$ngrokTunnelsCfg`""
}
$ngrokProc = Start-Process ngrok -ArgumentList $ngrokArgs -PassThru -WindowStyle Hidden
$processes += $ngrokProc
Write-Host "   Esperando que ngrok establezca los túneles (8s)..." -ForegroundColor DarkGray
Start-Sleep 8

# ── 6. Obtener URLs desde la API local de ngrok ───────────────────────────
try {
    $tunnelData = Invoke-RestMethod "http://127.0.0.1:4040/api/tunnels" -ErrorAction Stop
} catch {
    Write-Host "❌ No se pudo conectar a la API local de ngrok (http://127.0.0.1:4040)." -ForegroundColor Red
    Write-Host "   Verificá que ngrok esté corriendo y el authtoken esté configurado." -ForegroundColor Yellow
    Cleanup; exit 1
}

$apiTunnelUrl = ($tunnelData.tunnels |
    Where-Object { $_.name -like "*api*" -and $_.public_url -match "^https" }
).public_url

$webTunnelUrl = ($tunnelData.tunnels |
    Where-Object { $_.name -like "*web*" -and $_.public_url -match "^https" }
).public_url

if (-not $apiTunnelUrl -or -not $webTunnelUrl) {
    Write-Host "❌ No se encontraron las URLs de los túneles." -ForegroundColor Red
    Write-Host "   Túneles detectados:" -ForegroundColor DarkGray
    $tunnelData.tunnels | ForEach-Object { Write-Host "     $($_.name) → $($_.public_url)" -ForegroundColor DarkGray }
    Cleanup; exit 1
}

Write-Host "   ✅ API tunnel: $apiTunnelUrl" -ForegroundColor Green
Write-Host "   ✅ Web tunnel: $webTunnelUrl" -ForegroundColor Green

# ── 7. Actualizar NEXT_PUBLIC_API_URL en .env ─────────────────────────────
Write-Host "`n📝 Actualizando NEXT_PUBLIC_API_URL..." -ForegroundColor Yellow
$newEnv = $origEnv -replace "NEXT_PUBLIC_API_URL=.+", "NEXT_PUBLIC_API_URL=$apiTunnelUrl/api"
Set-Content $envPath $newEnv -NoNewline

# ── 8. Iniciar Web (puerto 3001) con la URL de API correcta ───────────────
Write-Host "🖥️  Iniciando Web en puerto 3001..." -ForegroundColor Yellow
$webProc = Start-Process powershell `
    -ArgumentList "-NoExit -Command `"cd '$PSScriptRoot'; npm run dev --workspace=apps/web`"" `
    -PassThru -WindowStyle Minimized
$processes += $webProc
Write-Host "   Compilando Next.js (~20 segundos)..." -ForegroundColor DarkGray
Start-Sleep 22

# ── 9. Mostrar resultado ───────────────────────────────────────────────────
$webTunnelUrl | Set-Clipboard
Start-Process $webTunnelUrl

Write-Host "`n"
Write-Host "╔════════════════════════════════════════════════════════════╗" -ForegroundColor Green
Write-Host "║              ✅  DEMO LISTA PARA COMPARTIR                ║" -ForegroundColor Green
Write-Host "╠════════════════════════════════════════════════════════════╣" -ForegroundColor Green
Write-Host "║                                                            ║" -ForegroundColor Green
Write-Host "║  🔗 Link para compartir:                                  ║" -ForegroundColor Green
Write-Host "║                                                            ║" -ForegroundColor Green
$pad = 60 - $webTunnelUrl.Length
Write-Host "║  $webTunnelUrl$(' ' * [Math]::Max(0,$pad))║" -ForegroundColor White
Write-Host "║                                                            ║" -ForegroundColor Green
Write-Host "║  📋 URL copiada al portapapeles                           ║" -ForegroundColor Cyan
Write-Host "║  🌐 Abierta en tu navegador                               ║" -ForegroundColor Cyan
Write-Host "║                                                            ║" -ForegroundColor Green
Write-Host "║  Credenciales de demo:                                     ║" -ForegroundColor Green
Write-Host "║    Slug:  pesca-del-sur                                    ║" -ForegroundColor Yellow
Write-Host "║    Email: admin@pescadelsur.com                            ║" -ForegroundColor Yellow
Write-Host "║    Pass:  Admin1234!                                       ║" -ForegroundColor Yellow
Write-Host "║                                                            ║" -ForegroundColor Green
Write-Host "║  Panel ngrok → http://127.0.0.1:4040                      ║" -ForegroundColor DarkGray
Write-Host "╠════════════════════════════════════════════════════════════╣" -ForegroundColor Green
Write-Host "║  Presioná ENTER para cerrar la demo                       ║" -ForegroundColor DarkGray
Write-Host "╚════════════════════════════════════════════════════════════╝" -ForegroundColor Green

Read-Host
Cleanup
