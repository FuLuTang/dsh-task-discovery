#!/usr/bin/env bash
# Render the README media on a macOS machine over SSH, so text uses DSH's real macOS fonts
# (SF + PingFang SC), then copy the results back into docs/media.
#
#   bash scripts/media/render-remote.sh <ssh-host> [gifs|channels|all] [remote-dir]
#
# Remote requirements: node, ffmpeg and Google Chrome (all already on a typical dev Mac).
# Everything is copied into <remote-dir> (default /tmp/td-media-mac); nothing is installed
# globally and no system setting is touched. The remote copy holds: this repo (without .git),
# the DSH packages' src folders (theme CSS, UI strings, logo), and esbuild in the copy's
# node_modules. Key frames come back to /tmp/td-media/keyframes-remote/.
set -euo pipefail

HOST=${1:?usage: render-remote.sh <ssh-host> [gifs|channels|all] [remote-dir]}
WHAT=${2:-all}
RDIR=${3:-/tmp/td-media-mac}
REPO=$(cd "$(dirname "$0")/../.." && pwd)
DSH_PKGS=${DSH_PKGS:-$HOME/.nvm/versions/node/v24.22.1/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai}
ESBUILD=$(node -p "require('$REPO/node_modules/esbuild/package.json').version")

ssh "$HOST" "mkdir -p '$RDIR/repo' '$RDIR/dsh/node_modules/@deepseek-ai'"
rsync -a --delete --exclude .git --exclude /node_modules --exclude scripts/media/node_modules \
  --exclude .codegraph --exclude probe "$REPO/" "$HOST:$RDIR/repo/"
rsync -a --include='*/' --include='*/src/***' --include='*/package.json' --exclude='*' \
  "$DSH_PKGS/" "$HOST:$RDIR/dsh/node_modules/@deepseek-ai/"

ssh "$HOST" "bash -s" <<EOF
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/local/bin:\$PATH
# Keep the Mac awake while this shell runs (a temporary process, no setting changed).
caffeinate -i -w \$\$ &
cd '$RDIR/repo'
[ -d node_modules/esbuild ] || npm install --no-save --no-audit --no-fund --no-package-lock esbuild@$ESBUILD >/dev/null
[ -d scripts/media/node_modules/playwright-core ] || (cd scripts/media && npm install --no-audit --no-fund >/dev/null)
export DSH_ROOT='$RDIR/dsh' TD_MEDIA_TMP='$RDIR/out' MEDIA_FONT_DIR=/nonexistent
export CHROMIUM='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
rm -rf '$RDIR/out/keyframes'
case '$WHAT' in
  gifs|all) node scripts/media/render.mjs all all | grep -v keyframes/; node scripts/media/quiet/render.mjs all | grep -v keyframes/ ;;
esac
case '$WHAT' in
  channels|all) node scripts/media/channels/render.mjs | tail -3 ;;
esac
EOF

case "$WHAT" in
  gifs) PATTERN='suggestions-*.gif' ;;
  channels) PATTERN='channels-*.png' ;;
  *) PATTERN='*' ;;
esac
rsync -a --include="$PATTERN" --exclude='*' "$HOST:$RDIR/repo/docs/media/" "$REPO/docs/media/"
mkdir -p /tmp/td-media/keyframes-remote
rsync -a "$HOST:$RDIR/out/keyframes/" /tmp/td-media/keyframes-remote/ 2>/dev/null || true
echo "done: docs/media ($PATTERN) updated from $HOST"
