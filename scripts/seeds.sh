#!/bin/sh
# Multi-seed check: runs every policy on the same generated workload type
# for several seeds and prints the mean and standard deviation of each metric,
# plus how many seeds AW-MLFQ beat each baseline on.
# (scripts/experiments.py does the same for every workload type at once.)
#
# Usage:  scripts/seeds.sh [type] [n] [first_seed] [last_seed] [extra sched options...]
#   e.g.  scripts/seeds.sh mixed 30 1 10                       (final defaults)
#         scripts/seeds.sh mixed 30 1 10 --config=configs/phase2_fixed.conf
#                                                   (the table in the Phase 2 report)
#         scripts/seeds.sh stress 120 1 10 --aging=200
#
# Per-seed results are also saved to results/seeds_<type>.csv.
# Needs ./sched (run `make` first).

TYPE=${1:-mixed}
N=${2:-30}
FIRST=${3:-1}
LAST=${4:-10}
[ $# -ge 4 ] && shift 4 || shift $#

SCHED=./sched
[ -x "$SCHED" ] || [ -x "$SCHED.exe" ] || { echo "error: $SCHED not found, run make first" >&2; exit 1; }
mkdir -p results
OUT=results/seeds_${TYPE}.csv

# 1. Run all five policies once per seed; --format=csv prints one summary row
#    per policy (columns: see csv_summary_header in src/report.c).
seed=$FIRST
"$SCHED" "$@" --algo=ALL --gen="$TYPE" --n="$N" --seed="$seed" --format=csv | head -1 | sed 's/^/seed,/' > "$OUT"
while [ "$seed" -le "$LAST" ]; do
    "$SCHED" "$@" --algo=ALL --gen="$TYPE" --n="$N" --seed="$seed" --format=csv | tail -n +2 | sed "s/^/$seed,/" >> "$OUT" \
        || { echo "error: run failed for seed $seed" >&2; exit 1; }
    seed=$((seed + 1))
done

# 2. Mean and sample standard deviation per policy, then AW-MLFQ win counts.
#    Columns: 1 seed, 2 policy, 3 avg_wait, 4 avg_tat, 5 avg_resp, 6 max_wait,
#    9 switches, 16 checks_ok.
echo "Workload: $TYPE, $N processes, seeds $FIRST-$LAST $*"
awk -F, 'NR > 1 {
    p = $2; k[p]++
    for (c = 3; c <= 6; c++) { sum[p, c] += $c; sq[p, c] += $c * $c }
    sum[p, 9] += $9; sq[p, 9] += $9 * $9
    if ($16 != 1) bad++
    w[$1, p] = $3; t[$1, p] = $4; seeds[$1] = 1
}
function sd(p, c,   m) { m = sum[p, c] / k[p]; return k[p] > 1 ? sqrt((sq[p, c] - k[p] * m * m) / (k[p] - 1)) : 0 }
function cell(p, c) { return sprintf("%7.1f +- %5.1f", sum[p, c] / k[p], sd(p, c)) }
END {
    printf "%-7s %17s %17s %17s %17s %17s\n", "Policy", "Avg wait", "Avg turnaround", "Avg response", "Max single wait", "Context sw"
    split("FCFS SRTF RR PRIO AWMLFQ", order, " ")
    for (i = 1; i <= 5; i++) { p = order[i]
        printf "%-7s %17s %17s %17s %17s %17s\n", p, cell(p,3), cell(p,4), cell(p,5), cell(p,6), cell(p,9) }
    print "(mean +- sample standard deviation over the seeds)"
    print ""
    print "Seeds where AW-MLFQ was lower (better) than each baseline:"
    for (i = 1; i <= 4; i++) { b = order[i]; nw = nt = tot = 0
        for (s in seeds) { tot++; if (w[s, "AWMLFQ"] < w[s, b]) nw++; if (t[s, "AWMLFQ"] < t[s, b]) nt++ }
        printf "  vs %-5s avg wait %d/%d   avg turnaround %d/%d\n", b, nw, tot, nt, tot }
    printf "Runs failing an invariant check: %d\n", bad + 0
}' "$OUT"
echo "Per-seed results: $OUT"
