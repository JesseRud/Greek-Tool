# Erzeugt data\manifest.json (Dateiliste für den Offline-Download) und den Upload-Ordner .\web
# Aufruf: powershell -ExecutionPolicy Bypass -File build\make-web.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$data = Join-Path $root 'data'
if (-not (Test-Path $data)) { throw 'Ordner data fehlt - zuerst build\build.ps1 ausfuehren.' }

# Dateiliste mit Größen; Version = Zeitpunkt des Aufrufs
$files = New-Object System.Collections.Generic.List[string]
foreach ($f in Get-ChildItem $data -Recurse -File -Include *.js, *.webp | Where-Object { $_.FullName -notmatch '\\(gemoll_raw|samples|work)\\' -and $_.Name -ne 'review_boxes.js' }) {
  $rel = 'data/' + $f.FullName.Substring($data.Length + 1).Replace('\', '/')
  $files.Add('["' + $rel + '",' + $f.Length + ']')
}
$version = Get-Date -Format 'yyyyMMddHHmm'
$json = '{"version":"' + $version + '","files":[' + ($files -join ',') + ']}'
[IO.File]::WriteAllText((Join-Path $data 'manifest.json'), $json, (New-Object Text.UTF8Encoding $false))
Write-Host "data\manifest.json: $($files.Count) Dateien, Version $version"

# Upload-Ordner zusammenstellen
$web = Join-Path $root 'web'
New-Item -ItemType Directory -Force $web | Out-Null
foreach ($f in 'index.html', 'manifest.webmanifest', 'sw.js') { Copy-Item (Join-Path $root $f) $web -Force }
foreach ($d in 'app', 'data') {
  # Gemoll-Rohdaten, Arbeits-/Prüfdateien und Probebilder gehören nicht in die App
  robocopy (Join-Path $root $d) (Join-Path $web $d) /MIR /XD gemoll_raw samples work /XF *.csv *.tsv review_boxes.js gemoll-review.js gemoll-entries.js /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Kopieren von $d fehlgeschlagen" }
}
$size = (Get-ChildItem $web -Recurse -File | Measure-Object Length -Sum)
Write-Host ("Upload-Ordner web: {0} Dateien, {1:N0} MB" -f $size.Count, ($size.Sum / 1MB))
