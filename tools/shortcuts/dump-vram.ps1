# Dump VRAM: frees the graphics card's memory for an AI job. Run by Iris's
# "Dump VRAM" shortcut (tools/shortcuts/shortcuts.json); its last line of
# output is what the phone shows.
#
#   - ComfyUI (the portable one, port 8585) is asked to unload its models
#     and free its memory. It keeps running and loads them again on its
#     next job.
#   - Basalt is closed (its own stop-basalt.ps1): on Windows it can't give
#     back its model's memory any other way.
#
# Either may not be running; that's fine. Agreed with the user 2026-12-03.
$ErrorActionPreference = 'Continue'

# How much of the card is in use now, in MiB (the first card), or $null if
# nvidia-smi can't say.
function Get-UsedMiB {
    $line = & nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits 2>$null | Select-Object -First 1
    if ($line -match '^\s*(\d+)') { [int]$Matches[1] } else { $null }
}

$before = Get-UsedMiB

try {
    Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8585/free' -ContentType 'application/json' `
        -Body '{"unload_models": true, "free_memory": true}' -TimeoutSec 10 | Out-Null
    Write-Output 'ComfyUI: asked to unload its models.'
} catch {
    Write-Output "ComfyUI: not answering on port 8585 (not running?), so left alone."
}

$basalt = Get-CimInstance Win32_Process | Where-Object {
    $_.Name -eq 'basalt.exe' -or ($_.CommandLine -match 'serve\.server' -and $_.CommandLine -match 'basalt')
}
if ($basalt) {
    & 'C:\AI\basalt\stop-basalt.ps1'
} else {
    Write-Output 'Basalt: not running.'
}

# The memory takes a moment to come back after the programs let go of it.
Start-Sleep -Seconds 3
$after = Get-UsedMiB
if ($null -eq $before -or $null -eq $after) {
    Write-Output 'Done (nvidia-smi could not say how much was freed).'
} else {
    $freed = [math]::Max(0, ($before - $after) / 1024)
    Write-Output ('Freed {0:N1} GB of VRAM; {1:N1} GB still in use.' -f $freed, ($after / 1024))
}
