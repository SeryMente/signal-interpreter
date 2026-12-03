[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($PSScriptRoot)
$manifestPath = Join-Path $root 'manifest.json'
$inventoryPath = Join-Path $root 'payload-sha256.json'
$manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath $manifestPath | ConvertFrom-Json
if ($manifest.name -ne 'Signal Interpreter' -or $manifest.version -ne '0.10.58') {
    throw 'Unexpected Signal Interpreter package version; no installation action was performed.'
}
$sha = [Security.Cryptography.SHA256]::Create()
try {
    $digest = $sha.ComputeHash([Convert]::FromBase64String([string]$manifest.key))
} finally {
    $sha.Dispose()
}
$id = -join ($digest[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
if ($id -ne 'ldpbjhobnfgmhdoehehdmnbhhjckebmj') {
    throw 'Extension identity mismatch; no installation action was performed.'
}
$inventory = Get-Content -Raw -Encoding UTF8 -LiteralPath $inventoryPath | ConvertFrom-Json
if ($inventory.schema -ne 'signal-interpreter-payload-sha256/v1' -or -not ($inventory.files -is [System.Array])) {
    throw 'Payload inventory schema is invalid.'
}
if ($inventory.files.Count -lt 50) { throw 'Payload inventory is unexpectedly small.' }
$seen = @{}
foreach ($entry in $inventory.files) {
    $relative = [string]$entry.path
    $expected = [string]$entry.sha256
    if ([string]::IsNullOrWhiteSpace($relative) -or $relative -match '\s' -or $expected -notmatch '^[A-Fa-f0-9]{64}$') {
        throw 'Malformed payload inventory entry.'
    }
    if ([IO.Path]::IsPathRooted($relative) -or $relative -match '(^|[/\\])\.\.([/\\]|$)') {
        throw "Unsafe payload path: $relative"
    }
    $key = $relative.Replace([char]92, '/').ToLowerInvariant()
    if ($seen.ContainsKey($key)) { throw "Duplicate payload path: $relative" }
    $seen[$key] = $true
    $file = Join-Path $root $relative
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing payload file: $relative" }
    $actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
    if ($actual -ine $expected) { throw "Payload SHA-256 mismatch: $relative" }
}
$chrome = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
if ($chrome) {
    $owner = Invoke-CimMethod -InputObject $chrome -MethodName GetOwnerSid
    if ($owner.ReturnValue -ne 0 -or $owner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) {
        throw 'Chrome belongs to a different Windows user. Run this validation as the same user that runs Chrome.'
    }
}
$receipt = [ordered]@{
    Version = $manifest.version
    Root = $root
    Identity = $id
    PayloadFiles = $inventory.files.Count
    PayloadSha256 = 'PASS'
    NativeCaptionBridge = 'REMOVED_FROM_PACKAGE'
    ChromeLoaded = 'NO_VERIFICADO'
    ChromeRestarted = $false
    LiveCallTest = 'NOT_PERFORMED'
}
[IO.File]::WriteAllText((Join-Path $root 'INSTALACION-RESULTADO.json'), ($receipt | ConvertTo-Json -Depth 4), [Text.UTF8Encoding]::new($false))
Write-Output "PACKAGE_VERSION=$($manifest.version)"
Write-Output "EXTENSION_ID=$id"
Write-Output "PAYLOAD_FILES=$($inventory.files.Count)"
Write-Output 'PAYLOAD_SHA256=PASS'
Write-Output 'NATIVE_CAPTION_BRIDGE=REMOVED'
Write-Output 'CHROME_RESTARTED=NO'
Write-Output 'Carga manualmente esta carpeta en chrome://extensions mediante "Cargar descomprimida".'
