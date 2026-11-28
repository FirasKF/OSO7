# OS07 CPU Scheduling Simulator

A discrete-event simulator of one CPU that compares FCFS, SRTF, Round Robin, preemptive Priority and our AW-MLFQ scheduler on the same workloads.

## Build

Needs `gcc` and `make` on Linux (Ubuntu, a virtual machine, or WSL on Windows): `sudo apt install build-essential`.

```
make          # builds ./sched
make test     # builds and runs the test suite
```

Without make: `gcc -std=c99 -O2 -Iinclude -o sched src/*.c`

## Run

```
./sched --algo=RR --quantum=4 --input=workloads/demo.txt --table
./sched --algo=AWMLFQ --input=workloads/w3_mixed.txt
./sched --algo=ALL --input=workloads/w3_mixed.txt --csv=results/w3
./sched --algo=ALL --gen=mixed --n=30 --seed=7 --save=workloads/mine.txt
./sched --help
scripts/seeds.sh mixed 30 1 10      # mean and SD over seeds 1-10 (Phase 2 report table)
```

`--algo=ALL` runs every policy on the same input and prints a comparison table.

### Options

| Flag | Meaning | Default |
|---|---|---|
| `--algo=NAME` | `FCFS`, `SRTF`, `RR`, `PRIO`, `AWMLFQ` or `ALL` | required |
| `--input=FILE` | Read a workload file | |
| `--gen=TYPE` | Generate a workload instead: `io`, `cpu`, `mixed`, `stress`, `phase` | |
| `--n=N` | Number of processes to generate | 20 |
| `--seed=S` | Generator seed (same seed = same workload) | 1 |
| `--save=FILE` | Save the generated workload to a file | |
| `--quantum=Q` | RR time quantum | 4 |
| `--cs=C` | Context-switch cost | 1 |
| `--io=MODE` | `parallel` (independent I/O) or `serial` (one FIFO device) | parallel |
| `--queues=A,B,C` | AW-MLFQ quantum per queue, top first | 4,8,16 |
| `--alpha=A` | AW-MLFQ EWMA weight of the newest burst (0 to 1) | 0.5 |
| `--aging=T` | AW-MLFQ: move up one queue per T units waiting (0 = off) | 50 |
| `--boost=S` | AW-MLFQ: move every process to queue 0 every S units (0 = off) | 200 |
| `--starve=T` | Report processes whose single wait exceeds T | 100 |
| `--gantt=K` | Show the first K Gantt slices (0 = no chart) | 40 |
| `--table` | Print the per-process table | off |
| `--csv=PREFIX` | Write results to `PREFIX_*.csv` | off |

Either `--input` or `--gen` is required. Numeric options must be whole integers; `--io` accepts
only `parallel` or `serial`, and negative intervals are rejected.

## Workload format

One process per line, `#` starts a comment:

```
# pid arrival priority cpu io cpu ... cpu
1 0 3 8 4 6
2 1 1 2 6 2 6 2
```

Bursts alternate CPU and I/O and must start and end with CPU. Lower priority number = higher priority.

| File | Contents |
|---|---|
| `demo.txt` | 5 processes, small enough to check by hand |
| `w1_cpu.txt` | CPU-bound batch (20 processes, seed 1) |
| `w2_io.txt` | Interactive / I/O-bound (20, seed 2) |
| `w3_mixed.txt` | Mixed interactive and CPU-bound (30, seed 3) |
| `w4_stress.txt` | 120 processes arriving in bursts (seed 4) |
| `w5_phase.txt` | Processes that change behavior mid-run (20, seed 5) |

## Layout

```
include/   sim.h (types, engine, policy interface), workload.h, report.h
src/       engine.c        event queue, process states, CPU and I/O, context switches
           sched_basic.c   FCFS, SRTF, RR, PRIO
           sched_awmlfq.c  AW-MLFQ
           workload.c      file parser, validation, seeded generator
           metrics.c       metrics and invariant checks
           report.c        ASCII Gantt, tables, CSV export
           main.c          command line
tests/     test_sched.c    hand-checked cases, bad input, invariant sweep
scripts/   seeds.sh        multi-seed runs: mean, standard deviation, AW-MLFQ win counts
workloads/ input files
results/   CSV output
docs/      report screenshots
```

## Model rules

- Events at the same time are handled in this order: I/O done, arrival, CPU burst done,
  quantum expiry, context switch done, boost. Ties within a type go to the lower PID.
  Scheduling decisions are made once, after all events at that time.
- A preempted process's pending CPU events are invalidated with a per-process version number.
- A context switch costs `--cs` time units and is charged whenever the dispatched process
  differs from the last one that ran. The switch cannot be interrupted; arrivals during it
  wait in the ready queue, and preemption is checked when it finishes.
- I/O: independent by default (each process's I/O runs on its own); `--io=serial` uses
  one FIFO device.
- Waiting time = time in the ready state (includes the switch-in time).
- Boost while a process is running: it moves to queue 0 but finishes the quantum it already started.
