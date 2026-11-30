# Khởi động bản build với PostgreSQL và SeaweedFS của riêng W10.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

function Assert-Exit([string]$message) {
    if ($LASTEXITCODE -ne 0) {
        throw $message
    }
}

& .\scripts\setup.ps1
docker info --format '{{.ServerVersion}}'
Assert-Exit 'Hãy mở Docker Desktop, chờ Linux engine sẵn sàng và chạy lại.'

if (-not (Test-Path 'node_modules/.bin/tsx.cmd')) {
    npm.cmd ci
    Assert-Exit 'Cài thư viện npm thất bại.'
}

docker compose --profile storage up -d --wait
Assert-Exit 'Không khởi động được PostgreSQL hoặc SeaweedFS.'

npm.cmd run migrate
Assert-Exit 'Không áp dụng được migration và seed.'

$gateway = Get-Content -LiteralPath 'infra/s3.json' -Raw | ConvertFrom-Json
$admin = $gateway.identities | Where-Object { $_.actions -contains 'Admin' } | Select-Object -First 1
$oldAccess = $env:S3_ACCESS_KEY
$oldSecret = $env:S3_SECRET_KEY
try {
    $env:S3_ACCESS_KEY = $admin.credentials[0].accessKey
    $env:S3_SECRET_KEY = $admin.credentials[0].secretKey
    for ($attempt = 1; $attempt -le 12; $attempt++) {
        npm.cmd run storage -- --bootstrap
        if ($LASTEXITCODE -eq 0) {
            break
        }
        if ($attempt -eq 12) {
            throw 'Không tạo hoặc mở được bucket. Xem docker compose logs seaweed.'
        }
        Start-Sleep -Seconds 3
    }
} finally {
    $env:S3_ACCESS_KEY = $oldAccess
    $env:S3_SECRET_KEY = $oldSecret
}

npm.cmd run build
Assert-Exit 'Build ứng dụng thất bại.'

$env:PORT = '3010'
$env:ORIGINS = 'http://localhost:3010'
Write-Host 'Mở http://localhost:3010 sau khi thấy dòng Chat server.'
npm.cmd start

