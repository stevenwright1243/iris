# What phone-trial.ps1 and iris-app.ps1 share: finding the PC app's processes,
# telling whether it listens, and spotting a Windows Firewall block. Each
# script loads this file by dot-sourcing it (`. file.ps1`: its functions
# become the script's own).

# The port the PC app listens on (its `port` setting's default).
$script:PcAppPort = 4870

# Every process now, except the calling script's own (a search by command
# line would otherwise find itself).
function Get-OtherProcess {
  Get-CimInstance Win32_Process |
    Where-Object {
      $_.ProcessId -ne $PID -and
      $_.CommandLine -notlike '*phone-trial.ps1*' -and
      $_.CommandLine -notlike '*iris-app.ps1*'
    }
}

# The processes started from $rootPid at or after $since, by parent links.
function Get-Tree([int]$rootPid, [datetime]$since) {
  $all = @(Get-OtherProcess | Where-Object { $_.CreationDate -ge $since.AddSeconds(-2) })
  $tree = @{}
  $all | Where-Object { $_.ProcessId -eq $rootPid } | ForEach-Object { $tree[$_.ProcessId] = $_ }
  do {
    $grown = $false
    foreach ($p in $all) {
      if (-not $tree.ContainsKey($p.ProcessId) -and $tree.ContainsKey($p.ParentProcessId)) {
        $tree[$p.ProcessId] = $p
        $grown = $true
      }
    }
  } while ($grown)
  return @($tree.Values)
}

# Only the PC app's own processes in that tree: the root cmd.exe and those
# running from the repo's pc\ (Electron, its Vite servers). The projects it
# started are left out, so ending these leaves them running, as when the
# user quits the app.
function Get-PcAppProcess([int]$rootPid, [datetime]$since, [string]$repo) {
  $pcFolder = (Join-Path $repo 'pc') + '\'
  @(Get-Tree $rootPid $since | Where-Object {
      $_.ProcessId -eq $rootPid -or $_.ExecutablePath -like "$pcFolder*" -or $_.CommandLine -like "*$pcFolder*"
    })
}

# Whether something listens on the PC app's port.
function Test-PcAppListening {
  [bool](netstat -ano | Select-String ":$script:PcAppPort .*LISTENING")
}

# Waits up to 10 seconds for the port to be free; says whether it is.
function Wait-PcAppPortFree {
  $deadline = (Get-Date).AddSeconds(10)
  while ((Test-PcAppListening) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
  -not (Test-PcAppListening)
}

# Lines to say if Windows Firewall blocks the PC app's Electron (none if it
# doesn't). An "allow access?" prompt that closes unanswered leaves Block
# rules, and any Electron run from pc\ can raise one (a scratch script
# included); the phone then times out with no other sign (2026-12-03).
# Taking them away needs administrator rights, so it's the user's to approve.
function Get-FirewallBlockWarning([string]$repo) {
  $electron = Join-Path $repo 'pc\node_modules\electron\dist\electron.exe'
  $blocked = @(Get-NetFirewallApplicationFilter |
      Where-Object { $_.Program -ieq $electron } |
      Get-NetFirewallRule |
      Where-Object { $_.Action -eq 'Block' -and $_.Enabled -eq 'True' })
  if ($blocked.Count -gt 0) {
    "WARNING: $($blocked.Count) Windows Firewall rule(s) block $electron, so the phone can't reach the PC app."
    "  To take them away (as administrator, which the user approves): Get-NetFirewallApplicationFilter | Where-Object Program -eq '$electron' | Get-NetFirewallRule | Where-Object Action -eq Block | Remove-NetFirewallRule"
  }
}
