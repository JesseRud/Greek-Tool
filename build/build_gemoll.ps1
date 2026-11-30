# Gemoll (1908): Scan aus data\gemoll_raw aufbereiten -> data\gemoll
# Aufruf: powershell -ExecutionPolicy Bypass -File build\build_gemoll.ps1 [-Stage pages] [-Force]
# Benötigt in tools\: openjpeg (opj_decompress), libwebp (cwebp), tesseract mit grc (ab Etappe 3)
param([string]$Stage = 'pages', [switch]$Force)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$exe = Join-Path $PSScriptRoot 'GemollBuild.exe'
& $csc /nologo /optimize+ /platform:x64 "/out:$exe" /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Drawing.dll (Join-Path $PSScriptRoot 'GemollBuild.cs') (Join-Path $PSScriptRoot 'GemollEntries.cs')
if ($LASTEXITCODE -ne 0) { throw 'Kompilieren fehlgeschlagen' }
$a = @($root, $Stage); if ($Force) { $a += '--force' }
& $exe @a
exit $LASTEXITCODE
