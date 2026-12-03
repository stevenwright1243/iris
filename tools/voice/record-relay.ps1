# Record AudioRelay: for debugging Voice (voice-mic.ps1), prints every few
# seconds what the watcher reads and more, and AudioRelay's new log lines:
#
#   udp=1        the phone is connected (AudioRelay's receive port is bound)
#   tcp=1        its control connection from a 100.x (Tailscale) address
#   prio         AudioRelay's and its backend's priority (High while a stream runs)
#   ops/s        the receiving process's I/O operations a second: about 650
#                while the phone's mic audio arrives, under 50 without
#   level        the Virtual Mic's mean and peak over 1 s (ffmpeg): about
#                -70 dB with audio (its noise floor), -91 dB with none
#
# It answered every question about AudioRelay on 2026-12-03 (what "engaged"
# means, drops, reconnects). Runs until stopped: start it under the
# watchdog (the long-running-jobs skill) with a --timeout.
#
#   record-relay.ps1 [-IntervalSeconds 4] [-Ffmpeg <ffmpeg.exe>]
param(
    [int]$IntervalSeconds = 4,
    [string]$Ffmpeg = 'C:\ffmpeg\ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe'
)
$ErrorActionPreference = 'Stop'

Add-Type @'
using System; using System.Runtime.InteropServices;
public static class RelayIo {
  [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes; }
  [DllImport("kernel32.dll")] static extern bool GetProcessIoCounters(IntPtr process, out IoCounters counters);
  public static ulong OtherOps(IntPtr process) { IoCounters c; GetProcessIoCounters(process, out c); return c.OtherOps; }
}
'@

$relayLog = Join-Path $env:LOCALAPPDATA 'AudioRelay\Logs\audiorelay.log'
$logLength = if (Test-Path $relayLog) { (Get-Item $relayLog).Length } else { 0 }
$hasFfmpeg = Test-Path $Ffmpeg
if (-not $hasFfmpeg) { Write-Output "No ffmpeg at ${Ffmpeg}, so the Virtual Mic's level is left out." }
$before = $null

while ($true) {
    $relay = @(Get-Process AudioRelay -ErrorAction SilentlyContinue)
    $ids = @($relay.Id)
    $udp = Get-NetUDPEndpoint -LocalPort 29150 -ErrorAction SilentlyContinue |
        Where-Object { $ids -contains $_.OwningProcess } | Select-Object -First 1
    $tcp = @(Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue |
            Where-Object { $ids -contains $_.OwningProcess -and $_.RemoteAddress -like '100.*' }).Count
    $prio = (@($relay) + @(Get-Process audiorelay-backend -ErrorAction SilentlyContinue) |
            ForEach-Object { "$($_.ProcessName)=$($_.PriorityClass)" }) -join ' '

    # The I/O rate of the process with the receive port, since the last look.
    $rate = '-'
    if ($udp) {
        $process = Get-Process -Id $udp.OwningProcess
        $now = @{ id = $process.Id; ops = [RelayIo]::OtherOps($process.Handle); at = Get-Date }
        if ($before -and $before.id -eq $now.id) {
            $rate = [int](($now.ops - $before.ops) / ($now.at - $before.at).TotalSeconds)
        }
        $before = $now
    } else {
        $before = $null
    }

    $level = '-'
    if ($hasFfmpeg) {
        # ffmpeg reports on stderr, which PowerShell 5.1 turns into errors
        # (fatal under 'Stop'): read it as plain text just here.
        $ErrorActionPreference = 'Continue'
        $found = & $Ffmpeg -hide_banner -f dshow -i 'audio=Virtual Mic (Virtual Mic for AudioRelay)' -t 1 -af volumedetect -f null - 2>&1 |
            ForEach-Object { "$_" } | Select-String 'mean_volume|max_volume' | ForEach-Object { ($_.Line -split ': ')[1] }
        $ErrorActionPreference = 'Stop'
        if ($found) { $level = $found -join ' / ' }
    }

    "{0} udp={1} tcp={2} ops/s={3} level={4} [{5}]" -f (Get-Date -Format HH:mm:ss), [int][bool]$udp, $tcp, $rate, $level, $prio

    # AudioRelay's new log lines, without the long device lists.
    if ((Test-Path $relayLog) -and (Get-Item $relayLog).Length -gt $logLength) {
        $stream = [IO.File]::Open($relayLog, 'Open', 'Read', 'ReadWrite')
        try {
            $stream.Seek($logLength, 'Begin') | Out-Null
            $text = (New-Object IO.StreamReader($stream)).ReadToEnd()
            $logLength = $stream.Length
        } finally { $stream.Close() }
        $text -split "`n" | Where-Object { $_.Trim() -and $_ -notmatch 'New devices' } | ForEach-Object {
            $line = ($_ -replace '^\S+ \S+ ', '' -replace '\s{3,}', '  ').Trim()
            '    log: ' + $line.Substring(0, [Math]::Min(170, $line.Length))
        }
    }
    Start-Sleep -Seconds $IntervalSeconds
}
