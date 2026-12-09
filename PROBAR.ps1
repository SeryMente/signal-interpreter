[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
$manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $root 'manifest.json') | ConvertFrom-Json
if ($manifest.version -ne '0.10.64') { throw 'Manifiesto 0.10.64 no encontrado en esta carpeta.' }
$inventory = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $root 'payload-sha256.json') | ConvertFrom-Json
if ($inventory.schema -ne 'signal-interpreter-payload-sha256/v1') { throw 'Inventario SHA-256 no válido.' }
$verified = 0
foreach ($entry in $inventory.files) {
    $file = Join-Path $root ([string]$entry.path)
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Falta el archivo $($entry.path)" }
    $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
    if ($hash -ine [string]$entry.sha256) { throw "SHA-256 incorrecto: $($entry.path)" }
    $verified++
}
$sha = [Security.Cryptography.SHA256]::Create()
try { $digest = $sha.ComputeHash([Convert]::FromBase64String([string]$manifest.key)) } finally { $sha.Dispose() }
$id = -join ($digest[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
if ($id -ne 'ldpbjhobnfgmhdoehehdmnbhhjckebmj') { throw 'Identidad de la extensión incorrecta.' }
$profiles = @()
$userData = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
if (Test-Path -LiteralPath $userData) {
    foreach ($dir in Get-ChildItem -LiteralPath $userData -Directory) {
        foreach ($name in @('Secure Preferences','Preferences')) {
            $file = Join-Path $dir.FullName $name
            if (-not (Test-Path -LiteralPath $file)) { continue }
            try {
                $prefs = Get-Content -Raw -LiteralPath $file | ConvertFrom-Json
                $entry = $prefs.extensions.settings.PSObject.Properties[$id]
                if ($entry -and $entry.Value.path -and [IO.Path]::GetFullPath([string]$entry.Value.path).TrimEnd('\') -eq $root) {
                    $profiles += $dir.Name
                    break
                }
            } catch {}
        }
    }
}
$profiles = @($profiles | Select-Object -Unique)
Write-Output "PACKAGE_VERSION=$($manifest.version)"
Write-Output "PAYLOAD_SHA256=$verified/$($inventory.files.Count) PASS"
if ($profiles.Count -eq 1) {
    Write-Output "CHROME_PROFILE_LOAD=FOUND ($($profiles[0]))"
} else {
    Write-Output 'CHROME_PROFILE_LOAD=NOT_VERIFIED'
    Write-Output 'Carga manualmente la carpeta en chrome://extensions antes de repetir esta prueba.'
}
Write-Output 'No se abrió una llamada ni se probó audio real.'
