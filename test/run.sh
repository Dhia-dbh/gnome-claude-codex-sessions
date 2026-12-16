#!/usr/bin/env bash
# Tests the extension on GNOME Shell 42 to the newest, each in a container of a distribution that ships it: builds
# the extension (tools/build.py), builds each target's image (once; test/images/), runs GNOME Shell headless in it
# with the extension and fake sessions, and writes test/results/<target>/ (state, logs, screenshots) and
# test/results/summary.md.
# Usage: test/run.sh [target...]   (default: all; targets below; JOBS=n runs n at a time, default 3)
set -u
cd "$(dirname "$0")/.."
repo=$PWD
declare -A TARGETS=(   # name: package family and image; the comment is the GNOME Shell it ships
  [ubuntu-22.04]="apt ubuntu:22.04"       # 42
  [debian-12]="apt debian:12"             # 43
  [fedora-38]="dnf fedora:38"             # 44
  [fedora-39]="dnf fedora:39"             # 45
  [ubuntu-24.04]="apt ubuntu:24.04"       # 46
  [fedora-41]="dnf fedora:41"             # 47
  [debian-13]="apt debian:13"             # 48
  [fedora-43]="dnf fedora:43"             # 49
  [fedora-44]="dnf fedora:44"             # 50
  [ubuntu-26.04]="apt ubuntu:26.04"       # 50
  [archlinux]="pacman archlinux:latest"   # the newest
)
ORDER=(ubuntu-22.04 debian-12 fedora-38 fedora-39 ubuntu-24.04 fedora-41 debian-13 fedora-43 fedora-44 ubuntu-26.04 archlinux)
[ $# -gt 0 ] && ORDER=("$@")
JOBS=${JOBS:-3}

python3 tools/build.py --no-zip || exit 1
mkdir -p test/results

one() {
  local name=$1 family image out tag
  read -r family image <<< "${TARGETS[$name]}"
  out=$repo/test/results/$name
  tag=claude-sessions-test:$name
  rm -rf "$out"; mkdir -p "$out"; chmod 777 "$out"
  if ! docker image inspect "$tag" >/dev/null 2>&1; then
    docker build --progress=plain -t "$tag" --build-arg BASE="$image" -f "test/images/$family.Dockerfile" test/images > "$out/image.log" 2>&1 \
      || { echo "image build failed" > "$out/failed"; echo "$name: image build failed"; return; }
  fi
  timeout 300 docker run --rm --network none -v "$repo:/ext:ro" -v "$out:/results" "$tag" > "$out/run.log" 2>&1
  echo "$name: done"
}

running=0
for name in "${ORDER[@]}"; do
  [ -n "${TARGETS[$name]:-}" ] || { echo "unknown target $name"; continue; }
  one "$name" &
  running=$((running + 1))
  if [ $running -ge "$JOBS" ]; then wait -n; running=$((running - 1)); fi
done
wait
python3 test/summary.py "${ORDER[@]}"
