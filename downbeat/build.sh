#!/bin/sh
set -eu
cd "$(dirname "$0")/dsp"
compiler=${BLOOD:-blood}
"$compiler" check
"$compiler" test --release
"$compiler" build downbeat.clock --release --target wasm32-unknown-unknown --emit cdylib -o ../public/downbeat.wasm
chmod 644 ../public/downbeat.wasm
