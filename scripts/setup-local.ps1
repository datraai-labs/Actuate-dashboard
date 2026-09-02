[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$dashboardRoot = Split-Path -Parent $PSScriptRoot
$apiRoot = Join-Path $dashboardRoot "apps\api"
$python = (Get-Command python -ErrorAction Stop).Source
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source
$apiPython = Join-Path $apiRoot ".venv\Scripts\python.exe"

if (-not (Test-Path -LiteralPath $apiPython)) {
    & $python -m venv (Join-Path $apiRoot ".venv")
    if ($LASTEXITCODE -ne 0) { throw "Could not create the dashboard API virtual environment." }
}
& $apiPython -m pip install -r (Join-Path $apiRoot "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Could not install the dashboard API dependencies." }
& $npm install --prefix $dashboardRoot
if ($LASTEXITCODE -ne 0) { throw "Could not install the dashboard web dependencies." }
