#!/bin/bash
# Our own canceller as it ended up, over the whole corpus.
cd "$(dirname "$0")"
"$LOCALAPPDATA/Iris/bench/venv/Scripts/python.exe" -u clean.py ours --as ours-final --all --jobs 6
./m-hear.sh ours-final
echo "ALL DONE"
