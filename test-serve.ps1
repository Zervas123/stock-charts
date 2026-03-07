# Quick test: run serve.ps1 as background job for 5 seconds and check port 3000
$scriptPath = '\\BDAWG\Cloud\Home_network\CODING_PROJECTS\stock-charts\serve.ps1'

$job = Start-Job -ScriptBlock {
    param($s)
    & powershell -ExecutionPolicy Bypass -File $s 2>&1
} -ArgumentList $scriptPath

Start-Sleep -Seconds 3

# Test HTTP
try {
    $r = Invoke-WebRequest -Uri 'http://localhost:3000/' -UseBasicParsing -TimeoutSec 3
    Write-Host "SUCCESS: HTTP $($r.StatusCode) size=$($r.Content.Length)"
} catch {
    Write-Host "FAIL: $($_.Exception.Message)"
}

# Show any server output
$out = Receive-Job -Job $job 2>&1
Write-Host "Server output: $out"

Stop-Job -Job $job -ErrorAction SilentlyContinue
Remove-Job -Job $job -ErrorAction SilentlyContinue
