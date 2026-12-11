#!/bin/bash
# The finalists, set up better: Nano told it's English (it heard French in a
# crowd), Nano leaving out the "um"s, Parakeet without the list of words; and
# the stress test for blank answers (stress.py).
here="$(cd "$(dirname "$0")" && pwd)"
data="$(cygpath -u "$LOCALAPPDATA")/Iris"
m="$data/bench/models"
hear() {
  model="$1" out="$2"
  shift 2
  node "$here/hear.mjs" "$(cygpath -w "$model")" "$(cygpath -w "$data/bench/out/$out.jsonl")" "$@" || echo "gave up on $out"
}
"$data/bench/venv/Scripts/python.exe" "$here/stress.py"
stress="--manifest stress.jsonl --wavs $(cygpath -m "$data/bench/stress")"
hear "$data/models/parakeet-tdt-0.6b-v2-Q8_0.gguf" stress-v2 $stress
hear "$m/cohere-transcribe-2.0-nano-Q4_K_M.gguf" stress-nano-q4-en --language en $stress
hear "$m/cohere-transcribe-2.0-nano-Q8_0.gguf" stress-nano-q8-en --language en $stress
hear "$m/parakeet-ultra-Q8_0.gguf" stress-ultra $stress
hear "$m/cohere-transcribe-2.0-nano-Q4_K_M.gguf" nano-q4-en --language en
hear "$m/cohere-transcribe-2.0-nano-Q4_K_M.gguf" nano-q4-en-clean --language en --style clean
hear "$data/models/parakeet-tdt-0.6b-v2-Q8_0.gguf" v2-q8-nowords --no-words
hear "$m/parakeet-ultra-Q8_0.gguf" ultra-q8-nowords --no-words
hear "$m/parakeet-ultra-Q8_0.gguf" ultra-q8-en --language en --sets mine,nobody
hear "$m/cohere-transcribe-2.0-Q4_K_M.gguf" cohere2-q4-en --language en --sets read,mine,nobody --cond "quiet,song 5,song 0,tv 5,crowd 0,fan 0,nobody, song"
echo "FINALISTS HEARD"
