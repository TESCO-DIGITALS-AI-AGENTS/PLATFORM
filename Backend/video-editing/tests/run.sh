#!/bin/sh
# usage: tests/run.sh <set-name> <file> <pattern>   runs matching tests in their own output folder, compact output
SET=$1 node --import tsx --test --test-name-pattern="$3" "$2" 2>&1 | grep -vE "^ +at |^$|^ℹ (suites|cancelled|skipped|todo|tests)" | cut -c1-900 | sed '/failing tests/,$!{/^  *detail/d}' | head -${LINES_MAX:-45}
