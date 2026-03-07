param([int]$Port = 3000)
$conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($conn) {
    $ownerPid = ($conn | Select-Object -First 1).OwningProcess
    $proc = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
    Write-Host "Port $Port used by PID $ownerPid ($($proc.ProcessName))"
    if ($ownerPid -gt 4) {
        Stop-Process -Id $ownerPid -Force -ErrorAction SilentlyContinue
        Write-Host "Killed"
    } else {
        Write-Host "System process — cannot kill. Try a different port."
    }
} else {
    Write-Host "Port $Port is free"
}
