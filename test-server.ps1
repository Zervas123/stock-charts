# Test: start server in background job, make one request, print result, exit
$root   = '\\BDAWG\Cloud\Home_network\CODING_PROJECTS\stock-charts'
$prefix = 'http://localhost:8080/'

$job = Start-Job -ScriptBlock {
  param($root, $prefix)
  $listener = [System.Net.HttpListener]::new()
  $listener.Prefixes.Add($prefix)
  $listener.Start()
  Write-Host "READY"

  $ctx = $listener.GetContext()
  $path = $ctx.Request.Url.LocalPath
  if ($path -eq '/') { $path = '/index.html' }
  $file = Join-Path $root $path.TrimStart('/')

  if (Test-Path $file -PathType Leaf) {
    $bytes = [System.IO.File]::ReadAllBytes($file)
    $ctx.Response.StatusCode      = 200
    $ctx.Response.ContentType     = 'text/html; charset=utf-8'
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    Write-Host "Served: $file ($($bytes.Length) bytes)"
  } else {
    $ctx.Response.StatusCode = 404
    Write-Host "Not found: $file"
  }
  $ctx.Response.OutputStream.Close()
  $listener.Stop()
} -ArgumentList $root, $prefix

Start-Sleep -Seconds 2

try {
  $r = Invoke-WebRequest -Uri $prefix -UseBasicParsing -TimeoutSec 5
  Write-Host "HTTP $($r.StatusCode)  Content-Length=$($r.Content.Length)"
} catch {
  Write-Host "Request failed: $($_.Exception.Message)"
}

Receive-Job -Job $job
Stop-Job  -Job $job -ErrorAction SilentlyContinue
Remove-Job -Job $job -ErrorAction SilentlyContinue
