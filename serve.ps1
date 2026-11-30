# Kleiner lokaler Webserver für das Greek Study Tool (nur localhost)
param([int]$Port = 0, [switch]$Open)
# Port: Parameter > Umgebungsvariable PORT (z. B. von der Vorschau vergeben) > 8765
if ($Port -le 0) { $Port = if ($env:PORT) { [int]$env:PORT } else { 8765 } }
$root = $PSScriptRoot
[Console]::OutputEncoding = [Text.Encoding]::UTF8   # Ausgaben der Aufbereitung (Umlaute) korrekt übernehmen
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8';
            '.json' = 'application/json; charset=utf-8'; '.png' = 'image/png'; '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.txt' = 'text/plain; charset=utf-8'; '.csv' = 'text/csv; charset=utf-8'; '.webp' = 'image/webp' }
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() }
catch {
  # Port belegt – meist läuft der Server schon (z. B. über Start.bat)
  Write-Host "Port $Port ist bereits belegt. Läuft das Greek Study Tool schon? Dann einfach http://localhost:$Port/ öffnen."
  if ($Open) { Start-Process "http://localhost:$Port/" }
  exit 1
}
Write-Host "Greek Study Tool laeuft auf http://localhost:$Port/  (Beenden mit Strg+C)"
if ($Open) { Start-Process "http://localhost:$Port/" }
try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $res = $ctx.Response
    try {
      $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
      if ($path -eq '') { $path = 'index.html' }
      # Prüfansicht Gemoll: korrigierten Seitenindex speichern (nur diese eine Datei, mit Sicherungskopie)
      if ($ctx.Request.HttpMethod -eq 'POST' -and $path -eq 'api/gemoll/seitenindex') {
        $reader = New-Object IO.StreamReader($ctx.Request.InputStream, [Text.Encoding]::UTF8)
        $body = $reader.ReadToEnd(); $reader.Close()
        $target = Join-Path $root 'data\gemoll\seitenindex.csv'
        if (Test-Path $target) { Copy-Item $target (Join-Path $root 'data\gemoll\seitenindex.bak.csv') -Force }
        [IO.File]::WriteAllText($target, $body, (New-Object Text.UTF8Encoding $true))
        $msg = [Text.Encoding]::UTF8.GetBytes('{"ok":true}')
        $res.ContentType = 'application/json'; $res.ContentLength64 = $msg.Length; $res.OutputStream.Write($msg, 0, $msg.Length)
        continue
      }
      # Prüfansicht Einträge: Korrekturen speichern (nur diese eine Datei, mit Sicherungskopie)
      if ($ctx.Request.HttpMethod -eq 'POST' -and $path -eq 'api/gemoll/korrekturen') {
        $reader = New-Object IO.StreamReader($ctx.Request.InputStream, [Text.Encoding]::UTF8)
        $body = $reader.ReadToEnd(); $reader.Close()
        $target = Join-Path $root 'data\gemoll\eintraege_korrekturen.csv'
        if (Test-Path $target) { Copy-Item $target (Join-Path $root 'data\gemoll\eintraege_korrekturen.bak.csv') -Force }
        [IO.File]::WriteAllText($target, $body, (New-Object Text.UTF8Encoding $true))
        $msg = [Text.Encoding]::UTF8.GetBytes('{"ok":true}')
        $res.ContentType = 'application/json'; $res.ContentLength64 = $msg.Length; $res.OutputStream.Write($msg, 0, $msg.Length)
        continue
      }
      # Eintragsindex neu berechnen (Seitenindex + Korrekturen übernehmen; OCR ist zwischengespeichert)
      if ($ctx.Request.HttpMethod -eq 'POST' -and $path -eq 'api/gemoll/rebuild') {
        $log = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'build\build_gemoll.ps1') -Stage entries 2>&1 | Out-String
        $ok = $LASTEXITCODE -eq 0
        $json = '{"ok":' + ($(if ($ok) { 'true' } else { 'false' })) + ',"log":' + (ConvertTo-Json ($log.Trim())) + '}'
        $msg = [Text.Encoding]::UTF8.GetBytes($json)
        $res.ContentType = 'application/json; charset=utf-8'; $res.ContentLength64 = $msg.Length; $res.OutputStream.Write($msg, 0, $msg.Length)
        continue
      }
      $file = [IO.Path]::GetFullPath((Join-Path $root $path))
      if (-not $file.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
        $res.StatusCode = 404
      } else {
        $ext = [IO.Path]::GetExtension($file).ToLowerInvariant()
        $res.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { 'application/octet-stream' }
        $res.Headers.Add('Cache-Control', 'no-cache')
        $bytes = [IO.File]::ReadAllBytes($file)
        $res.ContentLength64 = $bytes.Length
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
      }
    } catch { $res.StatusCode = 500 }
    finally { $res.OutputStream.Close() }
  }
} finally { $listener.Stop() }
