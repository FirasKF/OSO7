#!/bin/sh
# Command-line tests: valid runs must exit 0, every kind of bad input or bad
# option must exit 1 with an error message (and never crash).
# Usage: tests/cli_tests.sh   (run `make` first; `make test` runs this too)

SCHED=./sched
[ -x "$SCHED" ] || [ -x "$SCHED.exe" ] || { echo "error: ./sched not found, run make first" >&2; exit 1; }
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
pass=0
fail=0

# expect CODE DESCRIPTION ARGS... : runs sched and checks the exit code; for
# errors (code 1) also checks that something was printed to stderr.
expect() {
    code=$1; what=$2; shift 2
    "$SCHED" "$@" > "$TMP/out" 2> "$TMP/err"
    got=$?
    if [ "$got" -eq "$code" ] && { [ "$code" -eq 0 ] || [ -s "$TMP/err" ]; }; then
        pass=$((pass + 1))
    else
        fail=$((fail + 1))
        echo "  FAIL: $what (exit $got, expected $code): sched $*"
        sed 's/^/    /' "$TMP/err"
    fi
}

D=workloads/demo.txt

# Valid runs
expect 0 "help" --help
expect 0 "single policy" --algo=RR --input=$D
expect 0 "all policies" --algo=ALL --input=$D
expect 0 "generated workload" --algo=AWMLFQ --gen=stress --n=50 --seed=3
expect 0 "serial I/O" --algo=ALL --gen=io --io=serial
expect 0 "fixed-quantum AW-MLFQ" --algo=AWMLFQ --input=$D --adapt=off --allot=off
expect 0 "config file" --config=configs/default.conf --input=$D
expect 0 "csv export" --algo=ALL --input=$D --csv="$TMP/r"
expect 0 "save workload" --algo=FCFS --gen=mixed --n=5 --save="$TMP/w.txt"
expect 0 "replay saved workload" --algo=FCFS --input="$TMP/w.txt"

# --format=csv prints a header plus one row per policy
"$SCHED" --algo=ALL --input=$D --format=csv > "$TMP/csv"
if [ "$(wc -l < "$TMP/csv")" -eq 6 ] && head -1 "$TMP/csv" | grep -q '^policy,avg_wait'; then
    pass=$((pass + 1)); else fail=$((fail + 1)); echo "  FAIL: --format=csv output"; fi

# Gantt output includes the I/O periods, on screen and in the CSV export
"$SCHED" --algo=AWMLFQ --input=$D > "$TMP/out"
if grep -q '^I/O periods' "$TMP/out" && grep -q '^  P2  *8-14  22-28' "$TMP/out" && grep -q 'Max turnaround 55' "$TMP/out"; then
    pass=$((pass + 1)); else fail=$((fail + 1)); echo "  FAIL: I/O periods or maximums missing from the report"; fi
if [ "$(wc -l < "$TMP/r_AWMLFQ_io.csv")" -eq 7 ]; then
    pass=$((pass + 1)); else fail=$((fail + 1)); echo "  FAIL: _io.csv should have a header and 6 periods"; fi

# Largest accepted values
expect 0 "largest cs" --algo=FCFS --input=$D --cs=1000000
expect 0 "largest quanta and intervals" --algo=ALL --input=$D --quantum=1000000 --queues=1000000 --aging=1000000 --boost=1000000

# A command-line flag after --config overrides the file
"$SCHED" --config=configs/default.conf --input=$D --algo=RR --quantum=7 > "$TMP/out"
if grep -q 'RR q=7' "$TMP/out" && grep -q '=== RR ===' "$TMP/out"; then
    pass=$((pass + 1)); else fail=$((fail + 1)); echo "  FAIL: flag after --config should override it"; fi

# Bad options
expect 1 "no arguments"
expect 1 "missing input" --algo=RR
expect 1 "input and gen together" --algo=RR --input=$D --gen=io
expect 1 "unknown option" --algo=RR --input=$D --fast
expect 1 "unknown policy" --algo=LOTTERY --input=$D
expect 1 "unknown workload type" --algo=RR --gen=gpu
expect 1 "non-numeric cs" --algo=RR --input=$D --cs=l
expect 1 "zero quantum" --algo=RR --input=$D --quantum=0
expect 1 "negative cs" --algo=RR --input=$D --cs=-1
expect 1 "alpha above 1" --algo=AWMLFQ --input=$D --alpha=2
expect 1 "non-numeric alpha" --algo=AWMLFQ --input=$D --alpha=half
expect 1 "bad io mode" --algo=RR --input=$D --io=fast
expect 1 "zero queue quantum" --algo=AWMLFQ --input=$D --queues=4,0,16
expect 1 "too many queues" --algo=AWMLFQ --input=$D --queues=1,2,3,4,5,6,7,8,9
expect 1 "percentile 0" --algo=AWMLFQ --input=$D --pct=0
expect 1 "window too big" --algo=AWMLFQ --input=$D --window=65
expect 1 "every 0" --algo=AWMLFQ --input=$D --every=0
expect 1 "bad on/off" --algo=AWMLFQ --input=$D --adapt=maybe
expect 1 "negative seed" --algo=RR --gen=io --seed=-1
expect 1 "negative aging" --algo=AWMLFQ --input=$D --aging=-5
expect 1 "huge n" --algo=RR --gen=io --n=999999999
expect 1 "bad format" --algo=RR --input=$D --format=xml
expect 1 "cs too large" --algo=RR --input=$D --cs=1000001
expect 1 "cs near INT_MAX" --algo=RR --input=$D --cs=2000000000
expect 1 "quantum too large" --algo=RR --input=$D --quantum=1000001
expect 1 "queue quantum too large" --algo=AWMLFQ --input=$D --queues=2000000000
expect 1 "aging too large" --algo=AWMLFQ --input=$D --aging=1000001
expect 1 "boost too large" --algo=AWMLFQ --input=$D --boost=1000001
expect 1 "alpha nan" --algo=AWMLFQ --input=$D --alpha=nan
expect 1 "alpha inf" --algo=AWMLFQ --input=$D --alpha=inf
expect 1 "simulated time over the limit" --algo=FCFS --gen=mixed --n=2000 --cs=1000000
if grep -q 'simulated time passed' "$TMP/err"; then pass=$((pass + 1)); else fail=$((fail + 1)); echo "  FAIL: time limit should say so"; fi

# Bad files
expect 1 "missing workload file" --algo=RR --input="$TMP/none.txt"
printf '1 0 0 5 3\n' > "$TMP/bad1.txt"
expect 1 "workload ending in I/O" --algo=RR --input="$TMP/bad1.txt"
printf '1 0 0 5\n2 0 0 -3\n' > "$TMP/bad2.txt"
expect 1 "negative burst" --algo=RR --input="$TMP/bad2.txt"
: > "$TMP/empty.txt"
expect 1 "empty workload" --algo=RR --input="$TMP/empty.txt"
printf '1 0 0 5\n2 0 0 99999999999\n' > "$TMP/big.txt"
expect 1 "burst out of range" --algo=RR --input="$TMP/big.txt"
if grep -q 'line 2.*out of range' "$TMP/err"; then pass=$((pass + 1)); else fail=$((fail + 1)); echo "  FAIL: range error should name line 2"; fi
printf '9999999999 0 0 5\n' > "$TMP/pid.txt"
expect 1 "pid out of range" --algo=RR --input="$TMP/pid.txt"
printf '1 0 0 5\n\0002 0 0 5\n' > "$TMP/nul.txt"
expect 1 "NUL byte in workload" --algo=RR --input="$TMP/nul.txt"
expect 1 "directory as workload" --algo=RR --input="$TMP"
expect 1 "directory as config" --config="$TMP" --input=$D
expect 1 "missing config file" --config="$TMP/none.conf" --input=$D
printf 'algo=RR\nquantum=abc\n' > "$TMP/bad.conf"
expect 1 "bad value in config" --config="$TMP/bad.conf" --input=$D
if grep -q 'line 2' "$TMP/err"; then pass=$((pass + 1)); else fail=$((fail + 1)); echo "  FAIL: config error should name line 2"; fi
printf 'config=other.conf\n' > "$TMP/nest.conf"
expect 1 "nested config" --config="$TMP/nest.conf" --input=$D

# Output that cannot be written
expect 1 "csv to missing directory" --algo=RR --input=$D --csv="$TMP/nodir/r"
expect 1 "save to missing directory" --algo=RR --gen=io --save="$TMP/nodir/w.txt"

echo "CLI tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
