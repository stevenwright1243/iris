#!/bin/bash
# Stage 1: every model in turn over every wav (hear.mjs). Each carries on
# where it stopped, so this can be run again.
here="$(cd "$(dirname "$0")" && pwd)"
data="$(cygpath -u "$LOCALAPPDATA")/Iris"
mkdir -p "$data/bench/out"
hear() {
  [ -f "$1" ] || { echo "not there: $1"; return; }
  node "$here/hear.mjs" "$(cygpath -w "$1")" "$(cygpath -w "$data/bench/out/$2.jsonl")" || echo "gave up on $2"
}
hear "$data/models/parakeet-tdt-0.6b-v2-Q8_0.gguf" v2-q8
m="$data/bench/models"
hear "$m/parakeet-unified-en-0.6b-Q8_0.gguf" unified-q8
hear "$m/cohere-transcribe-2.0-nano-Q8_0.gguf" nano-q8
hear "$m/parakeet-ultra-Q8_0.gguf" ultra-q8
hear "$m/granite-speech-5.0-470m-turboctc-Q8_0.gguf" granite-q8
hear "$m/nemotron-labs-unified-asr-0.6b-Q8_0.gguf" nemotron-q8
hear "$m/parakeet-tdt-0.6b-v3-Q8_0.gguf" v3-q8
hear "$m/orukeet-Q8_0.gguf" orukeet-q8
hear "$m/underdog-bark-3.0-pro-Q8_0.gguf" bark-q8
hear "$m/parakeet-tdt-0.6b-v2-Q4_K_M.gguf" v2-q4
hear "$m/cohere-transcribe-2.0-nano-Q4_K_M.gguf" nano-q4
hear "$m/canary-180m-flash-Q8_0.gguf" canary180-q8
hear "$m/parakeet-tdt_ctc-110m-Q8_0.gguf" parakeet110-q8
hear "$m/moonshine-streaming-medium-Q8_0.gguf" moonshine-q8
hear "$m/Qwen3-ASR-0.6B-Q8_0.gguf" qwen-q8
hear "$m/cohere-transcribe-2.0-Q4_K_M.gguf" cohere2-q4
echo "EVERY MODEL HEARD"
