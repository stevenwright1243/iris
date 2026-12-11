#!/bin/bash
# AEC3 with every help; how sure the model is of the plain and the cleaned; the
# best blind cleaner over the whole corpus; other models after our canceller.
cd "$(dirname "$0")"
b="$LOCALAPPDATA/Iris/bench"
d="$LOCALAPPDATA\\Iris"
py="$b/m-venv/Scripts/python.exe"
v2="$d\\models\\parakeet-tdt-0.6b-v2-Q8_0.gguf"
"$py" -u clean.py aec3_best
./m-hear.sh aec3_best
node m-hear-p.mjs "$v2" "$d\\bench\\out\\m-p-plain.jsonl" "$d\\bench\\wav" "$d\\bench\\m-wav\\dpdf8"
for n in dpdf8 dpdf8-50; do
  node m-hear-p.mjs "$v2" "$d\\bench\\out\\m-p-$n.jsonl" "$d\\bench\\m-wav\\$n"
done
MODEL="$d\\bench\\models\\cohere-transcribe-2.0-nano-Q8_0.gguf" TAG=-nano ./m-hear.sh ours-all
MODEL="$d\\bench\\models\\parakeet-ultra-Q8_0.gguf" TAG=-ultra ./m-hear.sh ours-all
"$py" -u clean.py dpdf8 --as dpdf8-all --all --cond "quiet,song 10,song 5,song 0,song -5,tune 5,tune 0,tv 10,tv 5"
"$py" -u m-blend.py dpdf8-all
./m-hear.sh dpdf8-all dpdf8-all-50 dpdf8-all-75
echo "ALL DONE"
