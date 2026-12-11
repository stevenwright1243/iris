#!/bin/bash
# The canceller's quick settings: fewer rounds, no allowance for moving.
cd "$(dirname "$0")"
"$LOCALAPPDATA/Iris/bench/venv/Scripts/python.exe" -u clean.py ours --as ours-quick --all --jobs 6 --set local=0 rounds=2
./m-hear.sh ours-quick
echo "ALL DONE"
