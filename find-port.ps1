$candidates = @(4000, 4500, 5500, 6000, 7000, 9000, 9999, 12000)
foreach ($port in $candidates) {
    $used = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue
    if ($used) {
        Write-Host ($port.ToString() + ' IN USE')
        continue
    }
    # Actually try to bind
    $listener = [System.Net.HttpListener]::new()
    $listener.Prefixes.Add('http://localhost:' + $port + '/')
    try {
        $listener.Start()
        $listener.Stop()
        Write-Host ($port.ToString() + ' AVAILABLE')
        break
    } catch {
        Write-Host ($port.ToString() + ' BIND FAILED: ' + $_.Exception.Message)
    }
}
