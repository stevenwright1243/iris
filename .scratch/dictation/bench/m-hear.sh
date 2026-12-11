#!/bin/bash
# The current model (v2 Q8) over each of these folders of m-wav, its answers
# in out/m-<name>.jsonl. MODEL=<file> TAG=<-x> for another model.
here="$(cd "$(dirname "$0")" && pwd)"
data="$LOCALAPPDATA\\Iris"
model="${MODEL:-$data\\models\\parakeet-tdt-0.6b-v2-Q8_0.gguf}"
for name in "$@"; do
  if [ "$name" = plain ]; then wavs="$data\\bench\\wav"; else wavs="$data\\bench\\m-wav\\$name"; fi
  node "$here/hear.mjs" "$model" "$data\\bench\\out\\m-$name$TAG.jsonl" --wavs "$wavs" $EXTRA || echo "gave up on $name"
done
