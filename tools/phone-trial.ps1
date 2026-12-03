<#
.SYNOPSIS
Sets up and tears down a phone trial of Iris: the PC app on a scratch data
folder, the phone app's APK built and sent over Taildrop. How a trial goes is
in docs/agents/phone-trial.md.

.DESCRIPTION
  phone-trial.ps1 start -DataDir <new folder> -Projects <projects.json> [-Shortcuts <shortcuts.json>] [-Phone <name>] [-NoBuild] [-NoSend]
  phone-trial.ps1 status  [-DataDir <folder>]
  phone-trial.ps1 restart [-DataDir <same folder>] [-Shortcuts <shortcuts.json>]
  phone-trial.ps1 stop    [-DataDir <same folder>] [-EndProjects]

start and restart record the trial's <DataDir> in tools\phone-trial.current
(not in git), so a later session finds it: without -DataDir, status,
restart and stop use the one recorded; stop removes the record.

status: the trial's data folder, whether its PC app listens, its shortcuts,
and any Windows Firewall rule blocking the PC app's Electron (start and
restart say so too).

start: refuses while a recorded trial's PC app still listens (it may hold
the user's everyday shortcuts: restart a new build on its folder instead).
Then builds the APK (unless -NoBuild), looks up the phone's Tailscale id,
writes <DataDir>\settings.json (the projects from -Projects, a JSON array of
{id, name, folder, command, order}, the shortcuts from -Shortcuts if given, and
the phone as allowedPhone), starts the
PC app hidden with IRIS_DATA_DIR=<DataDir>, waits until it listens, checks
that this PC is refused (403), and sends the APK to the phone (unless
-NoSend). It takes a few minutes with the build: run it under the watchdog.

restart: ends the PC app's own processes (those running from pc\), leaving
the projects running, and starts it again on the same <DataDir>, keeping
what the user changed in it: for trying a change to the PC app mid-trial.
With -Shortcuts, the trial's shortcuts are replaced by that file's first
(e.g. tools\shortcuts\shortcuts.json after a change to it). No build,
nothing sent.

stop: closes the PC app through its window, ends whatever of it is left,
with -EndProjects also ends every process of the trial's projects (by their
folders: those it started with, even if removed from Iris meanwhile, and
any added), checks the port is free, and deletes <DataDir>.
#>
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [ValidateSet('start', 'status', 'restart', 'stop')]
  [string]$Action,
  [string]$DataDir,
  [string]$Projects,
  [string]$Shortcuts,
  [string]$Phone = 'stevens-s24',
  [switch]$NoBuild,
  [switch]$NoSend,
  [switch]$EndProjects
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$tailscale = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'

function Say([string]$text) { Write-Output "[phone-trial] $text" }

# The running trial's data folder, as start and restart record it.
$pointer = Join-Path $PSScriptRoot 'phone-trial.current'
if (-not $DataDir) {
  if ($Action -eq 'start') { throw '-DataDir <new folder> is needed to start.' }
  if (-not (Test-Path $pointer)) {
    if ($Action -eq 'status') { Say 'No trial recorded (tools\phone-trial.current is missing).'; return }
    throw 'No trial recorded (tools\phone-trial.current is missing): give -DataDir.'
  }
  $DataDir = (Get-Content $pointer -Raw).Trim()
}
$DataDir = [IO.Path]::GetFullPath($DataDir)
$trialFile = Join-Path $DataDir 'trial.json'
$logFile = Join-Path $DataDir 'trial-pc-app.log'

# Every process now, except this script's own (a search by command line
# would otherwise find itself).
function Get-OtherProcess {
  Get-CimInstance Win32_Process |
    Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -notlike '*phone-trial.ps1*' }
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

# Says so if Windows Firewall blocks the PC app's Electron. An "allow
# access?" prompt that closes unanswered leaves Block rules, and any
# Electron run from pc\ can raise one (a scratch script included); the phone
# then times out with no other sign (2026-12-03). Taking them away needs
# administrator rights, so it's the user's to approve.
function Show-FirewallBlock {
  $electron = Join-Path $repo 'pc\node_modules\electron\dist\electron.exe'
  $blocked = @(Get-NetFirewallApplicationFilter |
      Where-Object { $_.Program -ieq $electron } |
      Get-NetFirewallRule |
      Where-Object { $_.Action -eq 'Block' -and $_.Enabled -eq 'True' })
  if ($blocked.Count -gt 0) {
    Say "WARNING: $($blocked.Count) Windows Firewall rule(s) block $electron, so the phone can't reach the PC app."
    Say "  To take them away (as administrator, which the user approves): Get-NetFirewallApplicationFilter | Where-Object Program -eq '$electron' | Get-NetFirewallRule | Where-Object Action -eq Block | Remove-NetFirewallRule"
  }
}

# Starts the PC app hidden on $DataDir, records the trial in trial.json
# (the projects it started with, kept for stop -EndProjects), waits until it
# listens and checks this PC is refused (403). Hands back where it listens.
function Start-PcApp($projectList, [string]$apkPath) {
  Say 'Starting the PC app...'
  $env:IRIS_DATA_DIR = $DataDir
  $started = Get-Date
  $app = Start-Process -FilePath "$env:SystemRoot\System32\cmd.exe" `
    -ArgumentList '/d', '/c', 'node_modules\.bin\electron-forge.cmd start' `
    -WorkingDirectory (Join-Path $repo 'pc') -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $logFile -RedirectStandardError "$logFile.err"
  # The trial's projects are kept here too: the user may remove some from
  # Iris during the trial, and stop -EndProjects still ends them.
  @{ rootPid = $app.Id; started = $started.ToString('o'); apk = $apkPath; projects = [object[]]$projectList } |
    ConvertTo-Json -Depth 5 | ForEach-Object { [IO.File]::WriteAllText($trialFile, $_) }
  [IO.File]::WriteAllText($pointer, $DataDir)

  $deadline = (Get-Date).AddMinutes(3)
  while (-not (Select-String -Path $logFile -Pattern 'Iris is listening on' -Quiet -ErrorAction SilentlyContinue)) {
    if ($app.HasExited -or (Get-Date) -gt $deadline) {
      Get-Content $logFile, "$logFile.err" -Tail 20 -ErrorAction SilentlyContinue
      throw 'The PC app never started listening (its log is above).'
    }
    Start-Sleep -Seconds 1
  }
  $listening = (Select-String -Path $logFile -Pattern 'Iris is listening on (\S+)').Matches[0].Groups[1].Value
  Say "The PC app is listening on $listening."

  # This PC isn't the phone, so it must be refused.
  try {
    Invoke-WebRequest -UseBasicParsing -Uri "http://$listening/state" | Out-Null
    throw 'This PC was let in: the phone check is broken.'
  } catch [System.Net.WebException] {
    $code = [int]$_.Exception.Response.StatusCode
    if ($code -ne 403) { throw "Expected 403 from this PC, got $code." }
    Say 'This PC is refused (403), as it should be.'
  }
  Show-FirewallBlock
}

if ($Action -eq 'start') {
  # Never the user's real data.
  $real = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Apps\Iris'
  if ($DataDir -ieq $real) { throw "That's the user's real data folder: give a scratch folder." }
  # A trial still running may be what the user uses every day (their
  # shortcut grid, projects and thread watch); a new empty folder would wipe
  # those from the phone's screens (2026-12-03). A new build of the PC app
  # goes on that trial's own folder instead.
  if ((Test-Path $pointer) -and (netstat -ano | Select-String ':4870 .*LISTENING')) {
    $running = (Get-Content $pointer -Raw).Trim()
    throw "A trial is running on $running, perhaps with the user's shortcuts. To try another build of the PC app, use: phone-trial.ps1 restart -DataDir `"$running`". To start afresh anyway, ask the user, then stop that trial first."
  }
  if ((Test-Path $DataDir) -and (Get-ChildItem $DataDir -Force | Select-Object -First 1)) {
    throw "$DataDir isn't empty: give a new folder."
  }
  if (-not $Projects) { throw '-Projects <projects.json> is needed to start.' }
  # PowerShell 5.1's ConvertFrom-Json hands back an array as one object;
  # `ForEach-Object` unrolls it.
  $projectList = @((Get-Content $Projects -Raw | ConvertFrom-Json) | ForEach-Object { $_ })
  foreach ($p in $projectList) {
    if (-not (Test-Path $p.folder -PathType Container)) { throw "Project $($p.name): its folder $($p.folder) isn't there." }
  }
  # The running rules go by folder: two projects in one folder can't be
  # told apart (ticket 06's trial).
  $shared = $projectList | Group-Object { $_.folder.TrimEnd('\').ToLower() } | Where-Object Count -gt 1
  if ($shared) { throw "These trial projects share a folder, so they'd show the same state: $($shared.Name -join ', ')" }

  if (-not $NoBuild) {
    Say 'Building the phone app...'
    & (Join-Path $repo 'phone\gradlew.bat') -p (Join-Path $repo 'phone') assembleDebug --console=plain
    if ($LASTEXITCODE -ne 0) { throw "The build failed (exit code $LASTEXITCODE)." }
  }
  $apk = Get-ChildItem (Join-Path $repo 'phone\app\build\outputs\apk\debug') -Filter 'iris-*-debug.apk' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $apk) { throw 'No APK: build it first (drop -NoBuild).' }

  Say "Looking up $Phone on the tailnet..."
  $status = & $tailscale status --json | ConvertFrom-Json
  $peer = $status.Peer.PSObject.Properties.Value | Where-Object { $_.DNSName -like "$Phone.*" } | Select-Object -First 1
  if (-not $peer) { throw "No device named $Phone on the tailnet." }
  $whois = & $tailscale whois --json $peer.TailscaleIPs[0] | ConvertFrom-Json
  $pcName = $status.Self.DNSName.TrimEnd('.')

  New-Item -ItemType Directory -Force $DataDir | Out-Null
  # `-InputObject` and a typed array keep a one-project list an array.
  $settings = @{
    allowedPhone = @{ id = $whois.Node.StableID; name = $whois.Node.ComputedName }
    projects     = [object[]]$projectList
  }
  # The shortcuts as given (tools\shortcuts\shortcuts.json: the user's real
  # ones, which act on this PC when tapped).
  if ($Shortcuts) {
    $settings.shortcuts = [object[]]@((Get-Content $Shortcuts -Raw | ConvertFrom-Json) | ForEach-Object { $_ })
  }
  # Without a byte-order mark, which PowerShell 5.1's own UTF-8 writers add.
  [IO.File]::WriteAllText((Join-Path $DataDir 'settings.json'), (ConvertTo-Json -InputObject $settings -Depth 5))

  Start-PcApp $projectList $apk.FullName

  if (-not $NoSend) {
    & $tailscale file cp $apk.FullName "${Phone}:"
    if ($LASTEXITCODE -ne 0) { throw 'Taildrop failed.' }
    Say "Sent $($apk.Name) to $Phone (My Files > Internal storage > Iris)."
  }
  Say "The PC's name for the phone's Settings: $pcName"
  Say "PC app log: $logFile"
  Say "To end the trial: phone-trial.ps1 stop -DataDir `"$DataDir`" [-EndProjects]"
}

if ($Action -eq 'status') {
  if (-not (Test-Path $trialFile)) { Say "No trial in $DataDir (no trial.json)."; return }
  Say "Trial data folder: $DataDir"
  $listening = netstat -ano | Select-String ':4870 .*LISTENING'
  Say $(if ($listening) { 'The PC app is listening on port 4870.' } else { 'The PC app is not running (nothing listens on port 4870).' })
  $settings = Get-Content (Join-Path $DataDir 'settings.json') -Raw | ConvertFrom-Json
  Say "Shortcuts: $(@($settings.shortcuts | ForEach-Object { $_.id }) -join ', ')"
  Say "PC app log: $logFile"
  Show-FirewallBlock
}

if ($Action -eq 'restart') {
  if (-not (Test-Path $trialFile)) { throw "No trial in $DataDir (no trial.json)." }
  $trial = Get-Content $trialFile -Raw | ConvertFrom-Json
  if ($Shortcuts) {
    # The rest of the settings (what the user changed in the trial) stay.
    $settingsFile = Join-Path $DataDir 'settings.json'
    $settings = Get-Content $settingsFile -Raw | ConvertFrom-Json
    $list = [object[]]@((Get-Content $Shortcuts -Raw | ConvertFrom-Json) | ForEach-Object { $_ })
    $settings | Add-Member -NotePropertyName shortcuts -NotePropertyValue $list -Force
    [IO.File]::WriteAllText($settingsFile, (ConvertTo-Json -InputObject $settings -Depth 10))
    Say "The trial's shortcuts are now the $($list.Count) in $Shortcuts."
  }
  # Only the PC app's own processes: the root cmd.exe and those running from
  # pc\ (Electron, its Vite servers). The projects it started keep running,
  # as when the user quits it.
  $pcFolder = (Join-Path $repo 'pc') + '\'
  $own = @(Get-Tree $trial.rootPid ([datetime]::Parse($trial.started)) | Where-Object {
      $_.ProcessId -eq $trial.rootPid -or $_.ExecutablePath -like "$pcFolder*" -or $_.CommandLine -like "*$pcFolder*"
    })
  $own | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Say "Ended the PC app ($($own.Count) process(es))."
  $deadline = (Get-Date).AddSeconds(10)
  while ((netstat -ano | Select-String ':4870 .*LISTENING') -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
  if (netstat -ano | Select-String ':4870 .*LISTENING') { throw 'Something still listens on port 4870: look before starting it again.' }
  Start-PcApp @($trial.projects | ForEach-Object { $_ }) $trial.apk
}

if ($Action -eq 'stop') {
  if (-not (Test-Path $trialFile)) { throw "No trial in $DataDir (no trial.json)." }
  $trial = Get-Content $trialFile -Raw | ConvertFrom-Json
  $since = [datetime]::Parse($trial.started)

  if ($EndProjects) {
    # The projects the trial started with (removed ones included) and any
    # added during it, each folder once.
    $settings = Get-Content (Join-Path $DataDir 'settings.json') -Raw | ConvertFrom-Json
    $all = @($trial.projects) + @($settings.projects) | Where-Object { $_.folder }
    foreach ($project in ($all | Sort-Object -Property folder -Unique)) {
      $under = $project.folder.TrimEnd('\') + '\'
      $found = @(Get-OtherProcess | Where-Object {
          $_.ExecutablePath -like "$under*" -or $_.CommandLine -like "*$under*"
        })
      $found | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
      Say "Ended $($found.Count) process(es) of $($project.name)."
    }
  }

  # The PC app quits when its window closes, as when the user closes it.
  $tree = Get-Tree $trial.rootPid $since
  foreach ($p in $tree) {
    $window = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
    if ($window -and $window.MainWindowTitle -eq 'Iris') { taskkill /PID $p.ProcessId | Out-Null }
  }
  $deadline = (Get-Date).AddSeconds(10)
  while ((Get-Tree $trial.rootPid $since).Count -gt 0 -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
  $left = Get-Tree $trial.rootPid $since
  $left | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Say "The PC app is closed ($($left.Count) process(es) had to be ended by force)."

  if (netstat -ano | Select-String ':4870 .*LISTENING') {
    Say 'Something still listens on port 4870: look before starting another trial.'
  }
  Start-Sleep -Seconds 1
  Remove-Item $DataDir -Recurse -Force
  Say "Deleted $DataDir."
  if ((Test-Path $pointer) -and (Get-Content $pointer -Raw).Trim() -ieq $DataDir) { Remove-Item $pointer }
}
