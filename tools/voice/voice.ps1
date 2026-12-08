# Voice: Iris's "Voice" switch (tools/shortcuts/shortcuts.json), for talking
# in Discord on the PC through the phone's mic over AudioRelay.
#
#   voice.ps1 -On    starts AudioRelay if it isn't running, and the mic
#                    watcher (voice-mic.ps1) hidden, if it isn't running
#   voice.ps1 -Off   stops the watcher and puts the mic and speakers from
#                    before back as default; AudioRelay keeps running
#
# The switch is on while the watcher runs. On the phone, AudioRelay is still
# opened and connected by hand. The last line printed is what the phone shows.
# Chosen by the user 2026-12-03.
param([switch]$On, [switch]$Off)
$ErrorActionPreference = 'Stop'

$AudioRelayExe = 'C:\Program Files (x86)\AudioRelay\AudioRelay.exe'
$watcher = Join-Path $PSScriptRoot 'voice-mic.ps1'

# The running watchers: PowerShell with voice-mic.ps1 and no other argument
# (the same pattern as the switch's isOn check).
function Get-VoiceWatcher {
    Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'pwsh.exe'" |
        Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match 'voice-mic\.ps1"?\s*$' }
}

if ($On -eq $Off) { throw 'Say -On or -Off.' }

if ($On) {
    if (-not (Get-Process AudioRelay -ErrorAction SilentlyContinue)) {
        Start-Process -FilePath $AudioRelayExe
        Write-Output 'Started AudioRelay.'
    }
    if (-not (Get-VoiceWatcher)) {
        # Start-Process: a process of its own, so this script (and the PC app's
        # wait on it) ends while the watcher keeps running.
        Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList @(
            '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$watcher`""
        )
    }
    Write-Output 'Voice on: the PC uses the phone''s mic and the Pebble while AudioRelay''s mic stream runs.'
} else {
    $found = @(Get-VoiceWatcher)
    foreach ($w in $found) { Stop-Process -Id $w.ProcessId -Force -ErrorAction SilentlyContinue }
    # Ended by force, the watcher can't take back its warning itself.
    Remove-Item (Join-Path $PSScriptRoot 'voice-warning.txt') -ErrorAction SilentlyContinue
    & $watcher -Restore
    Write-Output 'Voice off: the PC''s own mic and speakers are back.'
}
