#!/bin/sh
# Starts Imperium on Linux and Mac; start-linux.sh and start-mac.command both come here.
# It needs Node.js 18 or later: it uses the copy on this computer, or offers to put one in
# .node/ inside this folder. Nothing outside this folder is changed, and it needs no password.
version=22.24.0
stop() { printf '\n  %s\n\n' "$@" >&2; exit 1; }
cd "$(dirname "$0")/.." || exit 1
[ -f serve.mjs ] && [ -f web/index.html ] || stop "Some of the game's files are missing. Unpack or copy the whole folder again."

good() { "$1" -e 'process.exit(parseInt(process.versions.node)>=18?0:1)' >/dev/null 2>&1; }

# checksums published at nodejs.org/dist/v<version>/SHASUMS256.txt
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64|Linux-amd64)  kind=linux-x64;    sum=041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463 ;;
  Linux-aarch64|Linux-arm64) kind=linux-arm64;  sum=c43161714546e5d65752727747aa2cec49248b03429bc26d406a8c1b097cee85 ;;
  Darwin-x86_64)             kind=darwin-x64;   sum=c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741 ;;
  Darwin-arm64)              kind=darwin-arm64; sum=3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b ;;
  *) kind= ;;
esac

node=
for n in node /opt/homebrew/bin/node /usr/local/bin/node "$PWD/.node/$kind/node"; do
  if good "$n"; then node=$n; break; fi
done

if [ -z "$node" ]; then
  [ -n "$kind" ] || stop "Imperium needs Node.js 18 or later. Install it from https://nodejs.org or your package manager, then start again."
  printf '\n  Imperium needs Node.js 18 or later, and this computer does not have it.\n  It can be downloaded from nodejs.org, about 50 MB, into this folder only.\n\n'
  if [ -t 0 ]; then
    printf '  Download it now? [Y/n] '; read -r answer
    case "$answer" in [Nn]*) stop "Nothing was downloaded. You can install Node.js yourself from https://nodejs.org" ;; esac
  fi
  name=node-v$version-$kind; link=https://nodejs.org/dist/v$version/$name.tar.gz
  mkdir -p ".node/$kind" || stop "This folder cannot be written to. Move it somewhere else, such as your home folder."
  tmp=$(mktemp -d ".node/tmp.XXXXXX") || exit 1
  trap 'rm -rf "$tmp"' EXIT; trap 'exit 1' HUP INT TERM
  printf '  Downloading Node.js...\n'
  if command -v curl >/dev/null 2>&1; then curl -fL --progress-bar -o "$tmp/node.tar.gz" "$link"
  elif command -v wget >/dev/null 2>&1; then wget -q -O "$tmp/node.tar.gz" "$link"
  else stop "Downloading needs curl or wget, and neither is here. Install one, or Node.js itself, with your package manager."; fi ||
    stop "The download failed. Check the internet connection and start again."
  if command -v sha256sum >/dev/null 2>&1; then got=$(sha256sum "$tmp/node.tar.gz"); else got=$(shasum -a 256 "$tmp/node.tar.gz"); fi
  [ "${got%% *}" = "$sum" ] || stop "The download is damaged or not the real one, so it was thrown away. Start again to retry."
  tar -xzf "$tmp/node.tar.gz" -C "$tmp" "$name/bin/node" && mv -f "$tmp/$name/bin/node" ".node/$kind/node" || stop "Node.js could not be unpacked."
  rm -rf "$tmp"; trap - EXIT HUP INT TERM
  node=$PWD/.node/$kind/node
  good "$node" || stop "The downloaded Node.js does not run on this system. Install Node.js 18 or later with your package manager, then start again."
  printf '  Node.js is ready.\n'
fi
exec "$node" serve.mjs "$@"
