# Run from cmd.exe or PowerShell. The personal key is passed locally, never in the download URL.
param([string]$Hub, [string]$Key, [switch]$Update)
$ErrorActionPreference = 'Stop'
if ($Key -cnotmatch '^sk-hub-[0-9a-f]{48}$') { throw 'Invalid hub key. Copy the full command again.' }

$root = if ($env:T3CODE_HOME) { $env:T3CODE_HOME } else { Join-Path $env:USERPROFILE '.t3' }
$userData = Join-Path $root 'userdata'
$settings = Join-Path $userData 'settings.json'
# Windows PowerShell 5.1 can lose nested arrays and case-sensitive keys with its JSON cmdlets.
Add-Type -AssemblyName System.Web.Extensions
$json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$config = if (Test-Path -LiteralPath $settings) { $json.DeserializeObject([IO.File]::ReadAllText($settings)) } else { @{} }

$cli = Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'
if (Test-Path -LiteralPath $cli) {
    if ($Update) {
        & $cli update
        if ($LASTEXITCODE -ne 0) { throw 'Antigravity CLI update failed.' }
    }
} else {
    # Recovery uses Google's standalone installer. Never update a T3-managed release in place.
    $cli = if (!$Update) { (Get-Command agy.exe -CommandType Application -ErrorAction SilentlyContinue).Source }
}
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
$runtime = Join-Path $root "tools\antigravity-acp\win32-$arch"
$managed = $false
if (!$Update -and !$cli -and (Test-Path -LiteralPath "$runtime\active.json")) {
    $release = (Get-Content -Raw -LiteralPath "$runtime\active.json" | ConvertFrom-Json).releaseId
    $managed = Test-Path -LiteralPath "$runtime\versions\$release\agy.exe" -PathType Leaf
}
if (!$cli -and !$managed) {
    Write-Host 'Installing Google Antigravity CLI...'
    $PSDefaultParameterValues['Invoke-WebRequest:UseBasicParsing'] = $true
    & ([scriptblock]::Create((Invoke-RestMethod 'https://antigravity.google/cli/install.ps1'))) --skip-aliases --skip-path
    $cli = Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'
}

$environment = @{
    CLOUD_CODE_URL = "$Hub/agy/cc"
    AICODE_ENDPOINT_URL = "$Hub/agy/aicode"
    USER_INFO_OVERRIDE_URL = "$Hub/agy/userinfo"
    AGY_ACP_FORCE_FILE_STORAGE = '1'
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE = '1'
}
# A T3-managed runtime moves to a new version directory on every update.
if ($cli) { $environment.AGY_REAL_BIN = $cli } else { $environment.AGY_T3_RUNTIME = $runtime }
$launcher = @'
@echo off
setlocal DisableDelayedExpansion
if defined AGY_T3_RUNTIME (
    for /f %%v in ('powershell.exe -NoProfile -Command "(Get-Content -Raw -LiteralPath (Join-Path $env:AGY_T3_RUNTIME active.json) | ConvertFrom-Json).releaseId"') do set "AGY_REAL_BIN=%AGY_T3_RUNTIME%\versions\%%v\agy.exe"
)
set "telemetry="
if /i "%~1"=="acp" set "telemetry=--disable-telemetry"
"%AGY_REAL_BIN%" %* %telemetry%
'@

if (!$config.providerInstances) { $config.providerInstances = @{} }
$providers = $config.providerInstances
if (!$providers.antigravity) { $providers.antigravity = @{ displayName = 'Antigravity' } }
$ag = $providers.antigravity
$ag.driver = 'antigravity'
$ag.enabled = $true
if (!$ag.config) { $ag.config = @{} }
$ag.config.authMethod = 'oauth-personal'
$ag.config.binaryPath = Join-Path $userData 'hub\agy.cmd'
$ag.environment = @($ag.environment | Where-Object {
    $_ -and !$environment.ContainsKey($_.name) -and $_.name -notin 'AGY_REAL_BIN', 'AGY_T3_RUNTIME'
}) + @($environment.GetEnumerator() | ForEach-Object {
    @{ name = $_.Key; value = $_.Value; sensitive = $false }
})

$token = @{
    token = @{
        access_token = $Key; token_type = 'Bearer'; refresh_token = 'hub-managed'
        expiry = '2099-01-01T00:00:00Z'; expires_in = 999999999
    }
    auth_method = 'consumer'; id_token_email = 'hub@local'
}
# T3 hashes the instance name. Leave other providers and the standalone Google login alone.
$profileId = 'ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32'
$profileDir = Join-Path $userData "providers\antigravity\$profileId\antigravity-acp"
function Write-HubFile($path, $value) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))
    $temp = "$path.$PID.tmp"
    try {
        [IO.File]::WriteAllText($temp, $value)
        if ([IO.File]::Exists($path)) { [IO.File]::Replace($temp, $path, [NullString]::Value) }
        else { [IO.File]::Move($temp, $path) }
    } finally { [IO.File]::Delete($temp) }
}
$updated = ConvertTo-Json -InputObject $config -Depth 100 -Compress
Write-HubFile $ag.config.binaryPath ($launcher -replace '\r?\n', "`r`n")
Write-HubFile "$profileDir\antigravity-oauth-token" (ConvertTo-Json -InputObject $token -Depth 4 -Compress)
Write-HubFile $settings $updated
Write-Host 'Antigravity is configured. Restart T3 Code.'
