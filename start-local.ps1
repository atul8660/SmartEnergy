# SmartEnergy Studio - Local Startup Helper (Ports 3100 / 4100 / 8100)
$ErrorActionPreference = "Stop"

Write-Host "Checking MongoDB on 127.0.0.1:27017..."
$mongoUp = Test-NetConnection -ComputerName 127.0.0.1 -Port 27017 -InformationLevel Quiet
if (-not $mongoUp) {
  Write-Host "MongoDB is not running on port 27017. Please start MongoDB first." -ForegroundColor Red
  exit 1
}

$inUse = Get-NetTCPConnection -LocalPort 3100,4100,8100 -State Listen -ErrorAction SilentlyContinue
if ($inUse) {
  Write-Host "Ports 3100/4100/8100 already in use:" -ForegroundColor Yellow
  $inUse | Select-Object LocalPort, OwningProcess | Format-Table -AutoSize
  exit 1
}

Write-Host "Seeding demo database..."
npm run seed

Write-Host "Starting Python ML (8100), Express Backend (4100), Next.js Frontend (3100), and Simulator..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "ml-service\.venv\Scripts\python.exe -m uvicorn app:app --app-dir ml-service --host 127.0.0.1 --port 8100"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$env:PORT='4100'; `$env:ML_SERVICE_URL='http://127.0.0.1:8100'; `$env:CORS_ORIGIN='http://localhost:3100,http://127.0.0.1:3100'; npm run dev:backend"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "npx --prefix frontend next start -p 3100"
Start-Sleep -Seconds 3
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$env:SIMULATOR_API_URL='http://127.0.0.1:4100'; npm run dev:simulator"

Write-Host "Ready! Open http://localhost:3100 in your browser." -ForegroundColor Green
