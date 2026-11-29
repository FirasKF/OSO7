// Builds report/OS07_Final_Report.docx (sections 3.1 to 3.14 of the
// final submission guideline).
// Run from the repository root:  node report/build_report.js
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType,
  AlignmentType, HeadingLevel, BorderStyle, ShadingType, LevelFormat, Footer, Header,
  PageNumber, PageBreak, TabStopType, VerticalAlign,
} = require("docx");

const ROOT = path.join(__dirname, "..");
const FONT = "Calibri";
const MONO = "Consolas";
const TEXT_W = 9026;               // A4 width minus 1 inch margins, in DXA
const INK = "1F2933", MUTED = "5F6670", RULE = "B8C0CA", HEAD_FILL = "E8EEF6";

// ---------------------------------------------------------------- helpers

// Inline markup: **bold**, *italic*, `code`.
function runs(text, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|_\{[^}]+\})/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), ...base }));
    const t = m[0];
    if (t.startsWith("_{")) out.push(new TextRun({ text: t.slice(2, -1), subScript: true, ...base }));
    else if (t.startsWith("**")) out.push(new TextRun({ text: t.slice(2, -2), ...base, bold: true }));
    else if (t.startsWith("`")) out.push(new TextRun({ text: t.slice(1, -1), font: MONO, size: (base.size || 22) - 2, ...base, ...{ font: MONO } }));
    else out.push(new TextRun({ text: t.slice(1, -1), italics: true, ...base }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), ...base }));
  return out;
}

const body = [];
const P = (t, o = {}) => body.push(new Paragraph({ children: runs(t, o.run), spacing: { after: 120, line: 276 }, alignment: o.center ? AlignmentType.CENTER : AlignmentType.JUSTIFIED, ...o.para }));
const H1 = (t) => body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(t)] }));
const H2 = (t) => body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] }));
const H3 = (t) => body.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t)] }));
const BUL = (t, lvl = 0) => body.push(new Paragraph({ numbering: { reference: "bullets", level: lvl }, children: runs(t), spacing: { after: 60, line: 264 } }));
let numInst = 0;
const NUMS = (items) => { numInst++; items.forEach((t) => body.push(new Paragraph({ numbering: { reference: "numbers", level: 0, instance: numInst }, children: runs(t), spacing: { after: 60, line: 264 } }))); };
const PAGEBREAK = () => body.push(new Paragraph({ children: [new PageBreak()] }));

function CODE(lines, size = 18) {
  lines.forEach((l, i) => body.push(new Paragraph({
    children: [new TextRun({ text: l.length ? l : " ", font: MONO, size, color: INK })],
    shading: { type: ShadingType.CLEAR, fill: "F4F6F8", color: "auto" },
    spacing: { before: i === 0 ? 80 : 0, after: i === lines.length - 1 ? 160 : 0, line: 240 },
    indent: { left: 200, right: 200 },
    keepLines: true, keepNext: i < lines.length - 1,
  })));
}

let figNo = 0, tabNo = 0;
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
function FIG(file, caption, widthPx = 600) {
  figNo++;
  const { w, h } = pngSize(file);
  const height = Math.round(widthPx * h / w);
  body.push(new Paragraph({
    alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 60 },
    children: [new ImageRun({ type: "png", data: fs.readFileSync(file), transformation: { width: widthPx, height },
      altText: { title: `Figure ${figNo}`, description: caption, name: `figure${figNo}` } })],
  }));
  body.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 },
    children: [new TextRun({ text: `Figure ${figNo}. `, bold: true, size: 20 }), ...runs(caption, { size: 20, color: MUTED })] }));
  return figNo;
}

const border = { style: BorderStyle.SINGLE, size: 4, color: RULE };
const borders = { top: border, bottom: border, left: border, right: border };
// TABLE(caption, [header...], [[row...]...], [relative widths])
function TABLE(caption, header, rows, rel, opts = {}) {
  tabNo++;
  body.push(new Paragraph({ keepNext: true, spacing: { before: 160, after: 80 },
    children: [new TextRun({ text: `Table ${tabNo}. `, bold: true, size: 20 }), ...runs(caption, { size: 20, color: MUTED })] }));
  const total = rel.reduce((a, b) => a + b, 0);
  const widths = rel.map((r) => Math.floor(TEXT_W * r / total));
  widths[widths.length - 1] += TEXT_W - widths.reduce((a, b) => a + b, 0);
  const cell = (t, i, head) => new TableCell({
    borders, width: { size: widths[i], type: WidthType.DXA },
    shading: head ? { fill: HEAD_FILL, type: ShadingType.CLEAR, color: "auto" } : undefined,
    margins: { top: 50, bottom: 50, left: 90, right: 90 }, verticalAlign: VerticalAlign.TOP,
    children: String(t).split("\n").map((line) => new Paragraph({ spacing: { after: 20, line: 240 },
      children: runs(line, { size: opts.size || 19, bold: head || undefined }) })),
  });
  body.push(new Table({
    width: { size: TEXT_W, type: WidthType.DXA }, columnWidths: widths,
    rows: [new TableRow({ tableHeader: true, cantSplit: true, children: header.map((h, i) => cell(h, i, true)) }),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, i, false)) }))],
  }));
  body.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
  return tabNo;
}

const F = (name) => path.join(__dirname, "figures", name);

// ---------------------------------------------------------------- title page

const title = [];
title.push(new Paragraph({ spacing: { before: 1400, after: 200 }, alignment: AlignmentType.CENTER,
  children: [new TextRun({ text: "Advanced CPU Scheduling Simulator:", bold: true, size: 44, color: INK })] }));
title.push(new Paragraph({ spacing: { after: 360 }, alignment: AlignmentType.CENTER,
  children: [new TextRun({ text: "Adaptive, Fair and Workload-Aware Scheduling with AW-MLFQ", bold: true, size: 34, color: INK })] }));
title.push(new Paragraph({ spacing: { after: 80 }, alignment: AlignmentType.CENTER,
  children: [new TextRun({ text: "Final Project Report", size: 26, color: MUTED })] }));
title.push(new Paragraph({ spacing: { after: 80 }, alignment: AlignmentType.CENTER,
  children: [new TextRun({ text: "ICS 433 Operating Systems Lab, Section 53", size: 26 })] }));
title.push(new Paragraph({ spacing: { after: 80 }, alignment: AlignmentType.CENTER,
  children: [new TextRun({ text: "King Fahd University of Petroleum and Minerals", size: 26 })] }));
title.push(new Paragraph({ spacing: { after: 600 }, alignment: AlignmentType.CENTER,
  children: [new TextRun({ text: "Team OS07, Term 261, December 2026", size: 26, color: MUTED })] }));
{
  const team = [["Mohammed Alshammasi", "202279720", "Team leader: simulation engine and integration"],
    ["Firas Almashama", "202263160", "AW-MLFQ scheduler, adaptive quantum, parameter tuning"],
    ["Muhannad AlMelaifi", "202253960", "Baseline schedulers and testing"],
    ["Mujtaba Alwosaibei", "202263280", "Workloads, metrics, charts, experiment runner"]];
  const w = [2700, 1500, 4826];
  const c = (t, i, head) => new TableCell({ borders, width: { size: w[i], type: WidthType.DXA },
    shading: head ? { fill: HEAD_FILL, type: ShadingType.CLEAR, color: "auto" } : undefined,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    children: [new Paragraph({ children: [new TextRun({ text: t, bold: head, size: 22 })] })] });
  title.push(new Table({ width: { size: TEXT_W, type: WidthType.DXA }, columnWidths: w,
    rows: [new TableRow({ children: ["Team member", "KFUPM ID", "Main responsibility"].map((t, i) => c(t, i, true)) }),
      ...team.map((r) => new TableRow({ children: r.map((t, i) => c(t, i, false)) }))] }));
}
title.push(new Paragraph({ spacing: { before: 600 }, alignment: AlignmentType.CENTER,
  children: [new TextRun({ text: "Source code: OS07-scheduler.zip (C99, builds with gcc and make)", size: 20, color: MUTED })] }));

// ---------------------------------------------------------------- abstract

H1("Abstract");
P("No single CPU scheduling policy suits every workload. We built a discrete-event simulator of one CPU in C99, with blocking I/O, preemption and context-switch cost, and used it to compare FCFS, SRTF, Round Robin and preemptive priority with our own scheduler, the Adaptive Workload-Aware Multilevel Feedback Queue (AW-MLFQ). AW-MLFQ combines three feedback queues, burst prediction, an adaptive quantum per queue, a rule against gaming, aging and a periodic boost. Every run is checked against eight invariants, and 193 automated checks cover the system.");
P("Over five workload types with ten seeds each, AW-MLFQ gave the lowest average response time on the CPU-bound, mixed and phase-change workloads (4.1 time units on mixed, against 15.4 for Round Robin and 36.5 for SRTF). Its average waiting time was lower than Round Robin's on every seed of every workload where the two differed, and its longest single wait on mixed was 85 units, against 719 for SRTF and 842 for priority (Round Robin: 43). SRTF keeps the lowest average waiting time on the mixed, stress and phase-change workloads, and AW-MLFQ waits longer than FCFS and PRIO on the CPU-bound, stress and phase-change workloads. The adaptive quantum lowers waiting time at the cost of response time. In a gaming test, the anti-gaming rule cut an honest job's longest wait from 52 to 20 units.");

body.push(new Paragraph({ spacing: { before: 160, after: 240 }, children: [
  new TextRun({ text: "Keywords: ", bold: true }),
  new TextRun({ text: "CPU scheduling; multilevel feedback queue; adaptive time quantum; discrete-event simulation; starvation and aging; fairness" })] }));

// ---------------------------------------------------------------- 1 introduction

H1("1. Introduction");
P("The CPU scheduler decides which ready process runs next and for how long. Its goals conflict: favoring short jobs lowers waiting time but can starve long ones, while equal time slices are responsive but add context switches. FCFS, SRTF, Round Robin (RR) and priority scheduling each serve one of these goals [1], [3]. Real systems use feedback instead: since the Compatible Time-Sharing System [4], a process that keeps using the CPU loses priority and one that blocks quickly keeps it. Solaris, Windows and Linux all build on this idea [8], [9], [10], and the multilevel feedback queue (MLFQ) is its standard form [2].");
P("This project builds a simulator that makes these trade-offs measurable, and uses it to design and evaluate our own scheduler, AW-MLFQ. All policies run on the same engine and the same inputs, so differences in the results come only from scheduling decisions. The project contributes a deterministic simulator with invariant checks on every run, the AW-MLFQ scheduler, and a reproducible evaluation over five workload types and many seeds.");

// ---------------------------------------------------------------- 2 problem

H1("2. Problem Definition and Objectives");
H2("2.1 Problem statement");
P("There is one CPU and a set of processes. Each process has an ID, an arrival time, a static priority (lower number is more important) and a sequence of alternating CPU and I/O bursts that starts and ends with CPU. Switching between processes costs *cs* time units. At each arrival, burst end or quantum end, the scheduler decides which process runs, whether to preempt, and for how long. The problem is to find a policy that responds quickly to interactive processes, finishes CPU-bound processes in reasonable time, starves no process and limits switching overhead, and to measure it fairly against the standard policies. Multiple cores, real-time deadlines, memory management and real processes are out of scope.");
H2("2.2 Objectives");
NUMS([
  "**Baselines:** implement FCFS, SRTF, RR and preemptive priority behind one interface.",
  "**AW-MLFQ:** combine feedback queues, an adaptive quantum, burst-history classification and aging in one scheduler.",
  "**No starvation:** bound every process's wait, also under a steady stream of short jobs.",
  "**Robustness:** a process must not keep top priority by blocking just before its quantum ends.",
  "**Reproducibility:** make all settings configurable and every run repeatable from a seed.",
  "**Correctness:** check invariants on every run and reject invalid input.",
  "**Honest comparison:** test several workloads and seeds, and report losses as well as wins.",
]);
H2("2.3 Evaluation metrics");
const tMet = TABLE("Metrics computed for every run (times in simulated time units).", ["Metric", "Definition"], [
  ["Waiting time", "Total time in the Ready state, including the process's own switch-in time"],
  ["Turnaround time", "Finish time minus arrival time"],
  ["Response time", "Time of first run minus arrival time"],
  ["Longest single wait", "Longest continuous stay in Ready; restarts when the process runs"],
  ["Starved processes", "Processes whose longest single wait exceeds a threshold (default 100)"],
  ["CPU utilization, throughput", "Busy time / makespan; finished processes per 100 time units"],
  ["Context switches", "Number of switches and total time spent switching"],
  ["Jain's fairness index", "(Σx_{i})² / (n·Σx_{i}²), from 1/n (worst) to 1 (equal) [5]; reported for x = CPU / turnaround and for x = CPU / (CPU + waiting), which leaves I/O time out"],
], [2.6, 6.8]);
P(`Table ${tMet} defines the metrics. For waiting, turnaround and response time, each run reports the average and the maximum over its processes.`);
H2("2.4 Hypotheses");
P("Following the proposal and its review, expected results are stated as hypotheses to test:");
NUMS([
  "**H1.** AW-MLFQ responds much faster than FCFS and SRTF on interactive and mixed workloads, close to RR.",
  "**H2.** AW-MLFQ has lower average turnaround than RR on the mixed workload.",
  "**H3.** SRTF stays best for average waiting time on CPU-bound work.",
  "**H4.** AW-MLFQ makes more context switches than FCFS.",
  "**H5.** Aging and the boost keep the longest wait bounded under overload, where fixed priority starves processes.",
  "**H6.** With the allotment rule, a gaming process loses its top-queue position and honest interactive processes are unaffected.",
]);

// ---------------------------------------------------------------- 3 background

H1("3. Background and Related Concepts");
P("**Processes and bursts.** The operating system keeps a process control block (PCB) for each process, which moves between the states New, Ready, Running, Waiting and Terminated [1]. Execution alternates CPU and I/O bursts. I/O-bound processes have short CPU bursts and CPU-bound processes long ones.");
P("**Preemption.** A preemptive scheduler can take the CPU away when a quantum ends or a more important process becomes ready. This improves response time but costs context switches, which do no useful work.");
P("**Classic algorithms [1].** FCFS runs processes in arrival order and suffers from the *convoy effect*, where short jobs wait behind a long one. SRTF runs the process with the least remaining time; it minimizes average waiting time but needs burst lengths in advance and can starve long jobs. RR gives each process a fixed quantum, and a common rule is that about 80% of bursts should fit in it. Priority scheduling can starve low priorities; the usual remedy is *aging*, raising a process's priority as it waits.");
P("**Burst prediction.** The next burst can be estimated with an exponential average of past ones, where t_{n} is the last burst and α sets how quickly older history is forgotten [1]:");
P("τ_{n+1} = α · t_{n} + (1 − α) · τ_{n}", { center: true, run: { italics: true } });
P("**Multilevel feedback queues.** An MLFQ runs the highest non-empty queue, starts new jobs at the top, demotes jobs that use up their time, and periodically boosts all jobs back to the top [2]. Its known problems are starvation, jobs that change behavior, and *gaming*: a job that blocks just before its quantum ends is never demoted. The fix in [2] counts CPU time across bursts; our allotment rule (Section 4.D) refines it.");
P("**Discrete-event simulation** jumps the clock from one event to the next instead of ticking [6]. Events at the same time need a fixed order, and events that are no longer valid must be skipped.");

// ---------------------------------------------------------------- 4 design

H1("4. Methodology and System Design");
H2("4.A Overall system architecture");
const fArch = FIG(F("architecture.png"), "System architecture. Blue boxes are the C modules of the simulator, pink is our scheduler, green is the Python experiment layer and yellow marks outputs.");
P(`Figure ${fArch} shows the components. One engine runs every scheduler through one policy interface, so schedulers differ only in their decisions.`);
BUL("**Front end** reads and validates options, loads or generates the workload and runs the policies.");
BUL("**Workload module** turns a text file or a seed into a list of processes, and rejects invalid input.");
BUL("**Simulation engine** owns the clock, events, process states, CPU, I/O and Gantt timeline. It never decides who runs; it asks the policy.");
BUL("**Policy interface and policies** decide which ready process runs, whether it preempts, and for how long. FCFS, SRTF, RR and PRIO are the baselines and AW-MLFQ is our scheduler.");
BUL("**Metrics** computes the metrics of a finished run and verifies it with eight invariant checks.");
BUL("**Report** prints Gantt charts with I/O periods and tables, and exports CSV.");
BUL("**Experiment layer (Python)** runs the simulator many times and draws the charts.");

H2("4.B System workflow");
const fFlow = FIG(F("workflow.png"), "Workflow of one program run (left) and of the event loop inside one simulation (right).", 520);
P(`Figure ${fFlow} shows the path from input to output. Options and workload are validated first. Each policy then runs on its own copy of the same processes. The event loop takes the earliest event, skips it if it is stale, and otherwise updates the process states. After all events at the current time have been handled, it makes one scheduling decision. When every process has finished, the metrics are computed, the checks run and the results are printed or exported.`);
P("Events at the same time are handled in a fixed order: I/O completion, arrival, CPU burst end, quantum expiry, switch end, boost, and then by lower PID. The result therefore never depends on insertion order.");
const fStates = FIG(F("states.png"), "Process states and the transitions the engine allows.", 540);
P(`Figure ${fStates} shows the process life cycle. Any other transition is counted as an error and fails a check.`);

H2("4.C Module description");
const tMod = TABLE("Modules and their main functions.", ["Module", "Files", "Main contents"], [
  ["Core types", "include/sim.h", "Proc (the PCB), Config, Event, Policy, Sim"],
  ["Engine", "src/engine.c", "Event heap, state changes, dispatch, context switches, I/O"],
  ["Baselines", "src/sched_basic.c", "FCFS, SRTF, RR, PRIO"],
  ["AW-MLFQ", "src/sched_awmlfq.c", "classify, enqueue, allotment, adapt, aging, boost"],
  ["Workload", "src/workload.c", "Parser with line-numbered errors, seeded generator"],
  ["Metrics, report", "src/metrics.c, src/report.c", "Metrics, eight checks, Gantt chart, tables, CSV"],
  ["Front end", "src/main.c", "Command line and configuration files"],
  ["Experiments", "scripts/", "experiments.py, charts.py, seeds.sh"],
  ["Tests", "tests/", "test_sched.c, cli_tests.sh"],
], [1.6, 2.8, 5.0]);
P(`Table ${tMod} lists the modules. Each has one responsibility.`);
const tHooks = TABLE("The policy interface. Only cmp is required.", ["Hook", "Question it answers", "Default"], [
  ["cmp(a, b)", "Which of two ready processes runs first?", "required"],
  ["preempts(cand, run)", "Should this process take the CPU?", "never"],
  ["quantum(p)", "How long may p run?", "to burst end"],
  ["enqueue(p, reason)", "p becomes ready: update its policy state", "nothing"],
  ["burst_done(p), boost(), before_pick(), init()", "React to a burst end, the boost, each decision, the start", "nothing"],
], [3.2, 4.4, 1.8]);
P(`Table ${tHooks} is the interface between the engine and a policy. A baseline needs at most three hooks; AW-MLFQ uses all eight.`);

H2("4.D Algorithms and techniques");
H3("D.1 Event-driven simulation");
CODE([
  "while some process is not terminated:",
  "    e = pop earliest event;  now = e.time     # (time, type, PID) order",
  "    if e is stale: continue                   # e.version != proc.version",
  "    handle(e)                                 # state changes only",
  "    if the next event is later: dispatch()    # one decision per time",
  "",
  "dispatch():",
  "    policy.before_pick()                      # AW-MLFQ aging",
  "    if the best ready process should preempt: stop the running one",
  "    if the CPU is idle: run the best ready process,",
  "        after a context switch if it differs from the last one",
], 17);
P("When a process starts, the engine schedules the end of its burst or of its quantum, whichever is first; if they coincide it counts as a burst end. A process that leaves the CPU gets a new version number, which makes its pending events stale. A context switch cannot be interrupted: arrivals wait, and preemption is checked when it ends.");
H3("D.2 Baseline policies");
const tBase = TABLE("The baseline policies. Ties go to the earlier ready process, then the lower PID.", ["Policy", "Runs first", "Preempts", "Quantum"], [
  ["FCFS", "Earliest ready", "no", "none"],
  ["SRTF", "Shortest remaining time", "if strictly shorter", "none"],
  ["RR", "Earliest ready", "no", "fixed (default 4)"],
  ["PRIO", "Lowest priority number", "if strictly more important", "none"],
], [1.2, 3.2, 3.0, 2.0]);
P(`Table ${tBase} gives the rules of the four baselines, which follow [1]. FCFS never takes the CPU away. SRTF and PRIO compare a newly ready process with the running one and preempt only if it is strictly better, so equal processes do not keep replacing each other. RR slices time with the quantum expiry event and puts the process at the end of the ready queue.`);
H3("D.3 AW-MLFQ");
const fAw = FIG(F("awmlfq.png"), "AW-MLFQ: three queues with strict priority, how processes move between them, and how each queue's quantum adapts.", 570);
P(`Figure ${fAw} summarizes the scheduler. Queues have strict priority and are FIFO inside, and a higher queue preempts a lower one. A process that becomes ready is placed as follows:`);
BUL("**New:** queue 0.");
BUL("**Used its whole quantum:** one queue down.");
BUL("**Preempted:** front of its own queue, keeping the rest of its quantum.");
BUL("**Back from I/O:** the first queue whose quantum is at least τ, else the bottom queue, limited by the allotment rule. τ is updated after every completed CPU burst (Section 3).");
P("**Allotment rule (anti-gaming).** For each process we keep a balance: CPU time used at its level minus time spent blocked, never below zero. While the balance is positive, returning from I/O cannot move the process up; when it reaches the level's quantum, the process is demoted. Interactive processes block longer than they run, so their balance returns to zero.");
CODE([
  "on I/O return of p:",
  "    target  = first queue with quantum >= tau(p), else the bottom queue",
  "    balance = max(0, balance + cpu_used - io_time)      # since last update",
  "    if balance > 0 and target < level:  target = level  # no promotion",
  "    if balance >= quantum(level) and target == level:",
  "        target = level + 1 (if not the bottom)          # demote",
  "    if target != level:  move p to target with a fresh balance",
], 17);
P("**Classification.** τ estimates the length of the next CPU burst from past ones. A process with short bursts keeps a small τ and returns from I/O to a high queue; one with long bursts returns to a low queue. With α = 0.5, a process that changes behavior is reclassified after a few bursts.");
P("**Adaptive quantum.** Each queue applies the RR rule that about 80% of bursts should fit in one quantum. It remembers the last 20 completed bursts that started in it, and after every 10 of them sets its quantum to their 80th percentile. The result is kept between the base value q and 2q, so that a few long bursts cannot make the top queue unresponsive and a few short ones cannot make it demote interactive processes.");
CODE([
  "when a CPU burst of length t completes; it started in queue k:",
  "    tau(p) = alpha * t + (1 - alpha) * tau(p)",
  "    add t to history(k), keeping the last 20",
  "    after every 10 bursts of queue k:",
  "        quantum(k) = percentile(history(k), 80), limited to [q_k, 2 * q_k]",
], 17);
P("**Aging and boost.** Before every decision, each ready process moves up one queue per 50 units it has waited, so a process in the bottom queue reaches the top after at most 100 units and then runs in FIFO order with the rest of queue 0. Every 200 units, all processes return to queue 0 with a fresh balance, which also lifts processes whose behavior has changed; a running process finishes the quantum it has started.");
const tPar = TABLE("AW-MLFQ parameters.", ["Parameter", "Default", "Option"], [
  ["Queues and base quanta", "3 queues: 4, 8, 16", "--queues"],
  ["EWMA weight α; initial τ", "0.5; top quantum (4)", "--alpha"],
  ["Aging and boost intervals", "50 and 200 (0 = off)", "--aging, --boost"],
  ["Adaptive quantum", "on; limits [q, 2q]", "--adapt"],
  ["Percentile, history, period", "80th, 20 bursts, every 10 bursts", "--pct, --window, --every"],
  ["Allotment rule", "on", "--allot"],
], [3.2, 3.6, 2.6]);
P(`Table ${tPar} lists the parameters. All can be set on the command line or in a configuration file.`);
H3("D.4 Invariant checks");
P("Every run must satisfy eight conditions, otherwise the program reports the failed check and exits with code 2: (1) every process finished; (2) CPU busy + idle + switching time = makespan; (3) total busy time = sum of all CPU bursts; (4) each process received exactly its CPU time; (5) ready + running + I/O time = turnaround for each process; (6) no process ran before it arrived; (7) every state change was allowed; (8) the Gantt timeline has no gaps or overlaps.");

H2("4.E Design decisions");
const tDec = TABLE("Main design decisions and the alternatives considered.", ["Decision", "Alternative", "Reason"], [
  ["C99", "Python (proposal)", "Closer to kernel code (struct as PCB, function pointers as interface) and fast"],
  ["Discrete events in a binary heap", "Tick loop; sorted list", "Cost depends on events, not simulated time; O(log n) operations"],
  ["Version numbers for stale events", "Delete events from the heap", "O(1), no search"],
  ["One ready array scanned with cmp", "A queue structure per policy", "One engine for all policies; O(n) is fine at this size"],
  ["Independent I/O by default", "One shared device (proposal)", "The shared device became the bottleneck (24% CPU utilization) and hid the schedulers; still available as --io=serial"],
  ["Plain-text workloads and configs", "JSON (proposal)", "Easy to write by hand; no parser library in C"],
  ["Own PRNG (splitmix64 [7])", "C rand()", "Same workloads on every platform"],
  ["Record bursts where they start", "Where they finish (Phase 2)", "The percentile covers all bursts a queue receives, not only those that fit. A trade-off: on W4, response 111 instead of 129 and longest wait 268 instead of 297, but waiting 1901 instead of 1809"],
  ["Quantum limits [q, 2q]", "[q/2, 2q] (Phase 2)", "Letting the top queue shrink demoted interactive bursts; W2 waiting rose 30%, and 59% with recording at the finish as well"],
  ["Allotment refilled by blocked time", "Pure allotment [2]", "Pure allotment also demotes honest interactive jobs"],
  ["Aging and boost together", "Only one", "Aging bounds each wait; the boost lifts processes that changed behavior"],
], [2.7, 2.4, 4.3], { size: 18 });
P(`Table ${tDec} gives the decisions. The two changes to the adaptive quantum came from measurements over ten seeds. The Phase 2 rules raised W2 waiting from 46 to 73; the lower limit was the cause, since with limits [q, 2q] both ways of recording leave W2 at 46. With the final rules, the adaptive quantum lowers average waiting on four workload types and leaves I/O-bound unchanged.`);

H2("4.F Operating systems concepts");
const tOs = TABLE("Operating systems concepts demonstrated.", ["Concept", "Where it appears"], [
  ["PCB and process states", "Proc record; five states with checked transitions"],
  ["CPU-I/O burst cycle, blocking", "Processes block for I/O and return to the ready set"],
  ["Dispatcher and context switch", "dispatch(); configurable switch cost shown in the Gantt chart"],
  ["Preemption and time quantum", "SRTF, PRIO and AW-MLFQ preempt; RR and AW-MLFQ use a timer event"],
  ["Burst prediction", "Exponential average τ in AW-MLFQ"],
  ["Multilevel feedback queues", "AW-MLFQ"],
  ["Starvation and aging", "Aging, boost, longest-wait metric, starvation test"],
  ["I/O wait queue", "FIFO device with --io=serial"],
  ["Scheduling criteria, fairness", "Metrics and Jain's index"],
], [3.2, 6.2]);
P(`Table ${tOs} maps each concept to the implementation.`);

H2("4.G Assumptions and constraints");
BUL("One CPU, single-threaded processes, integer time units, static priorities.");
BUL("Burst lengths are fixed in the input. Only SRTF uses the remaining time; AW-MLFQ sees completed bursts only.");
BUL("A context switch has a constant cost. Cache effects and the time of the decision itself are not modeled.");
BUL("No process communication or synchronization, and no I/O scheduling beyond FIFO.");
BUL("Generated burst lengths are uniform, which is simpler than real distributions.");
BUL("Limits: 63 bursts per process, 8 queues, 100,000 generated processes, durations of 1,000,000 units and runs of 1,000,000,000 units.");

H2("4.H Changes from the proposal and response to the review");
const tChg = TABLE("Changes since the proposal and the Phase 2 report.", ["Item", "Before", "Now"], [
  ["Language, tests", "Python, pytest (proposal)", "C99 with a C test program and a shell script; Python for experiments"],
  ["File formats", "JSON (proposal)", "Plain-text workloads, key=value configs"],
  ["I/O model", "One shared device (proposal)", "Independent by default; --io=serial"],
  ["Adaptive quantum", "Planned: record at finish, [q/2, 2q]", "Record at start, [q, 2q]"],
  ["Gaming", "Named as a risk", "Allotment rule"],
  ["Fairness", "Jain across process groups (proposal)", "Jain over all processes, with two definitions of x. Groups are unclear when processes change behavior (W5)"],
], [2.0, 3.4, 4.0]);
P(`Table ${tChg} lists the changes; the reasons are in Section 4.E. All Phase 2 features still work, and configs/phase2_fixed.conf reproduces the Phase 2 version of AW-MLFQ.`);
const tRev = TABLE("Response to the proposal review.", ["Review point", "Answer"], [
  ["1. EWMA, quantum limits, sample size, recomputation, classification", "Section 4.D.3 and the AW-MLFQ parameter table"],
  ["2. Ties, event order, stale events", "Fixed order, then PID; version numbers (4.B, 4.D.1)"],
  ["3. I/O model, arrivals during a switch, retained quantum", "Independent or serial; arrivals wait; a preempted job keeps its quantum (4.D)"],
  ["4. Jain inputs, starvation rules, sustained short arrivals", "Defined in 2.3; a trace of a long job under sustained short arrivals is in 7.5 (longest wait 300 under PRIO, 51 under AW-MLFQ)"],
  ["5. Conservation checks, input validation tests", "Eight checks per run (4.D.4); 13 invalid workloads and 45 failing commands (6.D)"],
  ["6. Multiple seeds, stress runs, hypotheses and trade-offs", "Ten seeds, repeated stress runs, H1 to H6 (2.4, 6.E, 7)"],
], [4.2, 5.2]);
P(`Table ${tRev} shows where each point of the review is answered.`);

// ---------------------------------------------------------------- 5 implementation

// LISTING(caption, [lines]): numbered code or program output; size 15 fits 100 columns.
let listNo = 0;
function LISTING(caption, lines, size = 16) {
  listNo++;
  body.push(new Paragraph({ keepNext: true, spacing: { before: 160, after: 60 },
    children: [new TextRun({ text: `Listing ${listNo}. `, bold: true, size: 20 }), ...runs(caption, { size: 20, color: MUTED })] }));
  CODE(lines, size);
  return listNo;
}

H1("5. Implementation Details");
P("The simulator is about 1,700 lines of C99 using only the standard library, and it compiles without warnings under `-Wall -Wextra`. Experiments and charts are in Python.");
H2("5.1 Data structures");
BUL("**PCB** (`Proc`) holds the input (ID, arrival, priority, bursts), the run-time state (current burst, remaining time, leftover quantum, version, FIFO position), the AW-MLFQ fields (queue, τ, allotment balance) and the accounting (time ready, running and in I/O).");
BUL("**Event heap** is an array-based binary min-heap. Event types are declared in order of precedence, so comparing enum values gives the fixed order.");
BUL("**Ready set** is one array of PCB pointers. An AW-MLFQ queue is just the `level` field, compared before the FIFO position.");
BUL("**Burst history** is one ring buffer per queue.");
H2("5.2 Engine");
const lLoop = LISTING("Main loop of the engine (`sim_run()` in `src/engine.c`).", [
  "while (s->done < s->n) {",
  "    if (s->nheap == 0) { /* report the error */ return SIM_STUCK; }",
  "    Event e = pop(s);",
  "    if (e.time > MAX_TIME) return SIM_TOO_LONG;",
  "    s->now = e.time;",
  "    handle(s, e);",
  "    if (s->nheap == 0 || s->heap[0].time != s->now) dispatch(s);",
  "}",
]);
P(`Listing ${lLoop} is the core of the simulator. \`handle()\` skips stale events and applies the others, and \`dispatch()\` runs only after the last event at the current time. All state changes go through \`set_state()\`, which checks the transition and adds the elapsed time to the process's ready, running or I/O counter. \`cpu_set()\` does the same for the CPU and records the Gantt slice. I/O periods are recorded when they end, separately because they may overlap.`);
H2("5.3 Schedulers");
const lSrtf = LISTING("SRTF, complete (`src/sched_basic.c`).", [
  "static int srtf_cmp(const Sim *s, const Proc *a, const Proc *b)",
  "{",
  "    int ra = sim_remaining(s, a), rb = sim_remaining(s, b);",
  "    return ra != rb ? ra - rb : seq_cmp(a, b);",
  "}",
  "static int srtf_preempts(const Sim *s, const Proc *cand, const Proc *run)",
  "{",
  "    return sim_remaining(s, cand) < sim_remaining(s, run);",
  "}",
  "const Policy POL_SRTF = { \"SRTF\", srtf_cmp, srtf_preempts, NULL, NULL, NULL, NULL, NULL, NULL };",
]);
P(`A policy is a structure of function pointers, as in the Linux scheduling classes [8]. Listing ${lSrtf} shows a whole baseline. `);
const lEnq = LISTING("How AW-MLFQ places a process that becomes ready (`enqueue()` in `src/sched_awmlfq.c`).", [
  "switch (reason) {",
  "case R_ARRIVE:",
  "    set_level(s, p, 0);",
  "    break;",
  "case R_QUANTUM:",
  "    set_level(s, p, p->level < s->cfg.nq - 1 ? p->level + 1 : p->level);",
  "    break;",
  "case R_IO_RETURN: {",
  "    int target = classify(s, p->tau);",
  "    if (s->cfg.allot) target = allotment(s, p, target);",
  "    if (target != p->level) set_level(s, p, target);",
  "    break;",
  "}",
  "case R_PREEMPTED:",
  "    p->ready_seq = s->front_seq--;            /* front of its queue */",
  "    break;",
  "}",
  "if (reason == R_ARRIVE || reason == R_IO_RETURN)",
  "    p->burst_level = p->level;                /* a new CPU burst starts in this queue */",
  "p->age_since = s->now;",
]);
P(`Listing ${lEnq} is the core of AW-MLFQ: the engine passes the reason a process became ready, and the four cases are the four placement rules of Section 4.D.3. \`set_level()\` also starts a fresh allotment. The allotment uses the difference in CPU and I/O time since the last update, and aging is computed before each decision, so neither needs extra events.`);
H2("5.4 Workloads and error handling");
P("The parser validates every line before anything runs and reports the first problem with its line number. Options from the command line and from configuration files go through the same function and are validated together. Errors go to standard error. The exit code is 0 for success, 1 for bad input, bad options or unwritable output, and 2 for a failed invariant check. The limits of Section 4.G keep the clock from overflowing.");
H2("5.5 Building and running");
CODE([
  "make                                                       # builds ./sched",
  "make test                                                  # all tests",
  "./sched --algo=AWMLFQ --input=workloads/demo.txt --table   # one policy, full report",
  "./sched --algo=ALL --input=workloads/w3_mixed.txt          # compare all five",
  "./sched --algo=ALL --gen=mixed --n=30 --seed=7             # generated workload",
], 16);
const lDemo = LISTING("AW-MLFQ on the five-process demo workload (header omitted, one line wrapped).", [
  "Gantt chart (cs = context switch):",
  "  | cs  | P1  | cs  | P2  | cs  | P3  | cs  | P4  | cs  | P5  | cs  | P2  | cs  |",
  "  0     1     5     6     8     9     13    14    17    18    19    20    22    23",
  "  | P4  | cs  | P5  | cs  | P2  | cs  | P1  | cs  | P5  | cs  | P3  | cs  | P1  |",
  "  23    26    28    29    30    32    33    37    38    39    40    48    49    55",
  "I/O periods (start-end):",
  "  P1      37-41",
  "  P2      8-14  22-28",
  "  P4      17-22",
  "  P5      19-27  29-37",
  "  PID Arrive  Prio    CPU Finish    TAT   Wait   Resp     IO MaxWait",
  "    1      0     3     14     55     55     37      1      4      28",
  "    2      1     1      6     32     31     13      5     12       6",
  "    3      2     4     12     48     46     34      7      0      27",
  "    4      4     2      6     26     22     11     10      5      10",
  "    5      6     0      3     39     33     14     12     16      12",
  "Avg waiting 21.80 | Avg turnaround 37.40 | Avg response 7.00",
  "Max waiting 37 | Max turnaround 55 | Max response 12",
  "Makespan 55 = busy 41 + idle 0 + switching 14 | CPU util 74.5% | Throughput 9.09 /100t",
  "Context switches 14 | Preemptions 1 | Max single wait 28 | Starved (wait > 100) 0",
  "Jain's index: 0.910 over CPU/turnaround, 0.956 over CPU/(CPU+waiting)",
  "AW-MLFQ quanta: start 4,8,16 -> end 4,8,16",
  "    (adaptive: p80 of last 20 bursts, recomputed 1 times) | allotment on",
  "Checks: all 8 passed",
], 15);
P(`Listing ${lDemo} shows a run. P1 and P3 use a full quantum (t = 5 and t = 13) and drop to queue 1, so P4 runs before them when its I/O ends at t = 22. At t = 27, P5 returns from I/O just as the switch to P1 ends and preempts it, which is why that switching slice lasts from 26 to 28.`);
H2("5.6 Challenges");
BUL("**Quantum that shrank too far:** with the planned lower limit of q/2, the top queue demoted interactive bursts; fixed by not going below the base value (Section 4.E).");
BUL("**Preemption at the end of a switch:** the process has not run, so its wait must not restart.");
BUL("**Extreme input:** very large values overflowed the clock, and `--alpha=nan` passed the range check. Both are now rejected and tested.");

// ---------------------------------------------------------------- 6 setup and testing

H1("6. Experimental Setup and Testing Methodology");
H2("6.A Hardware environment");
P("The Phase 2 runs used the ICS 433 lab machine, a VirtualBox virtual machine with 2 virtual CPUs and 3 GB of memory running Ubuntu 22.04. The final results were produced on its host, a laptop with an AMD Ryzen 7 5800H (8 cores, 3.2 GHz) and 16 GB of memory. All results are in simulated time and deterministic, so the hardware affects only how long the experiments take (about 15 seconds).");
H2("6.B Software environment");
const tSw = TABLE("Software environments.", ["Item", "Windows", "Linux"], [
  ["System", "Windows 11 Home (build 26300)", "Ubuntu 24.04 (WSL2)"],
  ["Compiler", "gcc 16.2.0 (MSYS2), -O2", "clang 22.1 (zig 0.17.1, cross-compiled), undefined-behavior sanitizer"],
  ["Build and shell", "GNU Make 4.4.1, Git Bash", "sh"],
  ["Python, matplotlib", "3.13.11, 3.11.2", "3.12.3, not needed"],
], [2.0, 3.4, 4.0]);
P(`All tests pass in both environments of Table ${tSw}. The sanitizer stops the Linux build on faults such as integer overflow.`);
H2("6.C Test inputs and workloads");
const tWl = TABLE("Generated workloads (lengths in time units, uniform).", ["Type", "Processes", "CPU bursts", "I/O bursts", "Arrivals"], [
  ["W1 CPU-bound", "30", "20 to 60", "4 to 10", "0 to 8 units apart"],
  ["W2 I/O-bound", "30", "1 to 4", "6 to 20", "70% CPU load"],
  ["W3 mixed", "30", "W1 or W2 type", "as W1 or W2", "90% CPU load"],
  ["W4 stress", "120", "as W3", "as W3", "groups of 8 to 15 at once, 110% load"],
  ["W5 phase change", "30", "3 short then 3 long, or the reverse", "6 to 20 after short, 4 to 10 after long", "90% CPU load"],
], [1.8, 1.2, 2.2, 2.2, 2.4], { size: 18 });
P(`Table ${tWl} gives the five workload types. Seeds 1 to 10 give 50 workloads, and every policy runs on all of them. Priorities are random from 0 to 9. The archive also has one fixed file per type, \`demo.txt\` for hand checking, \`gaming.txt\`, in which P1 runs 3 units and blocks for 1 repeatedly to stay below the quantum of 4, and \`starvation.txt\`, one long job against 100 short ones.`);
H2("6.D Test scenarios");
P("`make test` runs 193 checks: 129 in C and 64 on the command line. The expected values of the small cases are worked out by hand. For example, with arrivals 0, 1, 2, 3 and bursts 8, 4, 9, 5, SRTF runs P1 (0-1), P2 (1-5), P4 (5-10), P1 (10-17), P3 (17-26). The waits are 9, 0, 15 and 2, with an average of 6.5.");
const tNorm = TABLE("Normal scenarios (all pass).", ["Scenario", "Expected result"], [
  ["FCFS, bursts 24, 3, 3", "Waits 0, 24, 27 (convoy effect)"],
  ["RR, quantum 4, same input", "Waits 6, 4, 7"],
  ["SRTF, the example above", "Average wait 6.5"],
  ["PRIO, three arrivals", "Finish at 10, 4, 6; one preemption"],
  ["CPU 3, I/O 4, CPU 2, switch cost 1", "Finish at 10; busy 5, idle 4, switching 1"],
  ["Two I/O processes, serial and independent", "P2 finishes at 13 and at 10"],
  ["I/O periods and maximum times", "Same two processes: P1 2-7 and P2 4-9 (independent), P2 7-12 (serial); FCFS maximum turnaround 30"],
  ["AW-MLFQ mechanisms, one by one", "Demotion, kept quantum, classification, adaptive quantum, aging and boost as specified"],
  ["Gaming input, allotment off and on", "Gamer finishes at 60 and 98; honest job's longest wait 52 and 20"],
], [4.4, 5.0]);
const tBound = TABLE("Boundary scenarios (all pass).", ["Scenario", "Expected result"], [
  ["Idle gap before the first arrival; a single process", "Idle time counted; same schedule under all policies"],
  ["Simultaneous arrivals; ties in SRTF and PRIO", "Lower PID or FIFO order; no preemption"],
  ["Burst exactly equal to the quantum", "No demotion"],
  ["Arrival during a context switch", "Waits until the switch ends"],
  ["RR with a very large quantum", "Identical to FCFS"],
  ["Largest accepted values; run of exactly 1,000,000,000 units", "Accepted; anything larger is rejected"],
  ["Starvation: one long job against 100 short ones", "Longest wait 300 under PRIO, 51 under AW-MLFQ"],
  ["Stress with 1000 processes", "All invariants hold for all policies"],
], [4.8, 4.6]);
const tError = TABLE("Error scenarios. Each must give a message and exit code 1 (all pass).", ["Group", "Cases"], [
  ["Workload files", "Wrong burst count, missing fields, negative, zero or too large values, duplicate PID, not a number, empty, missing or not a text file"],
  ["Options", "Unknown names, not a number, out of range, missing or conflicting"],
  ["Configuration files", "Missing, bad value (line reported), nested"],
  ["Output and run time", "File cannot be written; simulated time over the limit"],
], [2.2, 7.2]);
P(`Tables ${tNorm}, ${tBound} and ${tError} summarize the scenarios. In addition, 750 generated runs must pass all invariants, and the allotment rule is compared on and off over the 50 workloads: all schedules are identical with fixed quanta and 49 with adaptive quanta. The command-line tests were also run on the version before the last fixes, where 15 checks failed, which shows that they detect the faults.`);
H2("6.E Experiments");
const tExp = TABLE("Experiments, each with seeds 1 to 10.", ["Experiment", "What varies", "Runs"], [
  ["Policy comparison", "5 policies, 5 workload types", "250"],
  ["Parameter studies (W3, W4, W5)", "Queue count, base quantum, aging, boost, α, percentile, one at a time", "900"],
  ["Switch cost (W3, W4, W5)", "5 policies, cs = 0, 1, 2, 5", "600"],
  ["Ablation", "AW-MLFQ features on and off, 5 workload types", "250"],
  ["Repeated stress", "5 policies, 60, 120 and 240 processes", "150"],
], [3.0, 5.2, 1.2]);
P(`Table ${tExp} lists the experiments. Defaults are cs = 1, independent I/O and an RR quantum of 4. A run that fails an invariant check stops the experiment.`);
H2("6.F Evaluation metrics");
P(`We report the mean and sample standard deviation of the metrics in Table ${tMet} over the ten seeds. Workloads vary between seeds, so we also count on how many seeds AW-MLFQ beats each baseline on the same workload, and treat a difference as established only if it holds on nearly all of them.`);
H2("6.G Reproducibility");
CODE([
  "make && make test                     # build and test",
  "make experiments                      # writes results/*.csv",
  "pip install -r requirements.txt       # matplotlib",
  "make charts                           # writes results/figures/*.png",
], 16);
P("These commands reproduce everything from the source archive. We regenerated the 14 result files on Windows and on Linux, and all were byte-identical to those in the archive.");

// ---------------------------------------------------------------- 7 results

const R = (name) => path.join(ROOT, "results", "figures", name);
H1("7. Results");
P("All values are in simulated time units and are means over ten seeds, unless stated otherwise. Every run passed all eight invariant checks.");

H2("7.1 Example schedules");
const gDemo = FIG(R("gantt_demo.png"), "The demo workload under each policy: CPU timeline (thick bars, gray is a context switch) and I/O periods (thin bars).", 470);
P(`Figure ${gDemo} shows actual schedules. FCFS runs P3's whole burst of 12 units at once, RR and AW-MLFQ slice the long jobs, and SRTF and PRIO finish P3 last.`);

H2("7.2 Policy comparison");
const tCmp = TABLE("Average waiting / average response time (lowest of each in bold).", ["Workload", "FCFS", "SRTF", "RR", "PRIO", "AW-MLFQ"], [
  ["W1 CPU-bound", "2584 / 595", "1882 / 1061", "3545 / 70", "**1804** / 1517", "3288 / **64**"],
  ["W2 I/O-bound", "**46** / **7.8**", "57 / 9.6", "**46** / **7.8**", "75 / 15.6", "**46** / **7.8**"],
  ["W3 mixed", "263 / 53.5", "**132** / 36.5", "331 / 15.4", "210 / 72.7", "224 / **4.1**"],
  ["W4 stress", "1765 / 372", "**705** / 279", "2153 / **106**", "1202 / 718", "1901 / 111"],
  ["W5 phase change", "267 / 46.6", "**203** / 25.7", "685 / 18.0", "254 / 51.2", "444 / **6.2**"],
], [1.9, 1.5, 1.6, 1.5, 1.6, 1.6], { size: 18 });
const gWait = FIG(R("compare_wait.png"), "Average waiting time by workload (mean and standard deviation over ten seeds).", 480);
const gResp = FIG(R("compare_response.png"), "Average response time by workload (mean and standard deviation over ten seeds).", 480);
const gMax = FIG(R("compare_maxwait.png"), "Longest single wait by workload (mean and standard deviation over ten seeds).", 480);
BUL(`**Response (Table ${tCmp}, Figure ${gResp}).** AW-MLFQ is best on W1, W3 and W5, on all ten seeds against every baseline. On W4 it is close to RR (better on 4 of 10 seeds).`);
BUL(`**Waiting (Figure ${gWait}).** AW-MLFQ beats RR on all ten seeds of W1, W3, W4 and W5. SRTF is lowest on W3, W4 and W5 on all seeds. Against FCFS, AW-MLFQ wins on 8 of 10 seeds on W3 but loses on W1 and W5 on all seeds and on W4 on 7 of 10. PRIO also waits less than AW-MLFQ on W1, W4 and W5 on all seeds, and on 5 of 10 on W3.`);
BUL(`**Longest wait (Figure ${gMax}).** AW-MLFQ is far below SRTF and PRIO on all seeds (W3: 85 against 719 and 842). RR is lower still (43), because every process gets a turn in each round.`);
BUL("**W2.** Every burst fits in one quantum, so FCFS, RR and AW-MLFQ give identical schedules.");
const tMix = TABLE("W3 mixed in detail (mean ± standard deviation).", ["Metric", "FCFS", "SRTF", "RR", "PRIO", "AW-MLFQ"], [
  ["Avg. turnaround", "373 ± 116", "241 ± 57", "441 ± 123", "319 ± 41", "333 ± 104"],
  ["Max. turnaround", "897 ± 274", "1100 ± 407", "1252 ± 228", "1366 ± 205", "1099 ± 288"],
  ["Max. response", "158 ± 61", "445 ± 370", "38 ± 10", "745 ± 396", "28 ± 16"],
  ["Starved processes (of 30)", "12.2", "5.5", "0", "7.9", "0.5"],
  ["CPU utilization (%)", "82.4", "81.9", "75.3", "81.6", "79.8"],
  ["Throughput (per 100 units)", "1.13", "1.12", "1.03", "1.12", "1.09"],
  ["Context switches", "117", "182", "484", "169", "288"],
  ["Jain, CPU / turnaround", "0.53", "0.69", "0.53", "0.56", "0.63"],
  ["Jain, CPU / (CPU + waiting)", "0.54", "0.88", "0.58", "0.65", "0.75"],
], [2.6, 1.4, 1.5, 1.5, 1.5, 1.5], { size: 18 });
P(`Table ${tMix} shows the cost on the main workload: AW-MLFQ makes 2.5 times as many switches as FCFS, but 40% fewer than RR, and it loses 2.6 points of CPU utilization to FCFS. Its fairness is second to SRTF on both indices.`);

H2("7.3 Ablation");
const gAbl = FIG(R("ablation.png"), "AW-MLFQ variants relative to the fixed-quantum Phase 2 version (100 = same).", 600);
P(`Figure ${gAbl} shows the effect of each feature:`);
BUL("**Adaptive quantum** lowers average waiting by 7% on W1, 4% on W3, 6% on W4 and 10% on W5, with 7 to 33% fewer switches. It raises response time on W3 (3.1 to 4.1), W4 (97 to 111) and W5 (2.6 to 6.2), and the longest wait on W1 (146 to 254), W4 (209 to 268) and W5 (72 to 91).");
BUL("**Allotment** leaves these workloads unchanged, except one W5 seed together with adaptive quanta.");
BUL("**Aging and boost** are the price of bounded waits. Without them waiting drops by 15% on W3 and 40% on W4, but the longest wait rises from 85 to 189 and from 268 to 849.");
const gQ = FIG(R("quanta_trace.png"), "Adaptive quanta over time on two sample workloads.", 480);
P(`Figure ${gQ} shows the quanta adapting. The bottom queue, which receives the long bursts, grows from 16 to its limit of 32, and the top queue moves between its limits of 4 and 8.`);

H2("7.4 Parameter studies");
const gAge = FIG(R("sweep_aging.png"), "Effect of the aging interval on AW-MLFQ (log scale).", 560);
const gCs = FIG(R("sweep_cs.png"), "Effect of the context-switch cost on W3 mixed.", 480);
BUL(`**Aging (Figure ${gAge}).** Under overload, an interval of 50 lifts most waiting processes to queue 0 and AW-MLFQ approaches RR. With 200, W4 improves in waiting (1901 to 1616) and response (111 to 67) at the same longest wait, but on W3 the longest wait rises from 85 to 128. We keep 50 as the default because it protects the main workload. Values of 200 or more equal no aging, since the boost every 200 units resets the aging clock.`);
BUL(`**Switch cost (Figure ${gCs}).** AW-MLFQ waits less than FCFS at cs = 0 and 1 (119 against 216, 224 against 263) but more at cs = 2 and 5 (395 against 314, 1145 against 509), because it switches more.`);
BUL("**Base quantum.** A larger top quantum lowers waiting on W4 (2127 at 2, 1637 at 12) and raises response on W3 (2.5 to 16.5).");
BUL("**Percentile.** From 50 to 100, waiting on W4 falls from 2005 to 1772 and response rises from 99 to 142.");
BUL("**Queue count.** Two queues wait slightly less than three on W3 (210 against 224) but respond more slowly (5.6 against 4.1); four or five change little.");
BUL("**Boost interval and α.** Both have small effects. α hardly matters because our short (1 to 4) and long (20 to 60) bursts are well separated.");

H2("7.5 Stress and starvation");
const gStr = FIG(R("stress.png"), "Repeated stress runs with 60, 120 and 240 processes.", 480);
P(`In Figure ${gStr}, the longest wait under SRTF and PRIO reaches about 14,000 units at 240 processes, while AW-MLFQ stays at 157, 268 and 512 for 60, 120 and 240 processes. The bound grows with the number of processes, as it does for RR (126, 214, 384). Most processes still exceed the 100-unit threshold at least once (102 of 120, RR 96), so under overload AW-MLFQ bounds waits but does not make them short. `);
const gStv = FIG(R("gantt_starvation.png"), "A long job (P1, 100 units) against a sustained stream of 100 short jobs (3 units each, one every 3 units, cs = 0).", 520);
P(`Figure ${gStv} is the trace requested in the proposal review. The short jobs alone can fill the CPU for 300 units. Under SRTF and PRIO, P1 gets 1 unit in that time and then waits 300 units at once. Under AW-MLFQ, aging and the boost give it regular turns: 24 of its 100 units are done by t = 300 (1 under SRTF and PRIO), and its longest wait is 51. P1 finishes at 400 in all three cases, because the total work is the same and the CPU is never idle.`);

H2("7.6 Gaming test");
const gGame = FIG(R("gantt_gaming.png"), "Gaming test: AW-MLFQ without and with the allotment rule, and RR.", 520);
P(`In Figure ${gGame}, without the allotment rule the gaming process P1 stays in queue 0 and finishes at 60, while the honest CPU-bound P2 waits up to 52 units at once and finishes at 97. With the rule, P1 finishes at 98, P2's longest wait falls to 20 and it finishes at 86, and the interactive P3 finishes at 28 instead of 36.`);

H2("7.7 Hypotheses");
const tHyp = TABLE("Outcome of the hypotheses.", ["Hypothesis", "Outcome", "Evidence"], [
  ["H1. Faster response than FCFS and SRTF", "Supported on W3, partly on W2", "W3: 4.1 against 53.5 and 36.5, also below RR. W2: equal to FCFS, better than SRTF on 8 of 10 seeds"],
  ["H2. Lower turnaround than RR on W3", "Supported", "333 against 441, on 10 of 10 seeds"],
  ["H3. SRTF best for waiting on W1", "Not supported", "PRIO is lower (1804 against 1882, on 8 of 10 seeds)"],
  ["H4. More switches than FCFS", "Supported except on W2", "More on all seeds of W1, W3, W4, W5; identical on W2"],
  ["H5. Bounded longest wait under overload", "Supported", "268 against 6432 for PRIO; grows with the number of processes"],
  ["H6. Gaming prevented, honest jobs unaffected", "Supported in our test", "Gamer finishes at 98 instead of 60; 49 of 50 schedules unchanged"],
], [2.9, 2.1, 4.4], { size: 18 });
P(`Table ${tHyp} summarizes the outcome. A likely reason for H3 is that SRTF is optimal for single bursts, while our processes have several: it orders bursts rather than whole jobs, whereas PRIO completes high-priority jobs early.`);

// ---------------------------------------------------------------- 8, 9

H1("8. Limitations and Future Improvements");
P("**Limitations**");
BUL("The model has one CPU and a constant switch cost, and the workloads are synthetic with well-separated short and long bursts.");
BUL("Ten seeds show clear differences but do not support strong statistical claims.");
BUL("Response time covers only the first run of a process, not later interactive bursts.");
BUL("Under overload, aging every 50 units makes AW-MLFQ behave much like RR.");
BUL("The adaptive quantum trades response time for waiting time, and AW-MLFQ loses to FCFS on waiting when switches are expensive.");
BUL("Only one gaming pattern was tested.");
P("**Future improvements**");
BUL("Scale the aging interval with the load instead of using a fixed value.");
BUL("Account for the switch cost when choosing quanta.");
BUL("Measure the response time of every interactive burst.");
BUL("Use recorded traces, more seeds and confidence intervals, and more gaming patterns.");
BUL("Extend the simulator to several CPUs.");

H1("9. Conclusion");
P("We built a deterministic CPU scheduling simulator with four baseline policies and our own scheduler, AW-MLFQ, and checked it with 193 automated checks and eight invariants on every run. Over 50 generated workloads, AW-MLFQ gave the best response time on the CPU-bound, mixed and phase-change workloads, lower waiting time than RR wherever the two differed, and far shorter longest waits than SRTF and PRIO. The allotment rule stopped the gaming process we tested.");
P("It is not the best at everything. SRTF waits less on every workload except the I/O-bound one, PRIO and FCFS wait less on the CPU-bound, phase-change and most stress runs, RR has the shortest longest waits, and one of our six hypotheses was not supported. AW-MLFQ suits systems where interactive response and protection from starvation matter more than average waiting time, and where context switches are cheap.");

// ---------------------------------------------------------------- references

H1("References");
const refs = [
  "A. Silberschatz, P. B. Galvin and G. Gagne, Operating System Concepts, 10th ed. Hoboken, NJ: Wiley, 2018 (Chapter 5, CPU Scheduling).",
  "R. H. Arpaci-Dusseau and A. C. Arpaci-Dusseau, Operating Systems: Three Easy Pieces. Arpaci-Dusseau Books, 2018 (Chapter 7, Scheduling: Introduction; Chapter 8, Scheduling: The Multi-Level Feedback Queue).",
  "A. S. Tanenbaum and H. Bos, Modern Operating Systems, 4th ed. Boston, MA: Pearson, 2015.",
  "F. J. Corbató, M. Merwin-Daggett and R. C. Daley, \"An experimental time-sharing system,\" in Proc. AFIPS Spring Joint Computer Conference, 1962, pp. 335-344.",
  "R. Jain, D.-M. Chiu and W. R. Hawe, \"A quantitative measure of fairness and discrimination for resource allocation in shared computer systems,\" Digital Equipment Corporation, Tech. Rep. DEC-TR-301, 1984.",
  "J. Banks, J. S. Carson, B. L. Nelson and D. M. Nicol, Discrete-Event System Simulation, 5th ed. Upper Saddle River, NJ: Pearson, 2010.",
  "G. L. Steele Jr., D. Lea and C. H. Flood, \"Fast splittable pseudorandom number generators,\" in Proc. ACM OOPSLA, 2014, pp. 453-472.",
  "R. Love, Linux Kernel Development, 3rd ed. Upper Saddle River, NJ: Addison-Wesley, 2010 (Chapter 4, Process Scheduling).",
  "J. Mauro and R. McDougall, Solaris Internals: Solaris 10 and OpenSolaris Kernel Architecture, 2nd ed. Upper Saddle River, NJ: Prentice Hall, 2006.",
  "M. E. Russinovich, D. A. Solomon and A. Ionescu, Windows Internals, Part 1, 6th ed. Redmond, WA: Microsoft Press, 2012.",
];
refs.forEach((r, i) => body.push(new Paragraph({ spacing: { after: 80, line: 264 }, indent: { left: 540, hanging: 540 },
  tabStops: [{ type: TabStopType.LEFT, position: 540 }], children: [new TextRun({ text: `[${i + 1}]\t${r}`, size: 20 })] })));

// ---------------------------------------------------------------- document

const doc = new Document({
  creator: "Team OS07", title: "Advanced CPU Scheduling Simulator: AW-MLFQ (OS07 Final Report)",
  styles: {
    default: { document: { run: { font: FONT, size: 22, color: INK } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 30, bold: true, color: "17324D" }, paragraph: { spacing: { before: 360, after: 140 }, keepNext: true, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 25, bold: true, color: "17324D" }, paragraph: { spacing: { before: 240, after: 100 }, keepNext: true, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 22, bold: true, color: "17324D" }, paragraph: { spacing: { before: 180, after: 80 }, keepNext: true, outlineLevel: 2 } },
    ],
  },
  numbering: { config: [
    { reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] },
    { reference: "numbers", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 540, hanging: 360 } } } }] },
  ] },
  sections: [
    { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } }, titlePage: true },
      children: title },
    { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 }, pageNumbers: { start: 1 } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT,
        children: [new TextRun({ text: "OS07 Final Report: Advanced CPU Scheduling Simulator", size: 17, color: MUTED })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER,
        children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: MUTED })] })] }) },
      children: body },
  ],
});

const out = path.join(__dirname, "OS07_Final_Report.docx");
Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(out, buf); console.log("wrote", out); });
