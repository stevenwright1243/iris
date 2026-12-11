<#
.SYNOPSIS
Fetches the speech model dictation uses (about 1.4 GB) from Hugging Face.

.DESCRIPTION
Cohere's Transcribe 2 (Apache 2.0), as the speech engine's
makers publish it, into %LOCALAPPDATA%\Iris\models, where the PC app looks
(pc/src/real-speech-engine.ts). Checks it's the file expected before putting
it in place. Run it under the watchdog.
#>
$ErrorActionPreference = 'Stop'
$name = 'cohere-transcribe-2.0-Q4_K_M.gguf'
$sha256 = '27ce7f9d9a69bf00353e8d69a17a4a79f070fad993a3e836ab76514589da8890'
$folder = Join-Path $env:LOCALAPPDATA 'Iris\models'
$file = Join-Path $folder $name

if (Test-Path $file) { Write-Output "$file is there already."; return }
New-Item -ItemType Directory -Force $folder | Out-Null
$part = "$file.part"
# Windows' own curl: Invoke-WebRequest is slow for a file this big.
curl.exe -fL -o $part "https://huggingface.co/handy-computer/cohere-transcribe-2.0-gguf/resolve/main/$name"
if ($LASTEXITCODE -ne 0) { throw "The download failed (curl said $LASTEXITCODE)." }
if ((Get-FileHash $part -Algorithm SHA256).Hash -ne $sha256) {
    Remove-Item $part
    throw "What came isn't the model expected, so it was thrown away."
}
Move-Item $part $file
Write-Output "Fetched $file."
