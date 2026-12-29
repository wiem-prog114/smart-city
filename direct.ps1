<#
.SYNOPSIS
  Tableau de bord en direct : capteurs et véhicules simulés, base à part. Ctrl+C arrête tout.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\direct.ps1
  powershell -ExecutionPolicy Bypass -File .\direct.ps1 -Port 5440 -PortWeb 8502
#>
param([int]$Port = 5433, [int]$PortWeb = 8501)
$Python = Join-Path $PSScriptRoot 'frontend\.venv\Scripts\python.exe'
if (-not (Test-Path $Python)) {
    Write-Host "Venv absent : $Python. Le créer (voir frontend\README.md)." -ForegroundColor Red
    exit 1
}
& $Python (Join-Path $PSScriptRoot 'simulateur\direct.py') --port-pg $Port --port $PortWeb
exit $LASTEXITCODE
