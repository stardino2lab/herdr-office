$ErrorActionPreference = 'SilentlyContinue'

$os = Get-CimInstance Win32_OperatingSystem
$cpu = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
$ramPct = if ($os.TotalVisibleMemorySize -gt 0) {
  [math]::Round((($os.TotalVisibleMemorySize - $os.FreePhysicalMemory) / $os.TotalVisibleMemorySize) * 100)
} else { 0 }

$localAddrs = @('127.0.0.1', '0.0.0.0', '::', '::1')
$conns = Get-NetTCPConnection -State Listen |
  Where-Object { $_.LocalPort -ge 1024 -and $_.LocalPort -le 49151 -and ($localAddrs -contains $_.LocalAddress) } |
  Sort-Object LocalPort -Unique

$pidList = @($conns | Select-Object -ExpandProperty OwningProcess -Unique)
$procs = @{}
if ($pidList.Count -gt 0) {
  $filter = ($pidList | ForEach-Object { "ProcessId=$_" }) -join ' OR '
  Get-CimInstance Win32_Process -Filter $filter | ForEach-Object {
    $procs[$_.ProcessId] = @{ name = $_.Name; cmd = $_.CommandLine }
  }
}

$ports = @()
foreach ($c in $conns) {
  $pr = $procs[$c.OwningProcess]
  $ports += @{
    port = [int]$c.LocalPort
    pid  = [int]$c.OwningProcess
    name = if ($pr) { [string]$pr.name } else { '' }
    cmd  = if ($pr) { [string]$pr.cmd } else { '' }
  }
}

@{
  cpu   = if ($null -ne $cpu) { [int][math]::Round($cpu) } else { 0 }
  ram   = [int]$ramPct
  ports = $ports
} | ConvertTo-Json -Depth 4 -Compress
