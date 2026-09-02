[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$dashboardRoot = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $dashboardRoot ".local\pids.json"
$processIds = @()

if (Test-Path -LiteralPath $pidFile) {
    $saved = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
    $processIds += @($saved.api, $saved.web)
}

# npm starts Next.js as a child process. If an older stop only removed npm, recover the
# orphan by checking the dashboard ports and refusing to touch unrelated applications.
$listeners = Get-NetTCPConnection -State Listen -LocalPort 3000, 8000 -ErrorAction SilentlyContinue
foreach ($listener in $listeners) {
    $candidate = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" `
        -ErrorAction SilentlyContinue
    if ($candidate.CommandLine -like "*$dashboardRoot*") {
        $processIds += $listener.OwningProcess
    }
}

foreach ($processId in @($processIds | Where-Object { $_ } | Sort-Object -Unique)) {
    # /T is important: terminate npm/uvicorn and every child they spawned.
    & taskkill.exe /PID $processId /T /F 2>$null | Out-Null
}

if (Test-Path -LiteralPath $pidFile) {
    Remove-Item -LiteralPath $pidFile -Force
}
Write-Host "Actuate dashboard services stopped."
