#!/usr/bin/env python3
"""Draws the report figures from the simulator's CSV output.

    python3 scripts/charts.py            draws every figure it has data for
    python3 scripts/charts.py gantt      only the Gantt charts (runs ./sched itself)

Inputs: results/*.csv written by scripts/experiments.py, plus Gantt and
quantum traces produced here by running ./sched --csv on the sample
workloads. Output: results/figures/*.png. Needs matplotlib.
"""
import csv
import os
import subprocess
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Patch  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RESULTS = os.path.join(ROOT, "results")
FIG = os.path.join(RESULTS, "figures")
TMP = os.path.join(RESULTS, "trace")

POLICIES = ["FCFS", "SRTF", "RR", "PRIO", "AWMLFQ"]
LABEL = {"FCFS": "FCFS", "SRTF": "SRTF", "RR": "RR (q=4)", "PRIO": "PRIO", "AWMLFQ": "AW-MLFQ"}
# Fixed categorical order (validated palette, light mode). Color follows the
# entity: a policy, process or queue always gets the same slot.
SLOTS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"]
PCOLOR = dict(zip(POLICIES, SLOTS))
TEXT, MUTED, GRID = "#191919", "#666666", "#e6e6e6"
WORKLOADS = ["cpu", "io", "mixed", "stress", "phase"]
WNAME = {"cpu": "W1 CPU-bound", "io": "W2 I/O-bound", "mixed": "W3 mixed",
         "stress": "W4 stress", "phase": "W5 phase change"}

plt.rcParams.update({
    "font.size": 9, "axes.titlesize": 10, "axes.labelsize": 9,
    "axes.edgecolor": MUTED, "axes.labelcolor": TEXT, "xtick.color": MUTED, "ytick.color": MUTED,
    "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "axes.axisbelow": True,
    "grid.color": GRID, "grid.linewidth": 0.8, "legend.frameon": False, "figure.dpi": 100,
})


def read(name):
    path = os.path.join(RESULTS, name)
    if not os.path.exists(path):
        print(f"  skip: {name} not found (run scripts/experiments.py first)")
        return None
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def save(fig, name):
    os.makedirs(FIG, exist_ok=True)
    path = os.path.join(FIG, name)
    fig.savefig(path, dpi=200, bbox_inches="tight", facecolor="white")
    plt.close(fig)
    print(f"  wrote {os.path.relpath(path, ROOT)}")


def sched(*args):
    exe = next((os.path.join(ROOT, n) for n in ("sched", "sched.exe") if os.path.isfile(os.path.join(ROOT, n))), None)
    if not exe:
        sys.exit("error: ./sched not found, run make first")
    subprocess.run([exe, *args], check=True, capture_output=True)


# ---------------------------------------------------------------- Gantt charts

def gantt_lanes(lanes, title, name, names):
    """One lane per run (label, CSV prefix, policy): the CPU timeline as a thick
    bar, and under it one thin row per process with its I/O periods, which may
    overlap. Each process has the same color in both."""
    pids = sorted(names)
    pcol = {pid: SLOTS[i % len(SLOTS)] for i, pid in enumerate(pids)}
    io_h = 0.36 / len(pids)
    fig, ax = plt.subplots(figsize=(9, 0.95 * len(lanes) + 1.2))
    end = 0
    for row, (label, prefix, pol) in enumerate(lanes):
        y = len(lanes) - 1 - row
        with open(f"{prefix}_{pol}_gantt.csv", newline="") as f:
            for s in csv.DictReader(f):
                a, b, pid = int(s["start"]), int(s["end"]), int(s["pid"])
                end = max(end, b)
                if pid == -1:
                    continue                                   # idle: left empty
                color = "#d9d9d9" if pid == -2 else pcol[pid]  # -2 = context switch
                ax.barh(y + 0.2, b - a, left=a, height=0.4, color=color, edgecolor="white", linewidth=0.6)
                if pid > 0 and b - a >= 3:
                    ax.text((a + b) / 2, y + 0.2, f"P{pid}", ha="center", va="center", fontsize=7, color="white",
                            fontweight="bold")
        with open(f"{prefix}_{pol}_io.csv", newline="") as f:
            for s in csv.DictReader(f):
                a, b, k = int(s["start"]), int(s["end"]), pids.index(int(s["pid"]))
                ax.barh(y - 0.06 - (k + 0.5) * io_h, b - a, left=a, height=io_h * 0.7, color=pcol[pids[k]])
        ax.text(-0.012, y + 0.2, "CPU", transform=ax.get_yaxis_transform(), ha="right", va="center", fontsize=7, color=MUTED)
        ax.text(-0.012, y - 0.24, "I/O", transform=ax.get_yaxis_transform(), ha="right", va="center", fontsize=7, color=MUTED)
    ax.set_yticks([y for y in range(len(lanes))])
    ax.set_yticklabels([label for label, _, _ in reversed(lanes)])
    ax.tick_params(axis="y", pad=24, length=0)
    ax.set_ylim(-0.55, len(lanes) - 0.5)
    ax.set_xlim(0, end)
    ax.set_xlabel("Simulated time (time units)")
    ax.grid(axis="y", visible=False)
    ax.set_title(title, loc="left", color=TEXT)
    handles = [Patch(color=pcol[p], label=names[p]) for p in pids] + [Patch(color="#d9d9d9", label="context switch")]
    fig.legend(handles=handles, ncol=len(handles), loc="upper center", bbox_to_anchor=(0.5, 0), fontsize=8)
    save(fig, name)


def gantt():
    os.makedirs(TMP, exist_ok=True)
    demo = os.path.join(TMP, "demo")
    sched("--algo=ALL", "--input=workloads/demo.txt", f"--csv={demo}")
    gantt_lanes([(LABEL[p], demo, p) for p in POLICIES],
                "Demo workload (5 processes, cs = 1): CPU and I/O under each policy", "gantt_demo.png",
                {pid: f"P{pid}" for pid in range(1, 6)})

    off, on = os.path.join(TMP, "game_off"), os.path.join(TMP, "game_on")
    sched("--algo=AWMLFQ", "--input=workloads/gaming.txt", "--allot=off", f"--csv={off}")
    sched("--algo=AWMLFQ", "--input=workloads/gaming.txt", "--allot=on", f"--csv={on}")
    rr = os.path.join(TMP, "game_rr")
    sched("--algo=RR", "--input=workloads/gaming.txt", f"--csv={rr}")
    gantt_lanes([("AW-MLFQ, allotment off", off, "AWMLFQ"), ("AW-MLFQ, allotment on", on, "AWMLFQ"),
                 ("RR (q=4)", rr, "RR")],
                "Gaming test: P1 blocks for 1 unit after every 3 units of CPU", "gantt_gaming.png",
                {1: "P1 (gamer)", 2: "P2 (CPU-bound)", 3: "P3 (interactive)"})


def starvation():
    """One long job (P1) against a sustained stream of short jobs: when does P1 run?"""
    os.makedirs(TMP, exist_ok=True)
    prefix = os.path.join(TMP, "starvation")
    sched("--algo=ALL", "--cs=0", "--input=workloads/starvation.txt", f"--csv={prefix}")
    pols = ["SRTF", "PRIO", "AWMLFQ"]
    fig, ax = plt.subplots(figsize=(9, 2.6))
    end = 0
    for row, pol in enumerate(pols):
        y = len(pols) - 1 - row
        with open(f"{prefix}_{pol}_gantt.csv", newline="") as f:
            for s in csv.DictReader(f):
                a, b, pid = int(s["start"]), int(s["end"]), int(s["pid"])
                end = max(end, b)
                ax.barh(y, b - a, left=a, height=0.6, color=SLOTS[0] if pid == 1 else "#f9cdb3")
    ax.axvline(300, color=MUTED, linewidth=0.8, linestyle="--")
    ax.text(301, len(pols) - 0.55, "short jobs end", fontsize=7.5, color=MUTED, va="bottom")
    ax.set_yticks(range(len(pols)))
    ax.set_yticklabels([LABEL[p] for p in reversed(pols)])
    ax.set_xlim(0, end)
    ax.set_xlabel("Simulated time (time units)")
    ax.grid(visible=False)
    handles = [Patch(color=SLOTS[0], label="P1 (long job)"), Patch(color="#f9cdb3", label="short jobs")]
    ax.legend(handles=handles, ncol=2, loc="upper left", bbox_to_anchor=(0, -0.28), fontsize=8)
    save(fig, "gantt_starvation.png")


def quanta():
    """Adaptive quantum of each queue over time (W1 CPU-bound and W3 mixed)."""
    os.makedirs(TMP, exist_ok=True)
    fig, axes = plt.subplots(1, 2, figsize=(9, 2.8), sharey=True)
    for ax, (wl, title) in zip(axes, [("w1_cpu", "W1 CPU-bound"), ("w3_mixed", "W3 mixed")]):
        prefix = os.path.join(TMP, wl)
        sched("--algo=AWMLFQ", f"--input=workloads/{wl}.txt", f"--csv={prefix}")
        with open(f"{prefix}_AWMLFQ_quanta.csv", newline="") as f:
            rows = [(int(r["time"]), int(r["queue"]), int(r["quantum"])) for r in csv.DictReader(f)]
        with open(f"{prefix}_AWMLFQ_gantt.csv", newline="") as f:
            end = max(int(r["end"]) for r in csv.DictReader(f))
        for qi in sorted({q for _, q, _ in rows}):
            pts = [(t, v) for t, q, v in rows if q == qi]
            xs = [t for t, _ in pts] + [end]
            ys = [v for _, v in pts] + [pts[-1][1]]
            ax.step(xs, ys, where="post", color=SLOTS[qi], linewidth=2, label=f"queue {qi}")
            ax.text(end, ys[-1], f" Q{qi}", va="center", fontsize=8, color=TEXT)
        ax.set_title(title, loc="left", color=TEXT)
        ax.set_xlabel("Simulated time (time units)")
        ax.set_xlim(0, end)
    axes[0].set_ylabel("Quantum (time units)")
    axes[0].legend(loc="upper left", bbox_to_anchor=(0, -0.25), ncol=3)
    save(fig, "quanta_trace.png")


# ---------------------------------------------------------------- comparisons

def compare():
    rows = read("compare_summary.csv")
    if not rows:
        return
    for metric, label, name in [("avg_wait", "Average waiting time", "compare_wait.png"),
                                ("avg_tat", "Average turnaround time", "compare_turnaround.png"),
                                ("avg_resp", "Average response time", "compare_response.png"),
                                ("max_wait", "Longest single wait (starvation indicator)", "compare_maxwait.png")]:
        fig, grid = plt.subplots(2, 3, figsize=(7.2, 4.4))
        axes = grid.flat
        axes[5].set_visible(False)                             # five workloads
        for ax, wl in zip(axes, WORKLOADS):
            vals = {r["policy"]: r for r in rows if r["workload"] == wl}
            xs = range(len(POLICIES))
            means = [float(vals[p][f"{metric}_mean"]) for p in POLICIES]
            sds = [float(vals[p][f"{metric}_sd"]) for p in POLICIES]
            ax.bar(xs, means, yerr=sds, width=0.72, color=[PCOLOR[p] for p in POLICIES], edgecolor="white",
                   linewidth=1, error_kw={"elinewidth": 0.8, "capsize": 2, "ecolor": MUTED})
            ax.set_xticks(list(xs))
            ax.set_xticklabels(["FCFS", "SRTF", "RR", "PRIO", "AW"], fontsize=7.5)
            ax.set_title(WNAME[wl], fontsize=9, loc="left", color=TEXT)
            ax.grid(axis="x", visible=False)
        for ax in grid[:, 0]:
            ax.set_ylabel("Time units")
        fig.suptitle(f"{label}, mean ± SD over 10 seeds", x=0.01, ha="left", fontsize=10, color=TEXT)
        fig.tight_layout()
        save(fig, name)


def ablation():
    rows = read("ablation_summary.csv")
    if not rows:
        return
    variants = ["fixed (Phase 2)", "+adaptive", "+allotment", "full", "full, no aging/boost"]
    fig, axes = plt.subplots(1, 3, figsize=(11, 2.9), sharey=False)
    for ax, (metric, title) in zip(axes, [("avg_wait", "Average waiting"), ("avg_resp", "Average response"),
                                          ("max_wait", "Longest single wait")]):
        width = 0.16
        for vi, v in enumerate(variants):
            ys = []
            for wl in WORKLOADS:
                base = next(float(r[f"{metric}_mean"]) for r in rows if r["variant"] == variants[0] and r["workload"] == wl)
                val = next(float(r[f"{metric}_mean"]) for r in rows if r["variant"] == v and r["workload"] == wl)
                ys.append(100 * val / base if base else 100)
            ax.bar([i + (vi - 2) * width for i in range(len(WORKLOADS))], ys, width=width * 0.92,
                   color=SLOTS[vi], label=v)
        ax.axhline(100, color=MUTED, linewidth=0.8)
        ax.set_xticks(range(len(WORKLOADS)))
        ax.set_xticklabels(["W1", "W2", "W3", "W4", "W5"])
        ax.set_title(title, loc="left", color=TEXT)
        ax.grid(axis="x", visible=False)
    axes[0].set_ylabel("% of Phase 2 AW-MLFQ (100 = same)")
    axes[0].legend(loc="upper left", bbox_to_anchor=(0, -0.12), ncol=5, fontsize=8)
    save(fig, "ablation.png")


def sweeps():
    studies = [("queues", "Number of queues"), ("base_quantum", "Top-queue base quantum"),
               ("aging", "Aging interval (0 = off)"), ("boost", "Boost interval (0 = off)"),
               ("alpha", "EWMA alpha"), ("pct", "Adaptive quantum percentile")]
    wls = ["mixed", "stress", "phase"]
    for key, xlabel in studies:
        rows = read(f"sweep_{key}.csv")
        if not rows:
            continue
        xs_all = []
        for r in rows:
            if r[key] not in xs_all:
                xs_all.append(r[key])
        fig, axes = plt.subplots(1, 3, figsize=(10, 2.6))
        for ax, (metric, title) in zip(axes, [("avg_wait", "Average waiting"), ("avg_resp", "Average response"),
                                              ("max_wait", "Longest single wait")]):
            for i, wl in enumerate(wls):
                ys = [float(next(r for r in rows if r[key] == x and r["workload"] == wl)[f"{metric}_mean"]) for x in xs_all]
                ax.plot(range(len(xs_all)), ys, marker="o", markersize=4, linewidth=2, color=SLOTS[i], label=WNAME[wl])
            ax.set_xticks(range(len(xs_all)))
            ax.set_xticklabels(xs_all)
            ax.set_xlabel(xlabel)
            ax.set_yscale("log")
            ax.set_title(title, loc="left", color=TEXT)
        axes[0].set_ylabel("Time units (log scale)")
        axes[0].legend(loc="upper left", bbox_to_anchor=(0, -0.3), ncol=3)
        save(fig, f"sweep_{key}.png")

    rows = read("sweep_cs.csv")
    if rows:
        fig, axes = plt.subplots(1, 2, figsize=(9, 2.8))
        for ax, (metric, title) in zip(axes, [("avg_wait", "Average waiting, W3 mixed"),
                                              ("switch_time", "Time lost to context switches, W3 mixed")]):
            css = sorted({int(r["cs"]) for r in rows})
            for p in POLICIES:
                ys = [float(next(r for r in rows if int(r["cs"]) == c and r["workload"] == "mixed"
                                 and r["policy"] == p)[f"{metric}_mean"]) for c in css]
                ax.plot(css, ys, marker="o", markersize=4, linewidth=2, color=PCOLOR[p], label=LABEL[p])
            ax.set_xticks(css)
            ax.set_xlabel("Context-switch cost (time units)")
            ax.set_title(title, loc="left", color=TEXT)
        axes[0].set_ylabel("Time units")
        axes[0].legend(loc="upper left", bbox_to_anchor=(0, -0.25), ncol=5)
        save(fig, "sweep_cs.png")


def stress():
    rows = read("stress_summary.csv")
    if not rows:
        return
    ns = sorted({int(r["n"]) for r in rows})
    fig, axes = plt.subplots(1, 2, figsize=(9, 2.8))
    for ax, (metric, title) in zip(axes, [("max_wait", "Longest single wait"), ("starved", "Processes waiting > 100 at once")]):
        for p in POLICIES:
            ys = [float(next(r for r in rows if int(r["n"]) == n and r["policy"] == p)[f"{metric}_mean"]) for n in ns]
            ax.plot(ns, ys, marker="o", markersize=4, linewidth=2, color=PCOLOR[p], label=LABEL[p])
        ax.set_xticks(ns)
        ax.set_xlabel("Processes in the stress workload")
        ax.set_title(title, loc="left", color=TEXT)
    axes[0].set_ylabel("Time units")
    axes[1].set_ylabel("Processes")
    axes[0].legend(loc="upper left", bbox_to_anchor=(0, -0.25), ncol=5)
    save(fig, "stress.png")


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    jobs = {"gantt": [gantt, starvation, quanta], "compare": [compare], "ablation": [ablation], "sweeps": [sweeps],
            "stress": [stress]}
    for name, fns in jobs.items():
        if what in ("all", name):
            for fn in fns:
                fn()


if __name__ == "__main__":
    main()
