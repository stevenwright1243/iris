#!/bin/bash
# Our own canceller over the whole corpus, and over the awkward cases.
cd "$(dirname "$0")"
b="$LOCALAPPDATA/Iris/bench"
py="$b/venv/Scripts/python.exe"
"$py" -u clean.py ours --as ours-all --all --jobs 6
OPENBLAS_NUM_THREADS=6 "$py" -u m-awkward.py --wavs --only jump,moving,stops,stereo,stereo-two-copies,with-tv,agc,wrong-copy
./m-hear.sh ours-all
for c in jump moving stops stereo stereo-two-copies with-tv agc wrong-copy; do
  ./m-hear.sh "awk-$c-raw" "awk-$c"
done
echo "ALL DONE"
