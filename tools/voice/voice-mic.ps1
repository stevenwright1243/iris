# Voice mic: while AudioRelay is receiving the phone's mic, Windows' default
# recording device is AudioRelay's Virtual Mic; when it stops, the mic used
# before comes back (normally the Arctis). Discord, with its input on
# "Default", follows Windows. Asked for by the user 2026-12-03; meant to move
# into the PC app later as part of a "Voice" shortcut.
#
#   voice-mic.ps1            watch: check every 2 s, switch when it changes,
#                            logging to logs\voice-mic.log in Iris's data folder
#   voice-mic.ps1 -Once      check once (connected and audio arriving?),
#                            switch if needed, say what it found
#   voice-mic.ps1 -Restore   put the home mic back if the Virtual Mic is default
#
# While watching, once AudioRelay has had no phone connected for 30 s, it
# writes voice-warning.txt beside itself (the Voice switch's `warning` file:
# the PC app passes its first line to the phone, which can notify the user);
# it deletes it as soon as the phone connects, and when it starts.
# (AudioRelay reconnects by itself within about 8 s of the signal coming
# back, tried 2026-12-03, so 30 s means it isn't coming back alone.)
#
# Debugging what it reads: record-relay.ps1 prints the same signals (and
# the Virtual Mic's level, and AudioRelay's log) as they change.
#
# It switches only when AudioRelay's mic stream starts or stops, so a device
# picked by hand in between is left alone, and on the way back it touches the
# default only if it's still the Virtual Mic.
param(
    [switch]$Once,
    [switch]$Restore,
    [int]$IntervalSeconds = 2
)
$ErrorActionPreference = 'Stop'

$VirtualMicName = 'Virtual Mic (Virtual Mic for AudioRelay)'
# Used when the mic from before isn't known (the script started with the
# Virtual Mic already default) or is gone.
$HomeMicName = 'Microphone (Arctis Nova Pro Wireless)'
# AudioRelay's port (shown in its window); its Receive stream listens for the
# phone's audio on this UDP port.
$RelayPort = 29150

Add-Type -Path (Join-Path $PSScriptRoot 'CoreAudio.cs')

$script:logFile = $null
function Write-Line([string]$text) {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text"
    Write-Output $line
    if ($script:logFile) { Add-Content -Path $script:logFile -Value $line -Encoding utf8 }
}

# How AudioRelay looks from outside (AudioRelay 1.0.0-beta02, tried 2026-12-03):
#   - While the phone is connected, the AudioRelay process binds the receive
#     port for UDP; it lets go when the phone disconnects or the app quits.
#   - While the phone's mic audio arrives, that process does about 650 I/O
#     operations a second ("other" operations: the socket and the Virtual
#     Mic's driver); with none arriving, under 50. Nothing else shows it:
#     Windows lists no audio session for it, its sockets stay the same, and
#     its log stops warning after a minute.
# The phone stops sending, for example, while AudioRelay isn't on its screen.
$ArrivingOpsPerSecond = 150

Add-Type @'
using System; using System.Runtime.InteropServices;
namespace IrisAudio {
  public static class ProcessIo {
    [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes; }
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessIoCounters(IntPtr process, out IoCounters counters);
    // How many I/O operations other than reads and writes the process has done.
    public static ulong OtherOps(IntPtr process) {
      IoCounters c;
      if (!GetProcessIoCounters(process, out c)) throw new System.ComponentModel.Win32Exception();
      return c.OtherOps;
    }
  }
}
'@

# The id of the AudioRelay process with the phone connected (its receive port
# bound), or $null.
function Get-ReceiverId {
    $ids = @(Get-Process AudioRelay -ErrorAction SilentlyContinue).Id
    if (-not $ids) { return $null }
    $udp = Get-NetUDPEndpoint -LocalPort $RelayPort -ErrorAction SilentlyContinue |
        Where-Object { $ids -contains $_.OwningProcess } | Select-Object -First 1
    if ($udp) { $udp.OwningProcess } else { $null }
}

# Is the phone's mic audio arriving? Measured over one second.
function Test-AudioArriving([int]$receiverId) {
    $process = Get-Process -Id $receiverId
    $before = [IrisAudio.ProcessIo]::OtherOps($process.Handle)
    Start-Sleep -Seconds 1
    $after = [IrisAudio.ProcessIo]::OtherOps($process.Handle)
    return ($after - $before) -ge $ArrivingOpsPerSecond
}

# Is the phone's mic engaged? It turns on once the phone is connected and its
# audio has started arriving, and stays on until the phone disconnects (or
# AudioRelay quits): a gap in the audio mid-call doesn't flip the mic back.
function Test-RelayMicOn([bool]$wasOn, $receiver = (Get-ReceiverId)) {
    if (-not $receiver) { return $false }
    if ($wasOn) { return $true }
    return Test-AudioArriving $receiver
}

function Get-CaptureEndpoint([string]$name) {
    [IrisAudio.Audio]::Endpoints() | Where-Object { $_.Capture -and $_.Name -eq $name } | Select-Object -First 1
}

function Get-CaptureName([string]$id) {
    $ep = [IrisAudio.Audio]::Endpoints() | Where-Object { $_.Capture -and $_.Id -eq $id } | Select-Object -First 1
    if ($ep) { $ep.Name } else { '(none)' }
}

# The mic that was default before the switch, so it can come back.
$script:previousId = $null

function Switch-ToVirtualMic {
    $vm = Get-CaptureEndpoint $VirtualMicName
    if (-not $vm) { Write-Line "Mic on, but '$VirtualMicName' isn't there: left the default alone."; return }
    $console = [IrisAudio.Audio]::DefaultId($true, 0)
    $comms = [IrisAudio.Audio]::DefaultId($true, 2)
    if ($console -eq $vm.Id -and $comms -eq $vm.Id) { Write-Line "Mic on; the Virtual Mic is already the default."; return }
    if ($console -and $console -ne $vm.Id) { $script:previousId = $console }
    [IrisAudio.Audio]::SetDefault($vm.Id)
    Write-Line "Mic on: default recording device $(Get-CaptureName $console) -> $($vm.Name)."
}

function Switch-Back {
    $vm = Get-CaptureEndpoint $VirtualMicName
    $console = [IrisAudio.Audio]::DefaultId($true, 0)
    $comms = [IrisAudio.Audio]::DefaultId($true, 2)
    if (-not $vm -or ($console -ne $vm.Id -and $comms -ne $vm.Id)) {
        Write-Line "Mic off; the default is $(Get-CaptureName $console), left alone."; return
    }
    $active = [IrisAudio.Audio]::Endpoints() | Where-Object Capture
    $target = $active | Where-Object { $_.Id -eq $script:previousId } | Select-Object -First 1
    if (-not $target) { $target = $active | Where-Object { $_.Name -eq $HomeMicName } | Select-Object -First 1 }
    if (-not $target) { Write-Line "Mic off, but neither the mic from before nor '$HomeMicName' is there: left the Virtual Mic as default."; return }
    [IrisAudio.Audio]::SetDefault($target.Id)
    $script:previousId = $null
    Write-Line "Mic off: default recording device $($vm.Name) -> $($target.Name)."
}

if ($Restore) { Switch-Back; return }
if ($Once) {
    if (Test-RelayMicOn $false) { Switch-ToVirtualMic } else { Switch-Back }
    return
}

# Iris's data folder, as the PC app finds it (pc/src/app-data.ts); a new log
# each time the watcher starts.
$dataFolder = if ($env:IRIS_DATA_DIR) { $env:IRIS_DATA_DIR } else {
    Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Apps\Iris'
}
New-Item -ItemType Directory -Force (Join-Path $dataFolder 'logs') | Out-Null
$script:logFile = Join-Path $dataFolder 'logs\voice-mic.log'
Set-Content -Path $script:logFile -Value $null -Encoding utf8

$WarningFile = Join-Path $PSScriptRoot 'voice-warning.txt'
$WarnAfterSeconds = 30
$WarningText = "AudioRelay on the phone has been disconnected from the PC for $WarnAfterSeconds seconds. Open it and tap Connect."
Remove-Item $WarningFile -ErrorAction SilentlyContinue

Write-Line "Watching AudioRelay every $IntervalSeconds s."
$wasOn = $null
# Since when AudioRelay has had no phone connected; $null while it has one.
$disconnectedSince = $null
while ($true) {
    try {
        $receiver = Get-ReceiverId
        $on = Test-RelayMicOn ($wasOn -eq $true) $receiver
        if ($on -ne $wasOn) {
            if ($on) { Switch-ToVirtualMic } else { Switch-Back }
            $wasOn = $on
        }
        if ($receiver) {
            $disconnectedSince = $null
            if (Test-Path $WarningFile) {
                Remove-Item $WarningFile
                Write-Line 'The phone is connected again: warning taken back.'
            }
        } elseif (-not $disconnectedSince) {
            $disconnectedSince = Get-Date
        } elseif (((Get-Date) - $disconnectedSince).TotalSeconds -ge $WarnAfterSeconds -and -not (Test-Path $WarningFile)) {
            Set-Content -Path $WarningFile -Value $WarningText -Encoding utf8
            Write-Line "Warning: $WarningText"
        }
    } catch {
        # A device unplugged mid-call and the like: say so and try again next time.
        Write-Line "Error: $($_.Exception.Message)"
        $wasOn = $null
    }
    Start-Sleep -Seconds $IntervalSeconds
}
