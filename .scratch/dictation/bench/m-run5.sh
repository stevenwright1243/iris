#!/bin/bash
# The blind winner, DPDFNet, big and small, over the rest of the corpus.
cd "$(dirname "$0")"
b="$LOCALAPPDATA/Iris/bench"
py="$b/m-venv/Scripts/python.exe"
"$py" -u clean.py dpdf8 --as dpdf8-all --all --cond "fan 5,fan 0,crowd 5,crowd 0,clatter 0,urgent"
"$py" -u clean.py dpdf2 --as dpdf2-all --all --cond "quiet,song 10,song 5,song 0,song -5,tune 5,tune 0,tv 10,tv 5,fan 5,fan 0,crowd 5,crowd 0,clatter 0,urgent"
"$py" -u m-blend.py dpdf8-all dpdf2-all
./m-hear.sh dpdf8-all dpdf8-all-50 dpdf8-all-75 dpdf2-all-50 dpdf2-all-75
d="$LOCALAPPDATA\\Iris"
MODEL="$d\\bench\\models\\cohere-transcribe-2.0-nano-Q8_0.gguf" TAG=-nano ./m-hear.sh dpdf8-all-75
MODEL="$d\\bench\\models\\parakeet-ultra-Q8_0.gguf" TAG=-ultra ./m-hear.sh dpdf8-all-75
echo "ALL DONE"
