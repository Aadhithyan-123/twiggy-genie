# Ensure we keep running past non-fatal stderr from native tools like createdb
$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$DataDir = Join-Path $RootDir "data"
$DbName = "twiggy_genie_aadhithyan"

Write-Host "==> Twiggy Genie Windows One-Command Launcher" -ForegroundColor Cyan

# 1. Ensure dataset JSONs exist in data\
if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
$needed = @("restaurants.json", "dishes.json", "intents.json")
$missing = $needed | Where-Object { -not (Test-Path (Join-Path $DataDir $_)) }
if ($missing.Count -gt 0) {
    Write-Host "==> Downloading official dataset into data\..." -ForegroundColor Yellow
    $zipPath = Join-Path $env:TEMP "twiggy_genie_v1.zip"
    $tmpDir = Join-Path $env:TEMP "twiggy_genie_data_tmp"
    if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir }
    Invoke-WebRequest -Uri "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip" -OutFile $zipPath
    Expand-Archive -Force -Path $zipPath -DestinationPath $tmpDir
    Get-ChildItem -Path $tmpDir -Recurse -Include $needed | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination (Join-Path $DataDir $_.Name) -Force
    }
    Remove-Item -Force $zipPath -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue
    Write-Host "==> Dataset ready in data\" -ForegroundColor Green
}

# 2. Ensure backend\.env exists
$EnvFile = Join-Path $BackendDir ".env"
$PgPassword = $null
if (-not (Test-Path $EnvFile)) {
    $SecurePw = Read-Host "Enter your PostgreSQL password for user 'postgres'" -AsSecureString
    $PgPassword = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePw))
    $EncodedPw = [uri]::EscapeDataString($PgPassword)
    $ConfirmSecret = -join ((1..48) | ForEach-Object { "{0:x}" -f (Get-Random -Max 16) })
    $TokenPepper = -join ((1..48) | ForEach-Object { "{0:x}" -f (Get-Random -Max 16) })
    @"
PORT=3001
NODE_ENV=development
DATABASE_URL=postgresql://postgres:${EncodedPw}@localhost:5432/${DbName}
DATASET_DIR=../data
ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
CONFIRM_SECRET=${ConfirmSecret}
TOKEN_PEPPER=${TokenPepper}
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_API_KEY=
OPENWEATHER_API_KEY=
SSE_STEP_INTERVAL_MS=15000
RECONFIRM_THRESHOLD_INR=2000
"@ | Set-Content -Path $EnvFile -Encoding UTF8
    Write-Host "==> Created backend\.env with random secrets. Add GEMINI_API_KEY & OPENWEATHER_API_KEY if needed." -ForegroundColor Green
} else {
    $dbLine = Get-Content $EnvFile | Where-Object { $_ -match "^DATABASE_URL=" } | Select-Object -First 1
    if ($dbLine -match "postgresql://[^:]+:([^@]+)@") {
        $PgPassword = [uri]::UnescapeDataString($Matches[1])
    }
}

# 3. Ensure PostgreSQL DB & schema exist
$pgBin = $null
if (Get-Command "psql" -ErrorAction SilentlyContinue) {
    $pgBin = Split-Path (Get-Command "psql").Source
} else {
    $found = Get-ChildItem "C:\Program Files\PostgreSQL" -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        Select-Object -First 1
    if ($found -and (Test-Path (Join-Path $found.FullName "bin\psql.exe"))) {
        $pgBin = Join-Path $found.FullName "bin"
    }
}

if ($pgBin) {
    $createdb = Join-Path $pgBin "createdb.exe"
    $psql = Join-Path $pgBin "psql.exe"
    $oldPgPw = $env:PGPASSWORD
    if ($PgPassword) { $env:PGPASSWORD = $PgPassword }
    Write-Host "==> Ensuring database '$DbName' & schema..." -ForegroundColor Yellow

    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $exists = & $psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$DbName'" 2>$null
    if (-not ($exists -and $exists.Trim() -eq "1")) {
        & $createdb -U postgres $DbName 2>&1 | Out-Null
    }
    $ErrorActionPreference = $prevPref

    & $psql -U postgres -d $DbName -v ON_ERROR_STOP=1 -f (Join-Path $BackendDir "db\schema.sql") | Out-Null
    $env:PGPASSWORD = $oldPgPw
} else {
    Write-Host "WARNING: psql not found. Ensure DATABASE_URL in backend\.env points to a running Postgres DB (e.g. Neon)." -ForegroundColor Yellow
}

# 4. Install dependencies & seed DB
Write-Host "==> Installing backend dependencies & seeding DB..." -ForegroundColor Yellow
Push-Location $BackendDir
if (-not (Test-Path "node_modules")) { npm install }
npm run db:seed
Pop-Location

Write-Host "==> Installing frontend dependencies..." -ForegroundColor Yellow
Push-Location $FrontendDir
if (-not (Test-Path "node_modules")) { npm install }
Pop-Location

# 5. Launch both Backend (:3001) and Frontend (:5173)
Write-Host "==> Cleaning up any previous Twiggy Genie servers..." -ForegroundColor Yellow
Stop-Process -Name node -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 500
Write-Host "==> Starting Backend (http://localhost:3001) and Frontend (http://localhost:5173)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$BackendDir'; npm run dev"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$FrontendDir'; npm run dev"
Write-Host "==> Done! Open http://localhost:5173 in your browser." -ForegroundColor Cyan
