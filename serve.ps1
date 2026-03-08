# Simple HTTP server for stock-charts static files
# Usage: powershell -ExecutionPolicy Bypass -File serve.ps1

$port   = 4000
$root   = $PSScriptRoot
if (-not $root) { $root = Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $root) { $root = (Get-Location).Path }
$prefix = "http://localhost:$port/"

$mimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json'
  '.ico'  = 'image/x-icon'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.svg'  = 'image/svg+xml'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
$listener.Start()

Write-Host "Serving $root"
Write-Host "Open: $prefix"
Write-Host "Press Ctrl+C to stop."

try {
  while ($listener.IsListening) {
    $ctx  = $listener.GetContext()
    $req  = $ctx.Request
    $resp = $ctx.Response

    try {

    $urlPath = $req.Url.LocalPath

    # ── World News RSS route ──────────────────────────────────
    if ($urlPath -eq '/news') {
      try {
        $newsUrl = 'https://feeds.bbci.co.uk/news/world/rss.xml'
        $wc = New-Object System.Net.WebClient
        $wc.Headers.Add('User-Agent',
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36')
        $wc.Headers.Add('Accept', 'application/rss+xml, application/xml, text/xml, */*')
        $bytes = $wc.DownloadData($newsUrl)
        $resp.ContentType = 'text/xml; charset=utf-8'
        $resp.Headers.Add('Access-Control-Allow-Origin', '*')
        $resp.StatusCode = 200
        $resp.ContentLength64 = $bytes.Length
        $resp.OutputStream.Write($bytes, 0, $bytes.Length)
      } catch {
        $resp.StatusCode = 502
        $msg = [System.Text.Encoding]::UTF8.GetBytes("News fetch error: $_")
        $resp.OutputStream.Write($msg, 0, $msg.Length)
      }
      $resp.OutputStream.Close()
      continue
    }
    # ─────────────────────────────────────────────────────────

    # ── Yahoo Finance proxy route ─────────────────────────────
    if ($urlPath -eq '/proxy') {
      $targetUrl  = $req.QueryString['url']
      $allowedHosts = @('query1.finance.yahoo.com', 'query2.finance.yahoo.com')

      $isAllowed = $false
      if ($targetUrl) {
        try {
          $uri = [System.Uri]$targetUrl
          $isAllowed = $allowedHosts -contains $uri.Host
        } catch {}
      }

      if ($isAllowed) {
        try {
          $wc = New-Object System.Net.WebClient
          $wc.Headers.Add('User-Agent',
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36')
          $wc.Headers.Add('Accept', 'application/json, */*')
          $bytes = $wc.DownloadData($targetUrl)
          $resp.ContentType = 'application/json; charset=utf-8'
          $resp.Headers.Add('Access-Control-Allow-Origin', '*')
          $resp.StatusCode = 200
          $resp.ContentLength64 = $bytes.Length
          $resp.OutputStream.Write($bytes, 0, $bytes.Length)
        } catch {
          $resp.StatusCode = 502
          $msg = [System.Text.Encoding]::UTF8.GetBytes("Proxy error: $_")
          $resp.OutputStream.Write($msg, 0, $msg.Length)
        }
      } else {
        $resp.StatusCode = 400
        $msg = [System.Text.Encoding]::UTF8.GetBytes('Bad proxy target')
        $resp.OutputStream.Write($msg, 0, $msg.Length)
      }
      $resp.OutputStream.Close()
      continue
    }
    # ─────────────────────────────────────────────────────────

    if ($urlPath -eq '/') { $urlPath = '/index.html' }
    $filePath = Join-Path $root $urlPath.TrimStart('/')

    if (Test-Path $filePath -PathType Leaf) {
      $ext  = [System.IO.Path]::GetExtension($filePath)
      $mime = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { 'application/octet-stream' }
      $bytes = [System.IO.File]::ReadAllBytes($filePath)
      $resp.ContentType   = $mime
      $resp.ContentLength64 = $bytes.Length
      $resp.StatusCode    = 200
      $resp.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $resp.StatusCode = 404
      $msg  = [System.Text.Encoding]::UTF8.GetBytes("Not found: $urlPath")
      $resp.OutputStream.Write($msg, 0, $msg.Length)
    }
    $resp.OutputStream.Close()

    } catch {
      try {
        $resp.StatusCode = 500
        $resp.OutputStream.Close()
      } catch {}
    }
  }
} finally {
  $listener.Stop()
}
