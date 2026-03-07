# Run serve.ps1 from the parent directory (simulating preview_start CWD)
Set-Location -Path (Split-Path -Parent $PSScriptRoot)
Write-Host ('Working dir: ' + (Get-Location).Path)

$job = Start-Job -ScriptBlock {
    Set-Location -LiteralPath $args[0]
    & powershell -ExecutionPolicy Bypass -File 'stock-charts/serve.ps1' 2>&1
} -ArgumentList (Split-Path -Parent $PSScriptRoot)

Start-Sleep -Seconds 3

# Check if process is still alive
$jobState = (Get-Job -Id $job.Id).State
Write-Host ('Job state: ' + $jobState)

# Test HTTP
try {
    $r = Invoke-WebRequest -Uri 'http://localhost:5050/' -UseBasicParsing -TimeoutSec 3
    Write-Host ('HTTP OK: ' + $r.StatusCode + '  size=' + $r.Content.Length)
} catch {
    Write-Host ('HTTP FAIL: ' + $_.Exception.Message)
}

$out = Receive-Job -Job $job 2>&1
Write-Host ('--- Server output ---')
Write-Host $out

Stop-Job  -Job $job -ErrorAction SilentlyContinue
Remove-Job -Job $job -ErrorAction SilentlyContinue
