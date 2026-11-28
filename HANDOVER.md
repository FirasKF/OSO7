# Handover: OS07 CPU Scheduling Simulator (ICS 433, Section 53)

Context for continuing this project in Claude Code. Put this file in the repo root (or paste it into your first message).

## Project

- Course: ICS 433 Operating Systems Lab, Section 53, team OS07
- Team: Mohammed Alshammasi (lead, engine and integration), Firas Almashama (AW-MLFQ scheduler, adaptive quantum, parameter tuning), Muhannad AlMelaifi (baselines and testing), Mujtaba Alwosaibei (workloads, metrics, charts, experiment runner)
- Topic: Project Idea 1, "Advanced CPU Scheduling Simulator". A discrete-event simulator of one CPU that compares our scheduler, AW-MLFQ (Adaptive Workload-Aware MLFQ), against FCFS, SRTF, RR and preemptive PRIO on the same workloads.
- Phases: proposal (done, got feedback), Phase 2 progress report + partial code (due Nov 10, done), Phase 3 final (proposal timeline: final report and demo Dec 3 to Dec 9).

## Code layout (C99, builds with gcc + make on Linux/WSL)

```
include/sim.h          types, Config, Policy interface (cmp, preempts, quantum, enqueue, burst_done, boost, before_pick)
include/report.h       Metrics struct, output functions
include/workload.h     parse/load/save/generate
src/engine.c           event heap, process states, CPU idle/switch/run, I/O (parallel or serial), Gantt
src/sched_basic.c      FCFS, SRTF, RR, PRIO
src/sched_awmlfq.c     AW-MLFQ: 3 queues (4, 8, 16), demotion on full quantum, EWMA tau (alpha 0.5, start = q0)
                       sets queue on I/O return, preempted job goes to front and keeps leftover quantum,
                       aging every 50 units waiting (+1 level), boost every 200 units (all to queue 0)
src/workload.c         text format parser with line-numbered errors, seeded splitmix64 generator (io, cpu, mixed, stress, phase)
src/metrics.c          averages, util, throughput, starvation, Jain's index, 8 invariant checks run on every run
src/report.c           ASCII Gantt, tables, CSV export (PREFIX_<POLICY>_procs.csv, _gantt.csv, _summary.csv)
src/main.c             CLI (--algo, --input/--gen, --n, --seed, --quantum, --cs, --io, --queues, --alpha, --aging, --boost, --starve, --gantt, --table, --csv)
tests/test_sched.c     43 checks: hand-checked textbook cases, bad input, starvation stream, 750-run invariant sweep
scripts/seeds.sh       multi-seed runner: mean, sample SD, AW-MLFQ win counts, writes results/seeds_<type>.csv
workloads/             demo.txt, w1_cpu, w2_io, w3_mixed (= gen mixed n=30 seed 3), w4_stress (120 procs), w5_phase
```

Commands: `make`, `make test`, `./sched --algo=ALL --input=workloads/w3_mixed.txt`, `scripts/seeds.sh mixed 30 1 10`.

Key model rules: same-time events ordered I/O done, arrival, CPU done, quantum, switch done, boost (ties by lower PID); one scheduling decision after all events at a time; stale CPU/quantum events skipped via per-process version; context switch (cost cs, default 1) charged only when the dispatched process differs from the last one and cannot be interrupted; waiting time includes switch-in time; burst end and quantum end at the same time counts as burst end.

## What was done in this session (Phase 2)

Reviewed a teammate's Phase 2 code and report. Verdict: strong. Builds with zero warnings, 43/43 tests pass (also clean under ASan/UBSan), and every number in the report reproduced exactly. Then fixed:

1. Added function and file comments across all source files (the rubric grades "comments in code"). No behavior change; all outputs byte-identical to before.
2. Added `scripts/seeds.sh` so the 10-seed table is reproducible.
3. Stricter CLI: integer options must parse fully, `--io` only accepts parallel/serial, negative aging/boost/starve/gantt rejected.
4. README updated (seeds script, option rules, boost-while-running rule).
5. Report edits: Section 3 "Changes since the proposal" (proposal said Python/JSON/pytest, code is C/text/C tests; reasons written were: closer to kernel code, fast (~0.1 s for full test suite), easier hand-written test files; teammates asked to confirm); Section 4 row on boost while running; Section 5 table now mean ± sample SD with honest trade-offs; Section 7 plan turned into owner/date table from the proposal.

Deliverables produced: `OS07-scheduler.zip`, `OS07_Phase2_ProgressReport.docx/.pdf`.

## Verified results (mixed, n=30, seeds 1-10, cs=1; mean ± sample SD)

| Policy | Avg wait | Avg turnaround | Avg response | Max single wait |
|---|---|---|---|---|
| FCFS | 263.5 ± 116.8 | 373.0 ± 116.1 | 53.5 ± 29.6 | 186.5 ± 58.4 |
| SRTF | 131.5 ± 54.6 | 241.1 ± 56.9 | 36.5 ± 21.7 | 719.1 ± 429.1 |
| RR q=4 | 331.3 ± 121.1 | 440.8 ± 122.6 | 15.4 ± 5.1 | 42.5 ± 9.6 |
| PRIO | 209.7 ± 46.0 | 319.3 ± 40.9 | 72.7 ± 46.2 | 842.3 ± 343.8 |
| AW-MLFQ | 232.5 ± 96.3 | 342.0 ± 97.3 | 3.1 ± 1.9 | 83.4 ± 18.1 |

AW-MLFQ seed wins: vs RR 10/10 (wait and TAT), vs FCFS 8/10, vs PRIO 3/10, vs SRTF 0/10. On W3 alone AW-MLFQ is slightly worse than FCFS (298 vs 286 wait). Stress workload: aging 200 instead of 50 cuts avg wait 16% and response 57%, max wait 204.

## Instructor feedback on the proposal (keep addressing in Phase 3)

1. Specify EWMA alpha and initial estimate, queue quantum min/max, percentile sample size, when quanta are recomputed, how new/returning processes are classified.
2. Tie-breaking and event precedence; how stale events are invalidated.
3. Serial vs independent I/O; arrivals during context switch; whether a preempted job keeps its quantum.
4. Jain's index inputs; starvation threshold/reset; show long processes still progress under sustained short arrivals.
5. Conservation checks (CPU + idle + switching = duration), per-process CPU service, valid transitions, input-validation tests.
6. Multiple random seeds, repeated stress runs; treat improvements as hypotheses and report trade-offs.

Items 1-5 are answered in the Phase 2 report. Item 6 is partly done (one workload type only).

## Phase 3 to-do

- **Adaptive per-queue quantum (Firas, Nov 12 to Nov 25 in plan).** Spec already in the report: each queue's quantum = 80th percentile of its last 20 completed bursts, clamped to [2,8], [4,16], [8,32], recomputed every 10 bursts. Not implemented yet; `quantum()` in sched_awmlfq.c is fixed.
- **Gaming test.** Confirmed weakness: a CPU hog doing 1 unit of I/O after every 3 units of CPU stays in queue 0 (finished at 60 vs 94 under RR) while an honest 40-unit job waited 52 straight. Reproducer: `1 0 0 3 1 3 1 3 1 3 1 3 1 3 1 3 1 3 1 3 1 3` / `2 0 0 40` / `3 2 0 2 5 2 5 2`. Possible fix: OSTEP-style allotment accounting (demote after total CPU used at a level, not per burst).
- Experiment runner over every workload type and seed (extend seeds.sh), Python charts from CSV, parameter studies (queue count, quanta, aging, boost, cs), results analysis.
- Open design notes: Jain's x = CPU/turnaround includes I/O time, so I/O-heavy jobs score low regardless of scheduler; CPU/(CPU+wait) would isolate scheduler fairness (W3 AW-MLFQ 0.681 vs 0.747). A process running when the boost fires moves to queue 0 but keeps its started quantum (documented, not changed).

## Preferences for the assistant

Direct and concise, practical over verbose, natural non-AI-sounding text, no em dashes anywhere. Group chat messages are in a casual Saudi Arabic + English mix.
