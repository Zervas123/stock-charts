$port = 5050
$prefix = 'http://localhost:' + $port + '/'
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)
try {
    $listener.Start()
    Write-Host ('Port ' + $port + ' OK - HttpListener can bind')
    $listener.Stop()
} catch {
    Write-Host ('Port ' + $port + ' FAILED: ' + $_.Exception.Message)
}
