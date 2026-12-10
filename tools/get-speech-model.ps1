<#
.SYNOPSIS
Fetches the speech model dictation uses (about 730 MB) from Hugging Face.

.DESCRIPTION
NVIDIA's Parakeet TDT 0.6B v2 (English; CC-BY-4.0), as the speech engine's
makers publish it, into %LOCALAPPDATA%\Iris\models, where the PC app looks
(pc/src/real-speech-engine.ts). Checks it's the file expected before putting
it in place. Run it under the watchdog.
#>
$ErrorActionPreference = 'Stop'
$name = 'parakeet-tdt-0.6b-v2-Q8_0.gguf'
$sha256 = 'f0d0e99cebb6d3b83f1f7069b82b5d3c2e39a54545b0da039cb4bafd9c4e5caa'
$folder = Join-Path $env:LOCALAPPDATA 'Iris\models'
$file = Join-Path $folder $name

if (Test-Path $file) { Write-Output "$file is there already."; return }
New-Item -ItemType Directory -Force $folder | Out-Null
$part = "$file.part"
# Windows' own curl: Invoke-WebRequest is slow for a file this big.
curl.exe -fL -o $part "https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v2-gguf/resolve/main/$name"
if ($LASTEXITCODE -ne 0) { throw "The download failed (curl said $LASTEXITCODE)." }
if ((Get-FileHash $part -Algorithm SHA256).Hash -ne $sha256) {
    Remove-Item $part
    throw "What came isn't the model expected, so it was thrown away."
}
Move-Item $part $file
Write-Output "Fetched $file."
