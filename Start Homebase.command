#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null; then
  echo "Homebase needs Node. Install it from the page that opens, then double-click this file again."
  open https://nodejs.org/en/download
  exit 1
fi
node desktop/start.mjs
