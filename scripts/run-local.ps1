# Runs Cleany on this Windows computer, from the project folder:
#   dashboard       http://localhost:3030   (Cleany's team, and the partner companies under /company)
#   website         http://localhost:3031   (companies apply on its partner page: /en/partner)
#   Dashboard API   http://localhost:4030
#   Companies API   http://localhost:4230
# Start it with run-local.cmd (double-click) or: powershell -ExecutionPolicy Bypass -File scripts\run-local.ps1
# The first run installs the packages, creates the 'cleany' database (PostgreSQL asks for its 'postgres'
# password once) and fills it in, with the sample companies; later runs only update it and start the apps, each
# in its own window (close a window to stop that app). The App API: npm run dev:mobile, in its own window.

# "Continue": npm and psql write to stderr, which Windows PowerShell would otherwise treat as a failure; each
# step checks the exit code instead.
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Step($text) { Write-Host ""; Write-Host "== $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host ""; Write-Host $text -ForegroundColor Red; exit 1 }

function Listening($port) {
  try { $tcp = New-Object Net.Sockets.TcpClient("127.0.0.1", $port); $tcp.Close(); return $true } catch { return $false }
}

# 0. Not running already (a running app keeps files the update needs to replace)
foreach ($port in 3030, 3031, 4030, 4230) {
  if (Listening $port) { Fail "Something is already running on port $port (an earlier Cleany window?). Close it (or press Ctrl+C in it), then run this again." }
}

# Files the update no longer has (scripts\removed-files.txt): unzipping an update over the folder keeps them, and
# an old page or route could still answer. -LiteralPath: paths like app\[locale]\... aren't patterns.
$removed = Join-Path $root "scripts\removed-files.txt"
if (Test-Path -LiteralPath $removed) {
  foreach ($line in Get-Content -LiteralPath $removed) {
    $path = $line.Trim()
    if (-not $path -or $path.StartsWith("#") -or $path.Contains("..")) { continue }
    $full = Join-Path $root $path
    if (Test-Path -LiteralPath $full -PathType Leaf) { Remove-Item -LiteralPath $full -Force }
  }
}

# 1. Node.js 20.9 or newer
Step "Checking Node.js"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js isn't installed. Install the LTS version from https://nodejs.org, then run this again." }
$major = [int]((node -v).TrimStart("v").Split(".")[0])
if ($major -lt 20) { Fail "Node.js $(node -v) is too old: 20.9 or newer is needed (https://nodejs.org)." }
Write-Host "Node.js $(node -v)"

# 2. Settings files
foreach ($app in "dashboard", "dashboard-api", "partner-api") {
  if (-not (Test-Path "$app\.env.local")) { Fail "$app\.env.local is missing: copy $app\.env.example to $app\.env.local and fill it in (see README.md)." }
}

# 3. Packages (the first time, or after package-lock.json changed)
$installed = "node_modules\.package-lock.json"
if (-not (Test-Path $installed) -or ((Get-Item "package-lock.json" -Force).LastWriteTime -gt (Get-Item $installed -Force).LastWriteTime)) {
  Step "Installing the packages (a few minutes the first time)"
  npm install
  if ($LASTEXITCODE) { Fail "npm install failed (see above). Close any window still running Cleany, then try again." }
}

# 4. The database: PostgreSQL with the login and database in DATABASE_URL (dashboard-api\.env.local, unless
# DATABASE_URL is set in this window), by default the login 'cleany' (password 'cleany') and the database 'cleany'
$url = $env:DATABASE_URL
if (-not $url) {
  $line = Get-Content "dashboard-api\.env.local" | Where-Object { $_ -match "^\s*DATABASE_URL\s*=" } | Select-Object -First 1
  if ($line) { $url = ($line -replace "^\s*DATABASE_URL\s*=\s*", "").Trim().Trim('"') }
}
$dbUser = "cleany"; $dbPass = "cleany"; $dbName = "cleany"; $dbPort = 5432
if ($url) {
  try {
    $u = [Uri]$url
    $parts = $u.UserInfo.Split(":", 2)
    if ($parts[0]) { $dbUser = [Uri]::UnescapeDataString($parts[0]) }
    if ($parts.Count -gt 1) { $dbPass = [Uri]::UnescapeDataString($parts[1]) }
    if ($u.AbsolutePath.Trim("/")) { $dbName = $u.AbsolutePath.Trim("/") }
    if ($u.Port -gt 0) { $dbPort = $u.Port }
  } catch { }
}

Step "Checking the database"
$created = $false
npm run db:status *> $null
if ($LASTEXITCODE) {
  if (-not (Listening $dbPort) -and (Get-Command docker -ErrorAction SilentlyContinue)) {
    Step "Starting PostgreSQL in Docker"
    docker compose up -d postgres
    Start-Sleep -Seconds 10
    $created = $true
  } else {
    $psql = (Get-Command psql -ErrorAction SilentlyContinue).Source
    if (-not $psql) {
      $found = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue |
        Sort-Object { [int]($_.Directory.Parent.Name -replace "\D", "") } -Descending | Select-Object -First 1
      if ($found) { $psql = $found.FullName }
    }
    if (-not $psql) { Fail "PostgreSQL wasn't found. Install it (https://www.postgresql.org/download/windows/) or Docker Desktop, then run this again." }
    if ($dbUser -notmatch "^[a-z_][a-z0-9_]*$" -or $dbName -notmatch "^[a-z_][a-z0-9_]*$") {
      Fail "Create the login '$dbUser' and the database '$dbName' in PostgreSQL yourself (DATABASE_URL in dashboard-api\.env.local), then run this again."
    }
    # The login and the database, made (or put right) by PostgreSQL's own administrator, 'postgres'
    $sql = @'
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = '{0}') THEN ALTER ROLE {0} LOGIN PASSWORD '{1}';
  ELSE CREATE ROLE {0} LOGIN PASSWORD '{1}';
  END IF;
END $$;
SELECT 'CREATE DATABASE {2} OWNER {0}' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '{2}')\gexec
ALTER DATABASE {2} OWNER TO {0};
'@ -f $dbUser, $dbPass.Replace("'", "''"), $dbName
    $file = Join-Path ([IO.Path]::GetTempPath()) "cleany-create-database.sql"
    Set-Content -Path $file -Value $sql -Encoding ASCII
    for ($try = 1; $try -le 3; $try++) {
      Step "Creating the '$dbName' database: type the password of PostgreSQL's 'postgres' user (the one chosen when PostgreSQL was installed), then Enter"
      & $psql -h localhost -p $dbPort -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f $file
      if (-not $LASTEXITCODE) { $created = $true; break }
      if ($try -lt 3) { Write-Host "That didn't work (a wrong password?). Try again." -ForegroundColor Yellow }
    }
    Remove-Item $file -ErrorAction SilentlyContinue
    if (-not $created) { Fail "The '$dbName' database couldn't be created: PostgreSQL didn't accept the 'postgres' password." }
  }
  npm run db:status *> $null
  if ($LASTEXITCODE) { Fail "The database still can't be reached. Check DATABASE_URL in dashboard-api\.env.local and that PostgreSQL is running." }
}

Step "Updating the database"
npm run db:migrate
if ($LASTEXITCODE) { Fail "The database update failed (see above)." }
# --demo-if-loaded: when the database has the sample companies, sample data added since the last run appears too
# (what's there stays as it is)
Step "Cleany's services, settings and the first admin (only added the first time)"
node database/scripts/db.mjs seed --demo-if-loaded
if ($LASTEXITCODE) { Fail "Loading the starting data failed (see above)." }
if ($created) {
  Step "The sample companies (Sidra, Marjan, Najma, Rawda, Areej)"
  npm run db:seed:demo
  if ($LASTEXITCODE) { Fail "Loading the sample companies failed (see above)." }
}

# 5. The dashboard, the website and the two APIs, each in its own window
Step "Starting the Dashboard API, the Companies API, the dashboard and the website"
$apps = @(
  @{ title = "Cleany Dashboard API :4030"; script = "dev:api" },
  @{ title = "Cleany Companies API :4230"; script = "dev:partner" },
  @{ title = "Cleany dashboard :3030"; script = "dev:dashboard" },
  @{ title = "Cleany website :3031"; script = "dev:website" }
)
foreach ($app in $apps) {
  $command = "Set-Location '$root'; `$host.UI.RawUI.WindowTitle = '$($app.title)'; npm run $($app.script)"
  Start-Process powershell -ArgumentList "-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $command
  Start-Sleep -Seconds 2
}

Step "Opening the dashboard in your browser (the first page can take a minute to appear)"
Start-Sleep -Seconds 20
Start-Process "http://localhost:3030"
$admin = (Get-Content "dashboard-api\.env.local" | Where-Object { $_ -match "^SEED_SUPER_ADMIN_EMAIL=" } | Select-Object -First 1) -replace "^SEED_SUPER_ADMIN_EMAIL=", ""
Write-Host ""
Write-Host "Dashboard: http://localhost:3030" -ForegroundColor Green
Write-Host "Website, where companies apply (Become a partner): http://localhost:3031/en/partner" -ForegroundColor Green
if ($created) {
  Write-Host "Cleany team: $admin, with the password printed above (write it down: it's shown only once)." -ForegroundColor Yellow
} else {
  Write-Host "Cleany team: $admin, with the password shown the first time the database was filled."
}
Write-Host "Company: ops@sidra.qa (owner) or desk@sidra.qa (manager), password cleany123."
