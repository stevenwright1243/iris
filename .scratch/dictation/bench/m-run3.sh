#!/bin/bash
# Blends of the cleaned with the sound as it was, a cleaner after our own
# canceller, louder, and silence before and after: all on the subset.
cd "$(dirname "$0")"
b="$LOCALAPPDATA/Iris/bench"
py="$b/m-venv/Scripts/python.exe"
music="quiet,song 10,song 5,song 0,song -5,tune 5,tune 0"
every="$music,tv 10,tv 5,crowd 5,crowd 0,fan 5,fan 0"
"$py" -u clean.py ours_dpdf8 --cond "$music"
"$py" -u clean.py dpdf4 --cond "$every"
"$py" -u clean.py loud --cond "$every"
"$py" -u m-blend.py dpdf8 dpdf2 df3 gtcrn focus voxlock spleeter
"$py" -u m-blend.py ours_dpdf8 --over ours-all
for n in dpdf8-25 dpdf8-50 dpdf8-75 ours_dpdf8 ours_dpdf8-25 ours_dpdf8-50 dpdf4 dpdf2-50 dpdf2-75 df3-25 df3-50 gtcrn-25 gtcrn-50 focus-25 focus-50 voxlock-25 voxlock-50 spleeter-50 loud; do
  ./m-hear.sh $n
done
mkdir -p "$b/m-wav/subset"
cp "$b/m-wav/loud/"*.wav "$b/m-wav/subset/" && for f in "$b/m-wav/subset/"*.wav; do cp "$b/wav/$(basename "$f")" "$f"; done
TAG=-pad EXTRA="--pad 250" ./m-hear.sh subset ours-all
echo "ALL BLENDED AND HEARD"
