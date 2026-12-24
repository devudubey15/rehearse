#!/bin/bash
# Runs every browser flow, each on its own fresh scratch server (serve.sh), and prints the tail of each.
# Usage: frontend-next/tests/all-flows.sh <out-dir>   (about 15 minutes; no real AI, no real data)
[ -n "$1" ] || { echo "usage: all-flows.sh <out-dir>"; exit 2; }
O=$(realpath -m "$1")
cd /home/devu/rehearse
SV=/home/devu/rehearse-front-night/serve.sh
fresh() { $SV stop >/dev/null 2>&1; $SV start --fresh >/dev/null 2>&1; }
seeded() { fresh; node frontend-next/tests/seed.mjs >/dev/null 2>&1; }
run() { local name=$1; shift; echo "=== $name"; timeout 400 node "$@" 2>&1 | tail -4; echo "exit ${PIPESTATUS[0]}"; }
seeded; run home-seeded frontend-next/tests/home-flow.mjs $O/home seeded
fresh;  run home-empty frontend-next/tests/home-flow.mjs $O/home-empty empty
seeded; run home-windows frontend-next/tests/home-windows-flow.mjs $O/homewin
seeded; run revision frontend-next/tests/revision-flow.mjs $O/revision
seeded; run explain frontend-next/tests/explain-flow.mjs $O/explain
seeded; run fix frontend-next/tests/fix-flow.mjs $O/fix
seeded; run answers frontend-next/tests/answers-flow.mjs $O/answers
seeded; run settings-parts frontend-next/tests/settings-parts-flow.mjs $O/settings
seeded; run prepare frontend-next/tests/prepare-flow.mjs $O/prepare
seeded; run interview frontend-next/tests/interview-flow.mjs $O/interview
seeded; run voice frontend-next/tests/voice-flow.mjs $O/voice
seeded; run report frontend-next/tests/report-flow.mjs $O/report
seeded; run handson frontend-next/tests/handson-flow.mjs $O/handson
fresh;  run coding frontend-next/tests/coding-flow.mjs $O/coding
fresh;  run sql frontend-next/tests/sql-flow.mjs $O/sql
seeded; run chapters frontend-next/tests/chapters-flow.mjs $O/chapters /home/devu/rehearse-front-night/scratch/f20
fresh;  run notes frontend-next/tests/notes-flow.mjs /home/devu/rehearse-front-night/scratch/f5 $O/notes
$SV stop >/dev/null 2>&1
run ai-settings frontend-next/tests/ai-settings-flow.mjs $O/ai
run voice-service frontend-next/tests/voice-service-flow.mjs $O/vs
$SV stop >/dev/null 2>&1
echo ALL-DONE
