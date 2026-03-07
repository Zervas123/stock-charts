# Kill all powershell processes that are holding test ports
foreach ($port in @(5050, 3000, 8080)) {
    $conn = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue
    if ($conn) {
        foreach ($c in $conn) {
            $ownerPid = $c.OwningProcess
            if ($ownerPid -gt 10) {
                $proc = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
                Write-Host ('Killing PID ' + $ownerPid + ' (' + $proc.ProcessName + ') on port ' + $port)
                Stop-Process -Id $ownerPid -Force -ErrorAction SilentlyContinue
            }
        }
    } else {
        Write-Host ('Port ' + $port + ' is free')
    }
}
Start-Sleep -Seconds 1
Write-Host 'Done'
