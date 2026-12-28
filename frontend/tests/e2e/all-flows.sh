#!/bin/bash
# Runs every browser flow, each on its own fresh scratch server (serve.sh), and prints the tail of each.
# Usage: frontend/tests/e2e/all-flows.sh <out-dir>   (about 15 minutes; no real AI, no real data)
[ -n "$1" ] || { echo "usage: all-flows.sh <out-dir>"; exit 2; }
O=$(realpath -m "$1")
cd /home/devu/rehearse
SV=/home/devu/rehearse-front-night/serve.sh
fresh() { $SV stop >/dev/null 2>&1; $SV start --fresh >/dev/null 2>&1; }
seeded() { fresh; node frontend/tests/e2e/seed.mjs >/dev/null 2>&1; }
run() { local name=$1; shift; echo "=== $name"; timeout 400 node "$@" 2>&1 | tail -4; echo "exit ${PIPESTATUS[0]}"; }
seeded; run home-seeded frontend/tests/e2e/home-flow.mjs $O/home seeded
fresh;  run home-empty frontend/tests/e2e/home-flow.mjs $O/home-empty empty
seeded; run home-windows frontend/tests/e2e/home-windows-flow.mjs $O/homewin
seeded; run revision frontend/tests/e2e/revision-flow.mjs $O/revision
seeded; run explain frontend/tests/e2e/explain-flow.mjs $O/explain
seeded; run fix frontend/tests/e2e/fix-flow.mjs $O/fix
seeded; run answers frontend/tests/e2e/answers-flow.mjs $O/answers
seeded; run settings-parts frontend/tests/e2e/settings-parts-flow.mjs $O/settings
seeded; run prepare frontend/tests/e2e/prepare-flow.mjs $O/prepare
seeded; run interview frontend/tests/e2e/interview-flow.mjs $O/interview
seeded; run voice frontend/tests/e2e/voice-flow.mjs $O/voice
seeded; run report frontend/tests/e2e/report-flow.mjs $O/report
seeded; run handson frontend/tests/e2e/handson-flow.mjs $O/handson
fresh;  run coding frontend/tests/e2e/coding-flow.mjs $O/coding
fresh;  run sql frontend/tests/e2e/sql-flow.mjs $O/sql
seeded; run chapters frontend/tests/e2e/chapters-flow.mjs $O/chapters /home/devu/rehearse-front-night/scratch/f20
fresh;  run notes frontend/tests/e2e/notes-flow.mjs /home/devu/rehearse-front-night/scratch/f5 $O/notes
fresh;  run notes-long frontend/tests/e2e/notes-long-flow.mjs $O/notes-long
$SV stop >/dev/null 2>&1
run ai-settings frontend/tests/e2e/ai-settings-flow.mjs $O/ai
run voice-service frontend/tests/e2e/voice-service-flow.mjs $O/vs
run mic-service frontend/tests/e2e/mic-service-flow.mjs $O/mic
$SV stop >/dev/null 2>&1
echo ALL-DONE
