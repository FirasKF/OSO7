#!/usr/bin/env python3
"""Experiment runner for the OS07 scheduling simulator.

Runs ./sched many times (every policy, every workload type, many seeds, and
parameter sweeps), then writes per-run CSVs and mean / standard deviation
summaries to results/. Only the Python standard library is needed.

Usage:
    python3 scripts/experiments.py compare  [--seeds 1-10]   all policies x all workload types
    python3 scripts/experiments.py sweep    [--seeds 1-10]   AW-MLFQ parameter studies
    python3 scripts/experiments.py ablation [--seeds 1-10]   AW-MLFQ features on/off
    python3 scripts/experiments.py stress   [--seeds 1-10]   repeated stress runs, starvation
    python3 scripts/experiments.py all      [--seeds 1-10]   everything above

Every run is deterministic: the same seed gives the same workload on any OS.
A run that fails one of the simulator's invariant checks stops the script.
"""
import argparse
import csv
import math
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RESULTS = os.path.join(ROOT, "results")
POLICIES = ["FCFS", "SRTF", "RR", "PRIO", "AWMLFQ"]
# Workload types with the number of processes used for each (stress = 120, as W4).
TYPES = [("cpu", 30), ("io", 30), ("mixed", 30), ("stress", 120), ("phase", 30)]
METRICS = ["avg_wait", "avg_tat", "avg_resp", "max_wait", "util", "throughput",
           "switches", "starved", "jain", "jain_w", "switch_time",
           "max_total_wait", "max_tat", "max_resp"]


def sched_path():
    """Path of the built simulator (sched or sched.exe)."""
    for name in ("sched", "sched.exe"):
        p = os.path.join(ROOT, name)
        if os.path.isfile(p):
            return p
    sys.exit("error: ./sched not found, run `make` first")


def run(gen, n, seed, algo="ALL", extra=()):
    """Runs the simulator once and returns {policy: {metric: value}}."""
    cmd = [sched_path(), f"--algo={algo}", f"--gen={gen}", f"--n={n}", f"--seed={seed}",
           "--format=csv", *extra]
    out = subprocess.run(cmd, capture_output=True, text=True)
    if out.returncode != 0:
        sys.exit(f"error: {' '.join(cmd)} failed:\n{out.stderr}")
    rows = list(csv.DictReader(out.stdout.splitlines()))
    res = {}
    for r in rows:
        if r["checks_ok"] != "1":
            sys.exit(f"error: invariant check failed: {' '.join(cmd)}")
        res[r["policy"]] = {k: float(r[k]) for k in METRICS}
    return res


def mean_sd(xs):
    """Mean and sample standard deviation."""
    m = sum(xs) / len(xs)
    sd = math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1)) if len(xs) > 1 else 0.0
    return m, sd


def seeds_arg(text):
    """'1-10' or '1,2,5' -> list of ints."""
    if "-" in text:
        a, b = text.split("-")
        return list(range(int(a), int(b) + 1))
    return [int(x) for x in text.split(",")]


def write_csv(name, header, rows):
    os.makedirs(RESULTS, exist_ok=True)
    path = os.path.join(RESULTS, name)
    with open(path, "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        w.writerows(rows)
    print(f"  wrote {os.path.relpath(path, ROOT)}")


def summarize(runs, keys):
    """runs: list of (key tuple, seed, policy, metrics). Returns summary rows
    (key..., policy, metric_mean, metric_sd, ...)."""
    groups = {}
    for key, _seed, pol, m in runs:
        groups.setdefault((key, pol), []).append(m)
    rows = []
    for (key, pol), ms in groups.items():
        row = [*key, pol, len(ms)]
        for k in METRICS:
            mu, sd = mean_sd([m[k] for m in ms])
            row += [round(mu, 3), round(sd, 3)]
        rows.append(row)
    header = [*keys, "policy", "runs"] + [f"{k}_{s}" for k in METRICS for s in ("mean", "sd")]
    return header, rows


def runs_csv(name, keys, runs):
    rows = [[*key, seed, pol] + [m[k] for k in METRICS] for key, seed, pol, m in runs]
    write_csv(name, [*keys, "seed", "policy"] + METRICS, rows)


# ---------------------------------------------------------------- experiments

def compare(seeds):
    """All five policies on all five workload types, default settings."""
    print(f"compare: {len(TYPES)} workload types x {len(seeds)} seeds x 5 policies")
    runs = []
    for gen, n in TYPES:
        for seed in seeds:
            for pol, m in run(gen, n, seed).items():
                runs.append(((gen,), seed, pol, m))
    runs_csv("compare_runs.csv", ["workload"], runs)
    header, rows = summarize(runs, ["workload"])
    write_csv("compare_summary.csv", header, rows)

    # Win counts: seeds where AW-MLFQ is strictly lower than each baseline.
    wins = []
    for gen, _n in TYPES:
        by = {(s, p): m for (g,), s, p, m in runs if g == gen}
        for base in POLICIES[:-1]:
            for k in ("avg_wait", "avg_tat", "avg_resp", "max_wait"):
                w = sum(by[(s, "AWMLFQ")][k] < by[(s, base)][k] for s in seeds)
                wins.append([gen, base, k, w, len(seeds)])
    write_csv("compare_wins.csv", ["workload", "baseline", "metric", "awmlfq_wins", "seeds"], wins)

    print("\n  mean avg wait / avg turnaround / avg response (time units)")
    for gen, _n in TYPES:
        line = "  " + f"{gen:7s}"
        for pol in POLICIES:
            r = next(r for r in rows if r[0] == gen and r[1] == pol)
            line += f"  {pol}: {r[3]:.0f}/{r[5]:.0f}/{r[7]:.1f}"
        print(line)


# Each study varies one AW-MLFQ parameter and keeps the others at their defaults.
SWEEPS = {
    "queues": [("2", ["--queues=4,16"]), ("3", ["--queues=4,8,16"]),
               ("4", ["--queues=4,8,16,32"]), ("5", ["--queues=4,8,16,32,64"])],
    "base_quantum": [(str(q), [f"--queues={q},{2*q},{4*q}"]) for q in (2, 4, 6, 8, 12)],
    "aging": [(str(a), [f"--aging={a}"]) for a in (0, 25, 50, 100, 200, 400)],
    "boost": [(str(b), [f"--boost={b}"]) for b in (0, 100, 200, 400, 800)],
    "alpha": [(str(a), [f"--alpha={a}"]) for a in (0.2, 0.35, 0.5, 0.65, 0.8)],
    "pct": [(str(p), [f"--pct={p}"]) for p in (50, 70, 80, 90, 100)],
}
SWEEP_TYPES = [("mixed", 30), ("stress", 120), ("phase", 30)]


def sweep(seeds):
    """One-at-a-time parameter studies for AW-MLFQ, plus context-switch cost
    for every policy (it affects all of them)."""
    for name, values in SWEEPS.items():
        print(f"sweep {name}: {len(values)} values x {len(SWEEP_TYPES)} workloads x {len(seeds)} seeds")
        runs = []
        for label, extra in values:
            for gen, n in SWEEP_TYPES:
                for seed in seeds:
                    m = run(gen, n, seed, "AWMLFQ", extra)["AWMLFQ"]
                    runs.append(((label, gen), seed, "AWMLFQ", m))
        header, rows = summarize(runs, [name, "workload"])
        write_csv(f"sweep_{name}.csv", header, rows)

    print(f"sweep cs: all policies x {len(SWEEP_TYPES)} workloads x {len(seeds)} seeds")
    runs = []
    for cs in (0, 1, 2, 5):
        for gen, n in SWEEP_TYPES:
            for seed in seeds:
                for pol, m in run(gen, n, seed, "ALL", [f"--cs={cs}"]).items():
                    runs.append(((str(cs), gen), seed, pol, m))
    header, rows = summarize(runs, ["cs", "workload"])
    write_csv("sweep_cs.csv", header, rows)


ABLATION = [
    ("fixed (Phase 2)", ["--adapt=off", "--allot=off"]),
    ("+adaptive", ["--adapt=on", "--allot=off"]),
    ("+allotment", ["--adapt=off", "--allot=on"]),
    ("full", ["--adapt=on", "--allot=on"]),
    ("full, no aging/boost", ["--aging=0", "--boost=0"]),
]


def ablation(seeds):
    """Turns the AW-MLFQ features on one at a time to see what each adds."""
    print(f"ablation: {len(ABLATION)} variants x {len(TYPES)} workloads x {len(seeds)} seeds")
    runs = []
    for label, extra in ABLATION:
        for gen, n in TYPES:
            for seed in seeds:
                m = run(gen, n, seed, "AWMLFQ", extra)["AWMLFQ"]
                runs.append(((label, gen), seed, "AWMLFQ", m))
    runs_csv("ablation_runs.csv", ["variant", "workload"], runs)
    header, rows = summarize(runs, ["variant", "workload"])
    write_csv("ablation_summary.csv", header, rows)


def stress(seeds):
    """Repeated stress runs (instructor feedback item 6): every policy on the
    stress workload at several sizes, to check that waits stay bounded."""
    print(f"stress: sizes 60/120/240 x {len(seeds)} seeds x 5 policies")
    runs = []
    for n in (60, 120, 240):
        for seed in seeds:
            for pol, m in run("stress", n, seed).items():
                runs.append(((str(n),), seed, pol, m))
    runs_csv("stress_runs.csv", ["n"], runs)
    header, rows = summarize(runs, ["n"])
    write_csv("stress_summary.csv", header, rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["compare", "sweep", "ablation", "stress", "all"])
    ap.add_argument("--seeds", default="1-10", type=seeds_arg, help="e.g. 1-10 or 1,2,3 (default 1-10)")
    a = ap.parse_args()
    jobs = {"compare": compare, "sweep": sweep, "ablation": ablation, "stress": stress}
    for name in (jobs if a.what == "all" else [a.what]):
        jobs[name](a.seeds)


if __name__ == "__main__":
    main()
