# Voice mic: while AudioRelay is receiving the phone's mic, Windows' default
# recording device is AudioRelay's Virtual Mic and its default playback device
# (both "Default" and "Default Communication") is the Pebble speakers; when it
# stops, the devices used before come back (normally the Arctis). Discord,
# with its Microphone and Speaker on "Windows Default", follows Windows.
# Asked for by the user 2026-12-03 (the mic) and 2026-12-08 (the Pebble).
#
#   voice-mic.ps1            watch: check every 2 s, switch when it changes,
#                            logging to logs\voice-mic.log in Iris's data folder
#   voice-mic.ps1 -Once      check once (connected and audio arriving?),
#                            switch if needed, say what it found
#   voice-mic.ps1 -Restore   put back the devices from before, where the
#                            Virtual Mic or the Pebble is still the default
#
# For Iris's own phone mic (.scratch/phone-mic: the phone's mic played into
# Steam's virtual mic by the picture helper), the PC app runs:
#
#   voice-mic.ps1 -Prepare -VirtualMic 'Microphone (*Steam Streaming Microphone)'
#                            readies that mic, switching nothing: Steam
#                            started, hidden, if it isn't running, and the
#                            mic's format set; its last line is JSON, the
#                            device ids of the virtual mic ("mic") and of
#                            Windows' default speakers ("speaker", what the
#                            picture helper captures), which the PC app sets
#                            as Discord's own (the user's choice, 2026-12-15:
#                            Windows' defaults stay as they are). Exit 2,
#                            saying why, if the virtual mic isn't on this PC
#   voice-mic.ps1 -Restore -VirtualMic '...'
#                            as -Restore, but only while that mic is the
#                            default (so it never undoes AudioRelay's Voice):
#                            puts back what the PC app switched before
#                            2026-12-15, when it still switched Windows
#
# The devices from before are kept in voice-devices.json in Iris's data
# folder, so -Restore (run by voice.ps1 -Off after it stops the watcher) can
# put them back; the file goes once they are.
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
# picked by hand in between is left alone, and on the way back it touches a
# default only if it's still the Virtual Mic or the Pebble.
param(
    [switch]$Once,
    [switch]$Restore,
    [switch]$Prepare,
    # The virtual mic's name (a -like pattern); AudioRelay's unless given.
    [string]$VirtualMic,
    [int]$IntervalSeconds = 2
)
$ErrorActionPreference = 'Stop'

$VirtualMicName = if ($VirtualMic) { $VirtualMic } else { 'Virtual Mic (Virtual Mic for AudioRelay)' }
# Used when the mic from before isn't known (the script started with the
# Virtual Mic already default) or is gone. A pattern: Windows puts a number
# before the name ("Microphone (5- Arctis Nova Pro Wireless)", 2026-12-08).
$HomeMicPattern = 'Microphone (*Arctis Nova Pro Wireless)'
# The speakers while the phone's mic is in use.
$SpeakerName = 'Speakers (Pebble V3)'
# The playback defaults: 0 "Default Device", 2 "Default Communication Device".
$RoleNames = @{ 0 = 'default'; 2 = 'communications' }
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

function Get-Endpoint([bool]$capture, [string]$name) {
    [IrisAudio.Audio]::Endpoints() | Where-Object { $_.Capture -eq $capture -and $_.Name -like $name } | Select-Object -First 1
}

function Get-EndpointName([string]$id) {
    $ep = [IrisAudio.Audio]::Endpoints() | Where-Object { $_.Id -eq $id } | Select-Object -First 1
    if ($ep) { $ep.Name } else { '(none)' }
}

# Iris's data folder, as the PC app finds it (pc/src/app-data.ts).
$dataFolder = if ($env:IRIS_DATA_DIR) { $env:IRIS_DATA_DIR } else {
    Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Apps\Iris'
}

# The devices that were default before the switch, so they can come back:
# mic (the recording default), and speaker0 and speaker2 (the playback
# defaults, by role). Kept in a file between runs.
$StateFile = Join-Path $dataFolder 'voice-devices.json'
$script:previous = @{}
if (Test-Path $StateFile) {
    try {
        (Get-Content $StateFile -Raw | ConvertFrom-Json).PSObject.Properties |
            ForEach-Object { $script:previous[$_.Name] = $_.Value }
    } catch { $script:previous = @{} }
}

function Save-VoiceState {
    if ($script:previous.Count -eq 0) { Remove-Item $StateFile -ErrorAction SilentlyContinue; return }
    New-Item -ItemType Directory -Force $dataFolder | Out-Null
    # Written beside it, then moved over it: a crash mid-write leaves the old file whole.
    $temp = "$StateFile.tmp"
    $script:previous | ConvertTo-Json | Set-Content -Path $temp -Encoding utf8
    Move-Item -Path $temp -Destination $StateFile -Force
}

function Switch-ToVirtualMic {
    $vm = Get-Endpoint $true $VirtualMicName
    if (-not $vm) { Write-Line "Mic on, but '$VirtualMicName' isn't there: left the default alone."; return }
    $console = [IrisAudio.Audio]::DefaultId($true, 0)
    $comms = [IrisAudio.Audio]::DefaultId($true, 2)
    if ($console -eq $vm.Id -and $comms -eq $vm.Id) { Write-Line "Mic on; the Virtual Mic is already the default."; return }
    if ($console -and $console -ne $vm.Id) { $script:previous['mic'] = $console; Save-VoiceState }
    [IrisAudio.Audio]::SetDefault($vm.Id)
    Write-Line "Mic on: default recording device $(Get-EndpointName $console) -> $($vm.Name)."
}

function Switch-Back {
    $vm = Get-Endpoint $true $VirtualMicName
    $console = [IrisAudio.Audio]::DefaultId($true, 0)
    $comms = [IrisAudio.Audio]::DefaultId($true, 2)
    if (-not $vm -or ($console -ne $vm.Id -and $comms -ne $vm.Id)) {
        Write-Line "Mic off; the default is $(Get-EndpointName $console), left alone."
    } else {
        $active = [IrisAudio.Audio]::Endpoints() | Where-Object Capture
        $target = $active | Where-Object { $_.Id -eq $script:previous['mic'] } | Select-Object -First 1
        if (-not $target) { $target = $active | Where-Object { $_.Name -like $HomeMicPattern } | Select-Object -First 1 }
        if (-not $target) { Write-Line "Mic off, but neither the mic from before nor '$HomeMicPattern' is there: left the Virtual Mic as default."; return }
        [IrisAudio.Audio]::SetDefault($target.Id)
        Write-Line "Mic off: default recording device $($vm.Name) -> $($target.Name)."
    }
    $script:previous.Remove('mic')
    Save-VoiceState
}

# Both playback defaults to the Pebble, whichever of them Discord follows.
function Switch-ToSpeaker {
    $speaker = Get-Endpoint $false $SpeakerName
    if (-not $speaker) { Write-Line "Mic on, but '$SpeakerName' isn't there: left the speakers alone."; return }
    foreach ($role in 0, 2) {
        $current = [IrisAudio.Audio]::DefaultId($false, $role)
        if ($current -eq $speaker.Id) { continue }
        if ($current) { $script:previous["speaker$role"] = $current; Save-VoiceState }
        [IrisAudio.Audio]::SetDefault($speaker.Id, $role)
        Write-Line "Mic on: $($RoleNames[$role]) playback device $(Get-EndpointName $current) -> $($speaker.Name)."
    }
}

# Each playback default the switch changed goes back, if it's still the Pebble.
function Switch-BackSpeaker {
    $speaker = Get-Endpoint $false $SpeakerName
    foreach ($role in 0, 2) {
        $before = $script:previous["speaker$role"]
        if (-not $before) { continue }
        $current = [IrisAudio.Audio]::DefaultId($false, $role)
        $target = [IrisAudio.Audio]::Endpoints() | Where-Object { -not $_.Capture -and $_.Id -eq $before } | Select-Object -First 1
        if (-not $speaker -or $current -ne $speaker.Id) {
            Write-Line "Mic off; the $($RoleNames[$role]) playback device is $(Get-EndpointName $current), left alone."
        } elseif (-not $target) {
            Write-Line "Mic off, but the $($RoleNames[$role]) playback device from before isn't there: left $($speaker.Name)."
        } else {
            [IrisAudio.Audio]::SetDefault($target.Id, $role)
            Write-Line "Mic off: $($RoleNames[$role]) playback device $($speaker.Name) -> $($target.Name)."
        }
        $script:previous.Remove("speaker$role")
        Save-VoiceState
    }
}

# Steam's driver hands what's played into one end to the other as it is, with
# no conversion, so both ends must be set to one format. As installed they
# weren't (48 kHz stereo in, 44.1 kHz mono out): a 1000 Hz tone came out at
# 459 Hz, and voices in Discord as low, broken noise (2026-12-09).
function Set-SteamMicFormat {
    foreach ($end in @($true, $VirtualMicName), @($false, $VirtualMicName.Replace('Microphone (', 'Speakers ('))) {
        $device = Get-Endpoint $end[0] $end[1]
        if (-not $device) { continue }
        try {
            if ([IrisAudio.Audio]::SetStereo48($device.Id)) { Write-Line "$($device.Name) set to 48 kHz stereo." }
        } catch {
            Write-Line "$($device.Name) couldn't be set to 48 kHz stereo, so the mic may sound wrong: $($_.Exception.Message)"
        }
    }
}

function Switch-On { Switch-ToVirtualMic; Switch-ToSpeaker }
function Switch-Off { Switch-Back; Switch-BackSpeaker }

if ($Restore) {
    if ($VirtualMic) {
        $vm = Get-Endpoint $true $VirtualMicName
        if (-not $vm -or [IrisAudio.Audio]::DefaultId($true, 0) -ne $vm.Id) {
            Write-Line "The default mic isn't '$VirtualMicName': left the devices alone."
            return
        }
    }
    Switch-Off
    return
}
if ($Prepare) {
    $vm = Get-Endpoint $true $VirtualMicName
    if (-not $vm) {
        Write-Line "Steam's virtual mic isn't on this PC, so the phone's mic can't reach it. Steam installs it."
        exit 2
    }
    # Steam's virtual mic passes sound only while Steam runs (Vibepollo's
    # guide); started hidden, as at sign-in.
    if ($VirtualMicName -like '*Steam*' -and -not (Get-Process steam -ErrorAction SilentlyContinue)) {
        $steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -ErrorAction SilentlyContinue).SteamExe
        if ($steam -and (Test-Path $steam)) {
            Start-Process -FilePath $steam -ArgumentList '-silent'
            Write-Line 'Started Steam (its virtual mic needs it).'
        }
    }
    if ($VirtualMicName -like '*Steam*') { Set-SteamMicFormat }
    # The console role's default (0): the one the picture helper captures.
    $speaker = [IrisAudio.Audio]::DefaultId($false, 0)
    if (-not $speaker) {
        Write-Line "Windows has no default speakers, so Discord would play where the phone can't hear it."
        exit 3
    }
    Write-Line "Steam's virtual mic ready; Windows' speakers are $(Get-EndpointName $speaker)."
    @{ mic = $vm.Id; speaker = $speaker } | ConvertTo-Json -Compress
    return
}
if ($Once) {
    if (Test-RelayMicOn $false) { Switch-On } else { Switch-Off }
    return
}

# A new log each time the watcher starts.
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
            if ($on) { Switch-On } else { Switch-Off }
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
