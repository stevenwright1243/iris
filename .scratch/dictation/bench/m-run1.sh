#!/bin/bash
# Every cleaner over the subset, then the model over what each made.
cd "$(dirname "$0")"
b="$LOCALAPPDATA/Iris/bench"
export HF_HOME="$b/m-hf" HF_HUB_DISABLE_SYMLINKS_WARNING=1
music="quiet,song 10,song 5,song 0,song -5,tune 5,tune 0"
every="$music,tv 10,tv 5,crowd 5,crowd 0,fan 5,fan 0"
clean() { echo "== $*"; "$b/m-venv/Scripts/python.exe" -u clean.py "$@" 2>&1 | grep -v Warning; }
go() { # name cond cleaner settings...
  name=$1; cond=$2; cleaner=$3; shift 3
  clean "$cleaner" --as "$name" --cond "$cond" ${1:+--set "$@"}
  EXTRA="--sets read,talk,mine" ./m-hear.sh "$name"
}
go gtcrn "$every" gtcrn
go df3 "$every" df3
go dpdf8 "$every" dpdf8
go dpdf2 "$every" dpdf2
go rnnoise "$every" rnnoise
go focus "$every" focus
go focus-novoice "$every" focus voice=False
go voxlock "$every" voxlock
go voxlock-novoice "$every" voxlock voice=False
go spleeter "$music" spleeter
go aec3 "$music" aec3
go aec3-twice "$music" aec3 twice=True
echo "ALL CLEANED AND HEARD"
