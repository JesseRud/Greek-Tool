# Greek Study Tool – Daten herunterladen und aufbereiten
# Aufruf (im Projektordner):  powershell -ExecutionPolicy Bypass -File build\build.ps1
# Optional: -SkipDownload  (vorhandene Rohdaten in .\raw verwenden)
param([switch]$SkipDownload)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$raw = Join-Path $root 'raw'
New-Item -ItemType Directory -Force $raw | Out-Null

function Get-File($url, $name) {
  $target = Join-Path $raw $name
  Write-Host "Lade $name ..."
  & curl.exe -sL --retry 3 -o $target $url
  if ($LASTEXITCODE -ne 0) { throw "Download fehlgeschlagen: $url" }
}

if (-not $SkipDownload) {
  Get-File 'https://codeload.github.com/PerseusDL/treebank_data/zip/refs/heads/master' 'treebank.zip'
  Get-File 'https://codeload.github.com/PerseusDL/lexica/zip/refs/heads/master' 'lexica.zip'
  Get-File 'https://codeload.github.com/PerseusDL/canonical-greekLit/zip/refs/heads/master' 'greekLit.zip'
  Get-File 'https://kaikki.org/dewiktionary/Altgriechisch/kaikki.org-dictionary-Altgriechisch.jsonl' 'wikt_de.jsonl'
  Get-File 'https://kaikki.org/dictionary/Ancient%20Greek/kaikki.org-dictionary-AncientGreek.jsonl' 'wikt_en.jsonl'
  # Pape, Handwoerterbuch der griechischen Sprache (gemeinfrei, Zeno.org) als StarDict
  Get-File 'https://tovotu.de/data/stardict/pape_gr-de.zip' 'pape.zip'
  # weitere Texte: First1KGreek (CC BY-SA), Gorman Trees (CC0, annotiert), SBLGNT + MorphGNT (annotiert)
  Get-File 'https://codeload.github.com/OpenGreekAndLatin/First1KGreek/zip/refs/heads/master' 'first1k.zip'
  Get-File 'https://codeload.github.com/perseids-publications/gorman-trees/zip/refs/heads/master' 'gorman.zip'
  Get-File 'https://codeload.github.com/morphgnt/sblgnt/zip/refs/heads/master' 'sblgnt.zip'
  Push-Location $raw
  foreach ($z in 'treebank.zip', 'lexica.zip', 'greekLit.zip', 'first1k.zip', 'gorman.zip', 'sblgnt.zip') { Write-Host "Entpacke $z ..."; tar -xf $z }
  New-Item -ItemType Directory -Force 'pape' | Out-Null; tar -xf 'pape.zip' -C 'pape'
  Pop-Location
}

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$exe = Join-Path $PSScriptRoot 'Builder.exe'
& $csc /nologo /optimize+ /platform:x64 "/out:$exe" /r:System.Web.Extensions.dll /r:System.Xml.Linq.dll (Join-Path $PSScriptRoot 'Builder.cs')
if ($LASTEXITCODE -ne 0) { throw 'Kompilieren fehlgeschlagen' }

$data = Join-Path $root 'data'
# Nur die von diesem Skript erzeugten Ordner/Dateien löschen. data\gemoll und data\gemoll_raw
# (Gemoll-Scan, Rohdaten, eigene Korrekturen) und alles Unbekannte bleiben unangetastet.
foreach ($d in 'dict', 'lex', 'lsj', 'morph', 'pape', 'para', 'texts', 'texts2') {
  $p = Join-Path $data $d
  if (Test-Path $p) { Remove-Item -Recurse -Force $p }
}
foreach ($f in 'stats.js', 'manifest.json') { $p = Join-Path $data $f; if (Test-Path $p) { Remove-Item -Force $p } }
& $exe $root
if ($LASTEXITCODE -ne 0) { throw 'Aufbereitung fehlgeschlagen' }
& (Join-Path $PSScriptRoot 'make-web.ps1')
Write-Host "Fertig. index.html im Browser oeffnen."
