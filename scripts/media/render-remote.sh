#!/usr/bin/env bash
# Render the README media on a macOS machine over SSH, so text uses DSH's real macOS fonts
# (SF + PingFang SC), then copy the results back into docs/media.
#
#   bash scripts/media/render-remote.sh <ssh-host> [gifs|channels|all] [remote-dir]
#   MEDIA_LANGS='de fr' MEDIA_PAR=6 bash scripts/media/render-remote.sh m1pro gifs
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
# Languages to render (space separated), default all eight; jobs run MEDIA_PAR at a time (default 8).
LANGS=${MEDIA_LANGS:-zh en de es fr ja pt ru}
# Which GIFs (gif1 = new page, gif2 = existing conversation, quiet = out of the way), default all.
GIFS=${MEDIA_GIFS:-gif1 gif2 quiet}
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
# Each render runs under its own caffeinate -i (keeps the Mac awake, no setting changed). No
# shell-wide caffeinate -w \$\$: a bare 'wait' below would wait for it forever.
cd '$RDIR/repo'
[ -d node_modules/esbuild ] || npm install --no-save --no-audit --no-fund --no-package-lock esbuild@$ESBUILD >/dev/null
[ -d scripts/media/node_modules/playwright-core ] || (cd scripts/media && npm install --no-audit --no-fund >/dev/null)
export DSH_ROOT='$RDIR/dsh' MEDIA_FONT_DIR=/nonexistent
# gifsicle (npm package, in the temp dir) for the final GIF pass (lib/gif.mjs).
mkdir -p '$RDIR/tools'
[ -x '$RDIR/tools/node_modules/gifsicle/vendor/gifsicle' ] || (cd '$RDIR/tools' && npm install --no-audit --no-fund --no-package-lock gifsicle@7 >/dev/null)
export MEDIA_GIFSICLE='$RDIR/tools/node_modules/gifsicle/vendor/gifsicle'
export CHROMIUM='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
rm -rf '$RDIR/out' '$RDIR/jobs.noindex'
mkdir -p '$RDIR/out/keyframes' '$RDIR/jobs.noindex'
case '$WHAT' in
  gifs|all)
 Every (GIF, language) job in parallel# Every (GIF, language) job in parallel, at most \$PAR at a time (one browser each, own temp dir).
 Every (GIF, language) job in parallelPAR=\${MEDIA_PAR:-8}
 Every (GIF, language) job in parallelfor lang in $LANGS; do for g in $GIFS; do
 Every (GIF, language) job in parallel  while [ \$(jobs -rp | wc -l) -ge \$PAR ]; do sleep 2; done
 Every (GIF, language) job in parallel  tmp='$RDIR/jobs.noindex/'\$g-\$lang
 Every (GIF, language) job in parallel  if [ \$g = quiet ]; then cmd="caffeinate -i node scripts/media/quiet/render.mjs \$lang"; else cmd="caffeinate -i node scripts/media/render.mjs \$g \$lang"; fi
 Every (GIF, language) job in parallel  ( if TD_MEDIA_TMP=\$tmp \$cmd > \$tmp.log 2>&1; then echo "exit 0" >> \$tmp.log; else echo "exit 1" >> \$tmp.log; fi ) &
 Every (GIF, language) job in paralleldone; done
 Every (GIF, language) job in parallelwait
 Every (GIF, language) job in parallelfor log in '$RDIR'/jobs.noindex/*.log; do grep -v '  /' "\$log"; done
 Every (GIF, language) job in parallelfor d in '$RDIR'/jobs.noindex/*/keyframes; do cp -R "\$d"/. '$RDIR/out/keyframes/'; done
 Every (GIF, language) job in parallelif grep -q 'exit [1-9]' '$RDIR'/jobs.noindex/*.log; then echo 'a GIF job failed' >&2; exit 1; fi
 Every (GIF, language) job in parallel;;
esac
case '$WHAT' in
  channels|all) TD_MEDIA_TMP='$RDIR/out' caffeinate -i node scripts/media/channels/render.mjs "\$(echo $LANGS | tr ' ' ,)" | tail -9 ;;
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
