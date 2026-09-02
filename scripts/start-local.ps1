[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$dashboardRoot = Split-Path -Parent $PSScriptRoot
$workspaceRoot = Split-Path -Parent $dashboardRoot
$pipelineRoot = Join-Path $workspaceRoot "datraai-pipeline"
$apiRoot = Join-Path $dashboardRoot "apps\api"
$apiPython = Join-Path $apiRoot ".venv\Scripts\python.exe"
$corePython = Join-Path $pipelineRoot ".venv\Scripts\python.exe"
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source

foreach ($required in @(
    $apiPython,
    $corePython,
    (Join-Path $pipelineRoot "src\actuate\__init__.py"),
    (Join-Path $dashboardRoot "node_modules")
)) {
    if (-not (Test-Path -LiteralPath $required)) {
        throw "Missing local dependency: $required`nRun .\setup-dashboard.cmd once, then retry."
    }
}

function Test-LocalPort([int]$Port) {
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $task = $client.ConnectAsync("127.0.0.1", $Port)
        return $task.Wait(250) -and $client.Connected
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

foreach ($port in @(8000, 3000)) {
    if (Test-LocalPort $port) {
        throw "Port $port is already in use. Run .\stop-dashboard.cmd or close the existing server."
    }
}

$runtimeRoot = Join-Path $dashboardRoot ".local"
$storageRoot = Join-Path $runtimeRoot "storage"
New-Item -ItemType Directory -Force -Path $runtimeRoot, $storageRoot | Out-Null
$databasePath = (Join-Path $runtimeRoot "dev.db").Replace("\", "/")

$devKey = "act_local_$([Guid]::NewGuid().ToString('N'))"
$env:ACTUATE_CORE_ROOT = $pipelineRoot
$env:ACTUATE_CORE_PYTHON = $corePython
$env:ACTUATE_WORKER_MODE = "thread"
$env:ACTUATE_AUTO_TASK = "false"
$env:STORAGE_ROOT = $storageRoot
$env:DATABASE_URL = "sqlite:///$databasePath"
$env:ENABLE_DEV_AUTH = "true"
$env:DEV_API_KEY = $devKey
$env:NEXT_PUBLIC_API_KEY = $devKey
$env:NEXT_PUBLIC_API_URL = "/api"
$env:API_PROXY_TARGET = "http://127.0.0.1:8000"

$apiOut = Join-Path $runtimeRoot "api.stdout.log"
$apiErr = Join-Path $runtimeRoot "api.stderr.log"
$webOut = Join-Path $runtimeRoot "web.stdout.log"
$webErr = Join-Path $runtimeRoot "web.stderr.log"

$api = Start-Process -FilePath $apiPython `
    -ArgumentList @("-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8000") `
    -WorkingDirectory $apiRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $apiOut -RedirectStandardError $apiErr
$web = Start-Process -FilePath $npm `
    -ArgumentList @("run", "dev", "--workspace", "web") `
    -WorkingDirectory $dashboardRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $webOut -RedirectStandardError $webErr

@{ api = $api.Id; web = $web.Id } | ConvertTo-Json | Set-Content -Path (Join-Path $runtimeRoot "pids.json")

try {
    $deadline = (Get-Date).AddSeconds(60)
    do {
        if ($api.HasExited) { throw "API stopped during startup. See $apiErr" }
        try {
            $health = Invoke-RestMethod -Uri "http://127.0.0.1:8000/health" -TimeoutSec 2
        } catch {
            $health = $null
        }
        if ($health.status -eq "ok") { break }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    if ($health.status -ne "ok") { throw "API did not become healthy. See $apiErr" }

    $deadline = (Get-Date).AddSeconds(60)
    do {
        if ($web.HasExited) { throw "Web app stopped during startup. See $webErr" }
        try {
            $response = Invoke-WebRequest -Uri "http://127.0.0.1:3000" -TimeoutSec 2 -UseBasicParsing
        } catch {
            $response = $null
        }
        if ($response.StatusCode -eq 200) { break }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    if ($response.StatusCode -ne 200) { throw "Web app did not become ready. See $webErr" }
} catch {
    Stop-Process -Id $api.Id, $web.Id -Force -ErrorAction SilentlyContinue
    throw
}

Start-Process "http://localhost:3000"
Write-Host "Actuate dashboard is running at http://localhost:3000"
Write-Host "It is connected to Core at $pipelineRoot"
Write-Host "Run .\stop-dashboard.cmd to stop both services."
