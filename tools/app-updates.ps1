<#
.SYNOPSIS
Keeps VLC and qBittorrent up to date with winget, with their own "a new
version is out" prompts turned off.

.DESCRIPTION
  app-updates.ps1 install     (asks for administrator approval once)
  app-updates.ps1 uninstall   (the same)
  app-updates.ps1 status
  app-updates.ps1 run         (what the scheduled task runs)

Both apps ask about updates in a window on the PC, and their installers then
need administrator approval: neither can be answered from the phone (the
user's ask, 2026-12-05). So their own update checks go off, and a Windows
scheduled task, "Iris app updates", updates them instead: daily at 05:00
(or as soon as the PC is on, if it was off), with administrator rights given
once at `install`, so it needs no approval when it runs.

run: for each app, turns its own update check off (only while it's closed:
each app writes its settings file back from memory) and, if winget has a
newer version, installs it:
- VLC only while it's closed (it may be playing); otherwise next time.
- qBittorrent, if open, is quit through its Web UI (as Iris's menu does:
  it saves its torrents' state) unless something is downloading, updated,
  and started again as the user (not as administrator).
Its log: %LOCALAPPDATA%\Iris\app-updates.log.

The settings it changes, one line each, a .bak copy kept beside each file
the first time:
- VLC: `qt-updates-notif=0` in %APPDATA%\vlc\vlcrc (Tools > Preferences >
  Interface > "Activate updates notifier").
- qBittorrent: `Advanced\updateCheck=false` under [Preferences] in
  %APPDATA%\qBittorrent\qBittorrent.ini (Options > Behavior > "Check for
  program updates"; the key checked in qBittorrent's preferences.cpp).

status: whether the task is set up and when it last ran, both settings, and
which updates winget has. Changes nothing.
#>
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [ValidateSet('install', 'uninstall', 'status', 'run')]
  [string]$Action
)

$ErrorActionPreference = 'Stop'
$taskName = 'Iris app updates'
$logFile = Join-Path $env:LOCALAPPDATA 'Iris\app-updates.log'
$vlcrc = Join-Path $env:APPDATA 'vlc\vlcrc'
$qbIni = Join-Path $env:APPDATA 'qBittorrent\qBittorrent.ini'
$qbProgram = 'C:\Program Files\qBittorrent\qbittorrent.exe'

function Say([string]$text) { Write-Output "[app-updates] $text" }

# A line in the log (run's output goes nowhere when the task runs it).
function Write-Log([string]$text) {
  $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text"
  Say $text
  New-Item -ItemType Directory -Force (Split-Path $logFile) | Out-Null
  Add-Content -Path $logFile -Value $line -Encoding UTF8
}

# --- Another program's settings file, changed one line at a time ---------

# Its text, and whether it starts with a UTF-8 byte order mark (vlcrc does,
# qBittorrent.ini doesn't), so it's written back the way it was.
function Read-Setting([string]$path) {
  $bytes = [IO.File]::ReadAllBytes($path)
  $bom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
  @{ Text = [Text.UTF8Encoding]::new($false).GetString($bytes).TrimStart([char]0xFEFF); Bom = $bom }
}

function Write-Setting([string]$path, [string]$text, [bool]$bom) {
  if (-not (Test-Path "$path.bak")) { Copy-Item $path "$path.bak" }
  $temporary = "$path.iris-new"
  [IO.File]::WriteAllText($temporary, $text, [Text.UTF8Encoding]::new($bom))
  Move-Item -Force $temporary $path
}

# vlcrc's text with the update notifier off (`#qt-updates-notif=1` is the
# default, commented out); $null if there's no such line to change.
function Get-VlcrcNotifierOff([string]$text) {
  $pattern = '(?m)^#?qt-updates-notif=.*$'
  if ($text -notmatch $pattern) { return $null }
  [regex]::Replace($text, $pattern, 'qt-updates-notif=0')
}

# qBittorrent.ini's text with `Advanced\updateCheck=false` under
# [Preferences]: the line changed if it's there, else added under the
# heading, else a [Preferences] section added.
function Get-QbIniUpdateCheckOff([string]$text) {
  $newline = if ($text -match "`r`n") { "`r`n" } else { "`n" }
  $lines = [Collections.Generic.List[string]]($text -split '\r?\n')
  $section = ''
  $heading = -1
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match '^\s*\[(.*)\]\s*$') { $section = $Matches[1]; if ($section -eq 'Preferences') { $heading = $i }; continue }
    if ($section -eq 'Preferences' -and $lines[$i] -match '^Advanced\\updateCheck=') {
      $lines[$i] = 'Advanced\updateCheck=false'
      return $lines -join $newline
    }
  }
  if ($heading -ge 0) {
    $lines.Insert($heading + 1, 'Advanced\updateCheck=false')
    return $lines -join $newline
  }
  $text.TrimEnd() + "$newline$newline[Preferences]${newline}Advanced\updateCheck=false$newline"
}

function Test-VlcNotifierOff {
  (Test-Path $vlcrc) -and ((Read-Setting $vlcrc).Text -match '(?m)^qt-updates-notif=0\s*$')
}

function Test-QbUpdateCheckOff {
  (Test-Path $qbIni) -and ((Read-Setting $qbIni).Text -match '(?m)^Advanced\\updateCheck=false\s*$')
}

# Turns an app's own update check off, if it's closed and it isn't off yet.
function Set-NotifierOff([string]$app) {
  if ($app -eq 'VLC') {
    if (-not (Test-Path $vlcrc) -or (Test-VlcNotifierOff)) { return }
    if (Get-Process vlc -ErrorAction SilentlyContinue) { Write-Log 'VLC is open: its update notifier goes off next time.'; return }
    $setting = Read-Setting $vlcrc
    $changed = Get-VlcrcNotifierOff $setting.Text
    if ($null -eq $changed) { Write-Log "No qt-updates-notif line in $vlcrc to change."; return }
    Write-Setting $vlcrc $changed $setting.Bom
    Write-Log 'Turned VLC''s update notifier off.'
  } else {
    if (-not (Test-Path $qbIni) -or (Test-QbUpdateCheckOff)) { return }
    if (Get-Process qbittorrent -ErrorAction SilentlyContinue) { Write-Log 'qBittorrent is open: its update check goes off next time.'; return }
    $setting = Read-Setting $qbIni
    Write-Setting $qbIni (Get-QbIniUpdateCheckOff $setting.Text) $setting.Bom
    Write-Log 'Turned qBittorrent''s update check off.'
  }
}

# --- winget ----------------------------------------------------------------

function Get-Winget {
  $command = Get-Command winget -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\winget.exe'
}

# The newer version winget has for a package, or $null.
function Get-AvailableUpdate([string]$id) {
  $winget = Get-Winget
  $lines = & $winget list --id $id --exact --upgrade-available --accept-source-agreements --disable-interactivity 2>$null
  foreach ($line in $lines) {
    if ($line -match "\s$([regex]::Escape($id))\s+(\S+)\s+(\S+)\s+winget") { return $Matches[2] }
  }
  $null
}

function Install-Update([string]$id) {
  $winget = Get-Winget
  $output = & $winget upgrade --id $id --exact --silent --accept-package-agreements --accept-source-agreements --disable-interactivity 2>&1
  $code = $LASTEXITCODE
  # Leaves out winget's spinner and progress bars (block characters).
  $bars = '[' + [char]0x2580 + '-' + [char]0x259F + ']'
  $output | Where-Object { "$_".Trim() -and "$_" -notmatch '^[\s\-\\|/]+$' -and "$_" -notmatch $bars } |
    Select-Object -Last 5 | ForEach-Object { Write-Log "  winget: $("$_".Trim())" }
  $code -eq 0
}

# --- qBittorrent's Web UI (as pc/src/qbittorrent.ts uses it) ---------------

function Get-QbApi([string]$call) {
  $port = 8080
  if (Test-Path $qbIni) {
    $section = ''
    foreach ($line in (Read-Setting $qbIni).Text -split '\r?\n') {
      if ($line -match '^\s*\[(.*)\]\s*$') { $section = $Matches[1]; continue }
      if (($section -eq 'WebUI' -and $line -match '^Port=(\d+)\s*$') -or
        ($section -eq 'Preferences' -and $line -match '^WebUI\\Port=(\d+)\s*$')) { $port = [int]$Matches[1]; break }
    }
  }
  "http://127.0.0.1:$port/api/v2/$call"
}

# Whether qBittorrent is downloading anything right now; $null if its Web UI
# doesn't answer.
function Test-QbDownloading {
  try {
    $torrents = Invoke-RestMethod -UseBasicParsing -TimeoutSec 5 -Uri (Get-QbApi 'torrents/info')
    [bool]($torrents | Where-Object { $_.dlspeed -gt 0 })
  } catch { $null }
}

# Quits qBittorrent through its Web UI; whether it was gone within 60 s.
function Stop-Qbittorrent {
  try { Invoke-RestMethod -UseBasicParsing -TimeoutSec 5 -Method Post -Uri (Get-QbApi 'app/shutdown') | Out-Null } catch { return $false }
  $deadline = (Get-Date).AddSeconds(60)
  while (Get-Process qbittorrent -ErrorAction SilentlyContinue) {
    if ((Get-Date) -gt $deadline) { return $false }
    Start-Sleep -Seconds 1
  }
  $true
}

# --- The run ---------------------------------------------------------------

function Update-Vlc {
  Set-NotifierOff 'VLC'
  $version = Get-AvailableUpdate 'VideoLAN.VLC'
  if (-not $version) { return }
  if (Get-Process vlc -ErrorAction SilentlyContinue) { Write-Log "VLC $version is out, but VLC is open: next time."; return }
  Write-Log "Updating VLC to $version..."
  if (Install-Update 'VideoLAN.VLC') { Write-Log "VLC is now $version." } else { Write-Log 'VLC''s update failed (winget''s last lines are above).' }
}

function Update-Qbittorrent {
  $version = Get-AvailableUpdate 'qBittorrent.qBittorrent'
  $wasOpen = [bool](Get-Process qbittorrent -ErrorAction SilentlyContinue)
  if ($version -and $wasOpen) {
    $downloading = Test-QbDownloading
    if ($null -eq $downloading) { Write-Log "qBittorrent $version is out, but its Web UI didn't answer: next time."; $version = $null }
    elseif ($downloading) { Write-Log "qBittorrent $version is out, but it's downloading: next time."; $version = $null }
    elseif (-not (Stop-Qbittorrent)) { Write-Log "qBittorrent $version is out, but it didn't quit: next time."; $version = $null }
    else { Write-Log 'Quit qBittorrent to update it.' }
  }
  # Closed now (or it was all along): its update check can go off.
  Set-NotifierOff 'qBittorrent'
  if ($version) {
    Write-Log "Updating qBittorrent to $version..."
    if (Install-Update 'qBittorrent.qBittorrent') { Write-Log "qBittorrent is now $version." } else { Write-Log 'qBittorrent''s update failed (winget''s last lines are above).' }
  }
  if ($version -and $wasOpen -and -not (Get-Process qbittorrent -ErrorAction SilentlyContinue)) {
    # Started through Explorer, so it runs as the user, not as administrator
    # like this task (an administrator qBittorrent couldn't be worked from
    # Iris).
    Start-Process explorer.exe -ArgumentList "`"$qbProgram`""
    Write-Log 'Started qBittorrent again.'
  }
}

function Test-Administrator {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# install/uninstall need administrator rights: run this script again with
# them (Windows asks the user), and wait for it.
function Invoke-Elevated([string]$what) {
  Say "Asking Windows for administrator approval (a prompt on the PC) to $what..."
  $process = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", $Action
  if ($process.ExitCode -ne 0) { throw "That failed (exit code $($process.ExitCode))." }
  Say 'Done.'
}

switch ($Action) {
  'install' {
    if (-not (Test-Administrator)) { Invoke-Elevated 'set up the task'; break }
    # conhost --headless: no console window flashing up at 05:00.
    $runner = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" `
      -Argument "--headless $env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" run"
    $when = New-ScheduledTaskTrigger -Daily -At '05:00'
    $how = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1) -AllowStartIfOnBatteries
    $who = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Highest
    Register-ScheduledTask -TaskName $taskName -Action $runner -Trigger $when -Settings $how -Principal $who `
      -Description 'Updates VLC and qBittorrent with winget (C:\AI\Iris\tools\app-updates.ps1).' -Force | Out-Null
    Say "Set up the task '$taskName': daily at 05:00, or when the PC is next on."
  }
  'uninstall' {
    if (-not (Test-Administrator)) { Invoke-Elevated 'remove the task'; break }
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Say "Removed the task '$taskName' (the apps' own update checks stay off)."
  }
  'status' {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($task) {
      $info = $task | Get-ScheduledTaskInfo
      Say "Task: set up ($($task.State)); last ran $($info.LastRunTime) (result $($info.LastTaskResult)); next $($info.NextRunTime)."
    } else { Say 'Task: not set up (install sets it up).' }
    Say "VLC's update notifier: $(if (Test-VlcNotifierOff) { 'off' } else { 'on' })."
    Say "qBittorrent's update check: $(if (Test-QbUpdateCheckOff) { 'off' } else { 'on' })."
    foreach ($id in 'VideoLAN.VLC', 'qBittorrent.qBittorrent') {
      $version = Get-AvailableUpdate $id
      Say "${id}: $(if ($version) { "$version is out" } else { 'up to date' })."
    }
    Say "Log: $logFile"
  }
  'run' {
    Write-Log 'Checking for updates.'
    try { Update-Vlc } catch { Write-Log "VLC: $($_.Exception.Message)" }
    try { Update-Qbittorrent } catch { Write-Log "qBittorrent: $($_.Exception.Message)" }
  }
}
