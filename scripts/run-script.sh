#!/bin/sh
# Run one of scripts/<name>.ts wherever this is: from source in a checkout, from
# its bundle in the production image.
#
# The production image has no src/, so a script that imports app source only
# runs there as dist-scripts/<name>.mjs (build-ops-scripts.mjs). The commands
# that named `npx tsx scripts/<name>.ts` therefore worked on dev and failed on
# every deployed box with "Cannot find package '#lib'", which is where the
# prune and verify scripts are meant to be run by hand.
#
# Usage: scripts/run-script.sh <name> [args...]
set -eu

if [ $# -lt 1 ]; then
  echo "usage: run-script.sh <name> [args...]" >&2
  exit 2
fi
NAME="$1"
shift
cd "$(dirname "$0")/.."

# A checkout: the source is the truth, and a dist-scripts/ left by a local
# build may be stale.
if [ -d src ] && [ -f "scripts/$NAME.ts" ]; then
  exec npx tsx "scripts/$NAME.ts" "$@"
fi
if [ -f "dist-scripts/$NAME.mjs" ]; then
  exec node "dist-scripts/$NAME.mjs" "$@"
fi
# No bundle: a script that does not reach app source ships as it is.
if [ -f "scripts/$NAME.ts" ]; then
  exec npx tsx "scripts/$NAME.ts" "$@"
fi
echo "run-script: no script named '$NAME' in scripts/ or dist-scripts/" >&2
exit 1
