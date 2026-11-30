$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (-not (Test-Path '.env')) {
    $secret = node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
    $template = Get-Content -LiteralPath '.env.example' -Raw
    $template.Replace('SESSION_SECRET=', "SESSION_SECRET=$secret") | Set-Content -Encoding ascii '.env'
}
if (-not (Test-Path 'infra/s3.json')) {
    Copy-Item 'infra/s3.example.json' 'infra/s3.json'
}

