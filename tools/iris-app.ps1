<#
.SYNOPSIS
Runs the user's everyday Iris PC app: from this repo's pc\ folder (`npm
start`'s Electron), on the real data folder, Documents\Apps\Iris.

.DESCRIPTION
  iris-app.ps1 start   [-NoWait]
  iris-app.ps1 restart
  iris-app.ps1 stop
  iris-app.ps1 status
  iris-app.ps1 startup-on | startup-off

Until Iris has an installed build (Milestone 1's ticket 13), this is how the
user's own copy runs (the user's choice, 2026-12-05). It never deletes or
writes anything in the data folder itself; the PC app does that.

start: starts the PC app hidden (it shows in the tray), unless it's
running already. Its output goes to %LOCALAPPDATA%\Iris\pc-app.log (and
.err), outside the data folder; the run before's is kept as
pc-app.previous.log. It's started through WMI, outside the starter's
Windows job, so it outlives an agent session that restarted it. Waits until it listens and checks this PC
is refused (403); with -NoWait it doesn't wait (at sign-in, Tailscale may
not be up yet, and the PC app waits for it by itself).

restart: ends the PC app's own processes (those running from pc\), leaving
the projects it started running, and starts it again: how a change to the
PC app's code reaches the user's copy. Run it under the watchdog.

stop: ends the PC app's own processes, leaving the projects running.

status: whether it listens, where its data and log are, whether it starts
at sign-in, and any Windows Firewall rule blocking it.

startup-on / startup-off: puts a shortcut in the user's Startup folder (or
takes it away), so Windows starts the PC app at sign-in.
#>
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [ValidateSet('start', 'restart', 'stop', 'status', 'startup-on', 'startup-off', 'launch')]
  [string]$Action,
  [switch]$NoWait
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'pc-app-common.ps1')

function Say([string]$text) { Write-Output "[iris-app] $text" }

# The real data folder (pc/src/app-data.ts works out the same one).
$dataFolder = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Apps\Iris'
# This script's own files, outside the data folder: the PC app's output, and
# which process it started (to find it again for restart and stop).
$ownFolder = Join-Path $env:LOCALAPPDATA 'Iris'
$logFile = Join-Path $ownFolder 'pc-app.log'
$recordFile = Join-Path $ownFolder 'everyday.json'
$startupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Iris.lnk'

# The PC app's own processes, from the record `start` left; none if it left
# none, or they're gone.
function Get-Own {
  if (-not (Test-Path $recordFile)) { return @() }
  $record = Get-Content $recordFile -Raw | ConvertFrom-Json
  Get-PcAppProcess $record.rootPid ([datetime]::Parse($record.started)) $repo
}

# Starts the PC app; `$wait`: until it listens.
function Start-Everyday([bool]$wait) {
  if (Test-PcAppListening) {
    Say "Something already listens on port $PcAppPort (the PC app, or a phone trial): not started."
    return
  }
  New-Item -ItemType Directory -Force $ownFolder | Out-Null
  # The real data folder: a leftover IRIS_DATA_DIR (a trial's) would point
  # the app elsewhere.
  Remove-Item Env:IRIS_DATA_DIR -ErrorAction SilentlyContinue
  Say "Starting the PC app on $dataFolder..."
  # The last run's log is kept, so a run that stopped can still be looked
  # into after this start (on 2026-12-15 one ended silently, and a restart
  # wrote over its log). Copied, not moved: programs the PC app started
  # (VLC, qBittorrent) inherit its log files and hold them open, which
  # stops a move.
  foreach ($log in $logFile, "$logFile.err") {
    if (Test-Path $log) {
      try {
        Copy-Item $log ($log -replace '\.log', '.previous.log') -Force
      } catch {
        Say "The last run's log couldn't be kept: $($_.Exception.Message)"
      }
    }
  }
  $started = Get-Date
  # Started through Windows' own process service (WMI), which runs this
  # script's `launch`: so the PC app isn't this script's descendant. A
  # descendant stays in its starter's Windows job, and Windows ends the
  # whole job when the starter's session ends: on 2026-12-15 an agent's
  # Claude Code session restarted, and the PC app it had restarted went
  # with it.
  $command = "`"$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe`" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" launch"
  $hidden = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
  $created = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
    CommandLine = $command
    CurrentDirectory = $repo
    ProcessStartupInformation = $hidden
  }
  if ($created.ReturnValue -ne 0) { throw "Windows didn't start the PC app (Win32_Process.Create: $($created.ReturnValue))." }
  # `launch` writes the record once it has started the PC app (its log
  # emptied by then).
  $rootPid = $null
  for ($waited = 0; $waited -lt 30 -and -not $rootPid; $waited++) {
    Start-Sleep -Seconds 1
    if (Test-Path $recordFile) {
      $record = Get-Content $recordFile -Raw | ConvertFrom-Json
      if ([datetime]::Parse($record.started) -ge $started.AddSeconds(-1)) { $rootPid = [int]$record.rootPid }
    }
  }
  if (-not $rootPid) { throw 'The PC app was not started within 30 seconds.' }
  if (-not $wait) { Say 'Started (not waiting for it to listen).'; return }

  $deadline = (Get-Date).AddMinutes(3)
  while (-not (Select-String -Path $logFile -Pattern 'Iris is listening on' -Quiet -ErrorAction SilentlyContinue)) {
    if (-not (Get-Process -Id $rootPid -ErrorAction SilentlyContinue) -or (Get-Date) -gt $deadline) {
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
  Get-FirewallBlockWarning $repo | ForEach-Object { Say $_ }
}

# `launch` (run through WMI by Start-Everyday): starts the PC app hidden,
# its output in the log, and records which process it started.
function Start-Launch {
  # The real data folder: a leftover IRIS_DATA_DIR (a trial's) would point
  # the app elsewhere.
  Remove-Item Env:IRIS_DATA_DIR -ErrorAction SilentlyContinue
  $started = Get-Date
  $app = Start-Process -FilePath "$env:SystemRoot\System32\cmd.exe" `
    -ArgumentList '/d', '/c', 'node_modules\.bin\electron-forge.cmd start' `
    -WorkingDirectory (Join-Path $repo 'pc') -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $logFile -RedirectStandardError "$logFile.err"
  @{ rootPid = $app.Id; started = $started.ToString('o') } |
    ConvertTo-Json | ForEach-Object { [IO.File]::WriteAllText($recordFile, $_) }
}

function Stop-Everyday {
  $own = @(Get-Own)
  $own | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Say "Ended the PC app ($($own.Count) process(es)); the projects it started are left running."
  if (-not (Wait-PcAppPortFree)) {
    throw "Something still listens on port ${PcAppPort}: it isn't the copy this script started. Look before starting it again."
  }
}

switch ($Action) {
  'start' { Start-Everyday (-not $NoWait) }
  'restart' {
    Stop-Everyday
    Start-Everyday $true
  }
  'stop' { Stop-Everyday }
  'launch' { Start-Launch }
  'status' {
    Say $(if (Test-PcAppListening) { "The PC app is listening on port $PcAppPort." } else { "The PC app is not running (nothing listens on port $PcAppPort)." })
    Say "Its own processes, as this script started them: $(@(Get-Own).Count)"
    Say "Data folder: $dataFolder $(if (Test-Path (Join-Path $dataFolder 'settings.json')) { '(has settings.json)' } else { '(no settings.json yet)' })"
    Say "PC app log: $logFile"
    Say $(if (Test-Path $startupLink) { "Starts at sign-in: yes ($startupLink)" } else { 'Starts at sign-in: no (startup-on turns it on)' })
    Get-FirewallBlockWarning $repo | ForEach-Object { Say $_ }
  }
  'startup-on' {
    # A shortcut to this script's `start -NoWait`, run hidden. (`WScript.Shell`
    # is Windows' own way to write a .lnk file.)
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($startupLink)
    $link.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
    $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" start -NoWait"
    $link.WorkingDirectory = $repo
    $link.WindowStyle = 7
    $link.Description = 'Starts the Iris PC app at sign-in'
    $link.Save()
    Say "Iris starts at sign-in now: $startupLink"
  }
  'startup-off' {
    if (Test-Path $startupLink) { Remove-Item $startupLink }
    Say 'Iris no longer starts at sign-in.'
  }
}
