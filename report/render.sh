#!/bin/sh
# Renders report/figures/*.svg to PNG at 2x with headless Microsoft Edge
# (any Chromium browser works: set BROWSER). Run from the repository root:
#   node report/diagrams.js && sh report/render.sh
BROWSER=${BROWSER:-"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"}
DIR=$(cd "$(dirname "$0")/figures" && pwd)
WDIR=$(cygpath -m "$DIR")                    # C:/... form for the browser
PROFILE=$(cygpath -w "${TMPDIR:-/tmp}")/edge-render
for svg in "$DIR"/*.svg; do
    name=$(basename "$svg" .svg)
    size=$(cat "$DIR/$name.size")
    printf '<html><body style="margin:0;background:#fff">%s</body></html>' "$(cat "$svg")" > "$DIR/$name.html"
    rm -f "$DIR/$name.png"
    "$BROWSER" --headless --disable-gpu --no-sandbox --user-data-dir="$PROFILE" --hide-scrollbars \
        --force-device-scale-factor=2 --window-size="$size" --screenshot="$WDIR/$name.png" \
        "file:///$WDIR/$name.html" 2>/dev/null
    # the browser may return before the file is written
    i=0; while [ ! -s "$DIR/$name.png" ] && [ $i -lt 50 ]; do sleep 0.2; i=$((i + 1)); done
    rm -f "$DIR/$name.html"
    [ -s "$DIR/$name.png" ] && echo "  $name.png" || echo "  FAILED: $name.png"
done
