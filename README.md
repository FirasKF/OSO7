# OS07 CPU Scheduling Simulator

ICS 433 Operating Systems Lab, Section 53, team OS07.

A discrete-event simulator of one CPU that runs the same workload under five scheduling
policies and measures the results:

- **FCFS**: first come, first served (non-preemptive)
- **SRTF**: shortest remaining time first (preemptive SJF)
- **RR**: Round Robin with a fixed quantum
- **PRIO**: preemptive fixed priority
- **AW-MLFQ**: our Adaptive Workload-Aware Multilevel Feedback Queue

Processes arrive over time, alternate CPU and I/O bursts, block for I/O, get preempted and pay a
context-switch cost. Every run prints a Gantt chart and metrics (waiting, turnaround and response
time, utilization, throughput, context switches, starvation, Jain's fairness index), and checks
eight conservation and validity invariants, so a bookkeeping bug can't produce silently wrong numbers.

| Member | Main part |
|---|---|
| Mohammed Alshammasi (lead) | Simulation engine and integration |
| Firas Almashama | AW-MLFQ, adaptive quantum, parameter tuning |
| Muhannad AlMelaifi | Baseline schedulers and testing |
| Mujtaba Alwosaibei | Workloads, metrics, charts, experiment runner |

## Requirements

| What | Needed for | Install (Ubuntu / WSL) |
|---|---|---|
| gcc (any C99 compiler) and make | building and running the simulator and tests | `sudo apt install build-essential` |
| Python 3.8+ | `scripts/experiments.py` (standard library only) | `sudo apt install python3` |
| matplotlib | `scripts/charts.py` (figures) | `pip install -r requirements.txt` |

The simulator has no other dependencies. It builds with no warnings under `-Wall -Wextra` on
Linux (gcc) and on Windows 11 (gcc 16, WinLibs/MinGW-w64, with Git Bash for the scripts).
Results do not depend on the platform: the workload generator uses its own PRNG instead of the
C library's `rand()`, and the Phase 2 numbers, first produced on Linux, reproduce exactly on Windows.

## Build and test

```
make            # builds ./sched
make test       # unit tests (129 checks) + command-line tests (64 checks)
```

Without make: `gcc -std=c99 -O2 -Iinclude -o sched src/*.c`

On Windows without WSL, install gcc with `winget install BrechtSanders.WinLibs.POSIX.UCRT` and use
`mingw32-make` from Git Bash.

## Quick start

```
./sched --algo=AWMLFQ --input=workloads/demo.txt --table        # one policy, full output
./sched --algo=ALL --input=workloads/w3_mixed.txt                # all five on the same input
./sched --algo=ALL --gen=mixed --n=30 --seed=7                   # generated workload
./sched --config=configs/default.conf --input=workloads/w4_stress.txt
./sched --config=configs/gaming.conf --allot=off                 # gaming demo, then --allot=on
./sched --help
```

`--algo=ALL` runs every policy on the same input and prints one comparison row per policy.
A single-policy run prints the Gantt chart (`cs` = context switch), the I/O periods, the optional per-process table,
a summary and the result of the eight checks.

## Options

Options can be given on the command line or in a config file (`--config=FILE`). Config files
use the same names without the dashes, one per line, `#` for comments (see `configs/`).
Options are applied left to right, so a flag after `--config` overrides the file.

| Flag | Meaning | Default |
|---|---|---|
| `--algo=NAME` | `FCFS`, `SRTF`, `RR`, `PRIO`, `AWMLFQ` or `ALL` | required |
| `--input=FILE` | read a workload file | |
| `--gen=TYPE` | generate a workload instead: `io`, `cpu`, `mixed`, `stress`, `phase` | |
| `--n=N` | number of processes to generate (1 to 100000) | 20 |
| `--seed=S` | generator seed (same seed = same workload on any machine) | 1 |
| `--save=FILE` | save the generated workload to a file | |
| `--config=FILE` | read options from a file | |
| `--cs=C` | context-switch cost in time units | 1 |
| `--io=MODE` | `parallel` (each process does its own I/O) or `serial` (one FIFO device) | parallel |
| `--quantum=Q` | RR time quantum | 4 |
| `--queues=A,B,C` | AW-MLFQ base quantum per queue, top first (up to 8 queues) | 4,8,16 |
| `--alpha=A` | AW-MLFQ EWMA weight of the newest CPU burst (0 to 1) | 0.5 |
| `--aging=T` | AW-MLFQ: lift a process one queue per T units waiting (0 = off) | 50 |
| `--boost=S` | AW-MLFQ: move every process to queue 0 every S units (0 = off) | 200 |
| `--adapt=on\|off` | AW-MLFQ adaptive quantum | on |
| `--pct=P` | adaptive quantum: percentile of recent bursts that should fit (1 to 100) | 80 |
| `--window=W` | adaptive quantum: bursts remembered per queue (1 to 64) | 20 |
| `--every=K` | adaptive quantum: recompute after K completed bursts | 10 |
| `--allot=on\|off` | AW-MLFQ anti-gaming allotment | on |
| `--starve=T` | count processes whose single wait exceeds T as starved | 100 |
| `--gantt=K` | show the first K Gantt slices and I/O periods (0 = none) | 40 |
| `--table` | print the per-process table | off |
| `--csv=PREFIX` | write `PREFIX_<POLICY>_procs.csv`, `_gantt.csv`, `_io.csv`, `_quanta.csv` (AW-MLFQ) and append to `PREFIX_summary.csv` | off |
| `--format=text\|csv` | normal report, or only one CSV summary line per policy on stdout | text |

Numbers must be whole and in range, on/off options accept only `on`/`off`, and unknown options
are rejected. Times given as options (quanta, switch cost, aging, boost) are at most 1,000,000, and a
run stops with an error if simulated time passes 1,000,000,000. Exit code: 0 = success, 1 = bad option
or input, or an output file that could not be written (with a message on stderr), 2 = a run failed an
invariant check.

## Workload format

One process per line, `#` starts a comment:

```
# pid arrival priority cpu io cpu ... cpu
1 0 3 8 4 6
2 1 1 2 6 2 6 2
```

Bursts alternate CPU and I/O and must start and end with CPU (so the count is odd, up to 63).
Lower priority number = more important. PIDs must be unique and positive, arrival and priority
non-negative, bursts positive. Arrivals are at most 1,000,000,000 and every other number at most
1,000,000. Errors are reported with their line number.

| File | Contents |
|---|---|
| `demo.txt` | 5 processes, small enough to check by hand |
| `w1_cpu.txt` | W1: CPU-bound batch (20 processes, seed 1) |
| `w2_io.txt` | W2: interactive / I/O-bound (20, seed 2) |
| `w3_mixed.txt` | W3: mixed interactive and CPU-bound (30, seed 3) |
| `w4_stress.txt` | W4: 120 processes arriving in bursts (seed 4) |
| `w5_phase.txt` | W5: processes that change behavior halfway (20, seed 5) |
| `gaming.txt` | a process that tries to game the scheduler (see below) |
| `starvation.txt` | one long job against a steady stream of 100 short ones (run with `--cs=0`) |

Generator types: `io` (short CPU bursts 1 to 4, I/O 6 to 20, 70% CPU load), `cpu` (long CPU
bursts 20 to 60, arriving together), `mixed` (half of each, 90% load), `stress` (mixed, groups
of 8 to 15 arriving on the same tick, 110% load) and `phase` (switch between short and long
bursts halfway through, 90% load).

## AW-MLFQ in short

1. **Queues.** 3 queues by default, strict priority between them, FIFO inside each.
   A process in a higher queue preempts a lower one.
2. **Demotion.** A process that uses its whole quantum drops one queue.
3. **Classification.** Each process keeps tau = alpha × last burst + (1 − alpha) × tau
   (starting at the top quantum). On return from I/O it goes to the first queue whose
   quantum is at least tau.
4. **Adaptive quantum.** Every 10 completed bursts that started in a queue, that queue's quantum
   becomes the 80th percentile of its last 20 such bursts, kept within [q, 2q] of its base value q.
5. **Allotment (anti-gaming).** CPU used at a level minus time spent blocked is tracked across
   bursts. When it reaches the level's quantum the process is demoted, and while it is positive,
   returning from I/O cannot move the process up. Real interactive jobs block longer than they run,
   so they are not affected; a job that blocks just before its quantum ends is. (On the 50 workloads of
   the experiments the rule changes no schedule with fixed quanta, and one with adaptive quanta.)
6. **Aging and boost.** Every 50 units of waiting lift a process one queue; every 200 units all
   processes return to queue 0.

`configs/phase2_fixed.conf` (`--adapt=off --allot=off`) gives exactly the Phase 2 version.

## Model rules

- Events at the same time are handled in this order: I/O done, arrival, CPU burst done,
  quantum expiry, context switch done, boost. Ties within a type go to the lower PID.
  One scheduling decision is made after all events at that time.
- A process leaving the CPU gets a new version number, so its pending CPU-done or quantum events
  become stale and are skipped.
- A context switch costs `--cs` units and is charged when the dispatched process differs from the
  last one that ran. It cannot be interrupted; arrivals during it wait in the ready queue, and
  preemption is checked when it ends.
- If a burst and its quantum end at the same time it counts as a burst end (no demotion).
- A preempted AW-MLFQ process goes to the front of its queue and keeps the rest of its quantum.
- I/O is independent per process by default; `--io=serial` uses one FIFO device.
- Waiting time = time in the ready state (includes the switch-in time). Response time = first
  run − arrival. Max single wait = longest continuous stay in the ready state.
- Jain's index is reported twice: over x = CPU / turnaround (`Jain`) and over
  x = CPU / (CPU + waiting) (`JainW`, which leaves I/O time out).
- A process running when the boost fires moves to queue 0 but finishes the quantum it started.

## Tests

`make test` runs:

- `tests/test_sched.c` (129 checks): textbook examples worked by hand (FCFS convoy, RR, SRTF,
  priority preemption), I/O and switch cost, serial vs parallel I/O, idle gaps, AW-MLFQ demotion,
  retained quantum, classification, adaptive quantum (percentile, limits, recompute period),
  the gaming case, the allotment rule on and off over 50 generated workloads, aging and boost each on
  its own, ties, a burst equal to its quantum, the serial device queue, I/O periods, maximum
  times, simultaneous arrivals, arrivals
  during a context switch, RR with a huge quantum equal to FCFS, single processes, a starvation stream,
  invalid input files, the largest accepted inputs, the time limit, generator repeatability, a run of
  1000 processes, and an invariant sweep over 750 generated runs.
- `tests/cli_tests.sh` (64 checks): valid runs, config files, CSV output, and every kind of bad
  option or file (including out-of-range values and output that cannot be written), each of which
  must exit 1 with a message.

## Experiments and figures

```
make experiments     # python3 scripts/experiments.py all   (about 15 s)
make charts          # python3 scripts/charts.py            (needs matplotlib)
scripts/seeds.sh mixed 30 1 10                               # quick multi-seed table
scripts/seeds.sh mixed 30 1 10 --config=configs/phase2_fixed.conf   # Phase 2 table
```

`experiments.py` runs, over seeds 1 to 10 (`--seeds` to change):

| Study | Output in `results/` |
|---|---|
| `compare`: every policy on every workload type | `compare_runs.csv`, `compare_summary.csv`, `compare_wins.csv` |
| `sweep`: queue count, base quantum, aging, boost, alpha, percentile (AW-MLFQ), and cs (all policies) | `sweep_<param>.csv` |
| `ablation`: AW-MLFQ features on and off | `ablation_runs.csv`, `ablation_summary.csv` |
| `stress`: repeated stress runs with 60, 120 and 240 processes | `stress_runs.csv`, `stress_summary.csv` |

Summaries hold the mean and sample standard deviation of every metric. Figures go to
`results/figures/`. The committed `results/` folder is the snapshot used in the report; rerunning
reproduces it exactly.

## Layout

```
include/   sim.h (types, engine, policy interface), workload.h, report.h
src/       engine.c        event queue, process states, CPU and I/O, context switches
           sched_basic.c   FCFS, SRTF, RR, PRIO
           sched_awmlfq.c  AW-MLFQ
           workload.c      file parser, validation, seeded generator
           metrics.c       metrics and invariant checks
           report.c        ASCII Gantt, tables, CSV export
           main.c          command line and config files
tests/     test_sched.c, cli_tests.sh
scripts/   experiments.py, charts.py, seeds.sh
configs/   default.conf, phase2_fixed.conf, stress.conf, gaming.conf
workloads/ input files
results/   experiment CSVs and figures
docs/      Phase 2 screenshots
report/    final report: build_report.js (docx), diagrams.js + render.sh (figures),
           export_pdf.ps1 (PDF through Word); not included in the source ZIP
```

The submission ZIP is built from the committed files with `make dist` (`OS07-scheduler.zip`).
