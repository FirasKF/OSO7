// Builds report/OS07_Final_Report.docx (sections 3.1 to 3.7 of the final
// submission guideline; later sections are left as headings to fill in).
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
    else if (t.startsWith("**")) out.push(new TextRun({ text: t.slice(2, -2), bold: true, ...base }));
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

function CODE(lines) {
  lines.forEach((l, i) => body.push(new Paragraph({
    children: [new TextRun({ text: l.length ? l : " ", font: MONO, size: 18, color: INK })],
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
P("No single CPU scheduling policy is best for every workload. FCFS is simple but makes short jobs wait behind long ones, SRTF minimizes average waiting time but needs burst lengths in advance and can starve long jobs, Round Robin is responsive but sensitive to its quantum, and fixed priorities can starve low-priority work. We built a discrete-event simulator of a single CPU, written in C99, that models arrivals, alternating CPU and I/O bursts, blocking, preemption and context-switch overhead, and runs FCFS, SRTF, Round Robin, preemptive priority and our own scheduler on identical inputs. Our scheduler, the Adaptive Workload-Aware Multilevel Feedback Queue (AW-MLFQ), combines three feedback queues, an exponentially weighted estimate of each process's CPU burst to place it when it returns from I/O, a per-queue quantum that adapts to the 80th percentile of recent bursts, an allotment rule that stops a process from gaming the queues by blocking just before its quantum ends, and aging plus a periodic boost against starvation. Every run is checked against eight conservation and validity invariants, and the system is covered by 126 automated test checks.");
P("Over five workload types with ten random seeds each, AW-MLFQ gave the lowest average response time on the CPU-bound, mixed and phase-change workloads (4.1 time units on the mixed workload, against 15.4 for Round Robin and 36.5 for SRTF). It had a lower average waiting time than Round Robin on every seed of every workload where the two differed, and it kept the longest single wait bounded (85 units on the mixed workload, against 719 for SRTF and 842 for priority scheduling). SRTF still gives the lowest average waiting time, and AW-MLFQ waits longer than FCFS on CPU-bound and overloaded workloads. In a gaming test, the allotment rule cut the longest wait of an honest CPU-bound job from 52 to 20 units without changing the schedule of any honest generated workload.");

body.push(new Paragraph({ spacing: { before: 160, after: 240 }, children: [
  new TextRun({ text: "Keywords: ", bold: true }),
  new TextRun({ text: "CPU scheduling; multilevel feedback queue; adaptive time quantum; discrete-event simulation; starvation and aging; fairness" })] }));

// ---------------------------------------------------------------- 1 introduction

H1("1. Introduction");
P("The CPU scheduler decides which ready process runs next and for how long. In a multiprogrammed system this decision is made thousands of times per second, and it shapes what users notice most: how quickly an interactive program reacts, how long a batch job takes to finish, and whether any process is left waiting indefinitely. The goals conflict. Favoring short jobs lowers the average waiting time but can delay long jobs without limit; giving every process an equal time slice is fair and responsive but adds context switches and stretches the turnaround of long jobs.");
P("The classic textbook policies each optimize one of these goals [1], [3]. First-Come, First-Served (FCFS) is simple and has little overhead, but a long job at the head of the queue holds up everyone behind it. Shortest-Remaining-Time-First (SRTF) is optimal for average waiting time, but it needs to know burst lengths in advance and it can starve long jobs. Round Robin (RR) gives good response time, but its behavior depends strongly on the length of the time quantum. Preemptive priority scheduling serves important work first and can starve the rest.");
P("Real operating systems do not pick one of these. Since the Compatible Time-Sharing System [4], they have used feedback: a process that keeps using the CPU loses priority, and a process that blocks quickly for I/O keeps it. Solaris uses a dispatch table with longer quanta at lower priorities [9], Windows boosts the priority of threads that finish I/O [10], and Linux has used interactivity heuristics and fair-share scheduling [8]. The multilevel feedback queue (MLFQ) is the standard teaching model of this idea, together with its known problems: starvation, processes that change behavior, and processes that game the scheduler [2].");
P("This project builds a simulator that makes these trade-offs visible and measurable, and uses it to design and evaluate our own scheduler, AW-MLFQ. Because all five policies run on the same simulation engine and on the same inputs, the differences in the results come from the scheduling decisions alone. The main contributions are:");
BUL("A deterministic discrete-event simulator of one CPU with blocking I/O, preemption and context-switch cost, with precise rules for simultaneous events, and eight invariant checks that run on every simulation.");
BUL("AW-MLFQ, which combines multilevel feedback queues, EWMA burst prediction, an adaptive per-queue quantum, aging and a periodic boost, plus an allotment rule with I/O refill that removes a known way to game MLFQ without affecting honest interactive processes.");
BUL("A reproducible evaluation setup: a seeded workload generator for five workload types, an experiment runner that reports means and standard deviations over many seeds, parameter studies, an ablation of each AW-MLFQ feature, and repeated stress runs.");
BUL("A test suite of 126 checks: textbook cases worked out by hand, boundary cases, invalid input, the gaming case, and a sweep of 750 generated runs that must all pass the invariants.");
P("Section 2 defines the problem, the metrics and the objectives. Section 3 reviews the background concepts. Section 4 presents the design of the system: its architecture, workflow, modules, algorithms, design decisions, the operating systems concepts it demonstrates, its assumptions, and how it responds to the proposal review.");

// ---------------------------------------------------------------- 2 problem

H1("2. Problem Definition and Objectives");
H2("2.1 Problem statement");
P("We consider one CPU and a set of *n* processes. Each process has an identifier, an arrival time, a static priority (a lower number is more important) and a sequence of bursts that alternates CPU and I/O and starts and ends with a CPU burst (CPU, I/O, CPU, ..., CPU). A process needs the CPU for each CPU burst and then blocks for the following I/O burst. Time is measured in abstract integer units. Each time the running process changes, the CPU spends *cs* units on a context switch during which no process makes progress.");
P("At every decision point (an arrival, the end of a CPU or I/O burst, the end of a time quantum) the scheduler must decide which ready process runs, whether a newly ready process should preempt the running one, and how long the chosen process may run before it is interrupted. The problem is to design a policy that gives interactive processes a fast response, lets CPU-bound processes finish in reasonable time, never lets a process wait without bound, and does not spend too much time on context switches. These goals conflict, so the problem also includes measuring the trade-offs honestly against the standard policies on the same inputs.");
H2("2.2 Evaluation metrics");
P("Table 1 lists the metrics. All of them are computed per run from the simulated timeline; averages are over all processes of the workload.");
TABLE("Metrics reported for every run.", ["Metric", "Definition", "What it shows"], [
  ["Waiting time", "Total time a process spends in the Ready state (includes its own switch-in time)", "Cost of queueing; average over processes"],
  ["Turnaround time", "Finish time minus arrival time", "How long a job takes end to end"],
  ["Response time", "Time of first run minus arrival time", "Interactivity"],
  ["Longest single wait", "Longest continuous stay in Ready, over all processes", "Starvation indicator"],
  ["Starved processes", "Processes whose longest single wait exceeds a threshold (default 100)", "Starvation count"],
  ["CPU utilization", "Busy time divided by makespan", "Efficiency"],
  ["Throughput", "Completed processes per 100 time units", "Efficiency"],
  ["Context switches", "Number of switches and total time spent switching", "Overhead"],
  ["Jain's fairness index", "(Σx_{i})² / (n·Σx_{i}²) over x = CPU / turnaround, and over x = CPU / (CPU + waiting)", "Equality of service; 1 = perfectly equal"],
], [2.2, 4.6, 2.6]);
H2("2.3 Objectives");
P("The objectives come from the approved proposal, extended with the points raised in the proposal review. Each one is checked by a test or an experiment.");
NUMS([
  "**O1. Baselines.** Implement FCFS, SRTF, Round Robin and preemptive priority behind one scheduler interface, and verify each against schedules worked out by hand.",
  "**O2. AW-MLFQ.** Design and implement one integrated scheduler that combines multilevel feedback queues, an adaptive time quantum, burst-history classification and priority aging.",
  "**O3. Classification.** Classify processes as interactive or CPU-bound from an exponential average of their recent CPU bursts, and use it to place a process when it returns from I/O.",
  "**O4. No starvation.** Bound the longest wait of every process through aging and a periodic boost, including a long process under a steady stream of short arrivals.",
  "**O5. Robustness to gaming.** A process must not be able to keep top priority by blocking just before its quantum ends (a risk named in the proposal).",
  "**O6. Configurability and reproducibility.** Make every setting configurable, and make every run repeatable from a seed, so that experiments compare policies fairly.",
  "**O7. Correctness.** Check conservation and validity invariants on every run and reject invalid input with a clear message.",
  "**O8. Honest comparison.** Compare AW-MLFQ with the baselines over several workload types and many seeds, and report where it loses as well as where it wins.",
]);
H2("2.4 Scope");
P("**In scope:** a discrete-event simulation of a single CPU; processes with arrival time, priority and alternating CPU and I/O bursts; preemption, blocking for I/O, ready queues and context-switch overhead; independent I/O per process or one shared FIFO device; Gantt charts, metrics and comparison charts; a seeded workload generator and file-based workloads.");
P("**Out of scope:** multiple cores, real-time deadlines, memory management, and scheduling real processes on a real operating system. All results come from the simulation, under the assumptions stated in Section 4.G.");
H2("2.5 Hypotheses");
P("The proposal stated the expected results as hypotheses to test rather than claims. We keep them here, add one for the gaming case, and test them in the results section.");
NUMS([
  "**H1.** AW-MLFQ gives much better response time than FCFS and SRTF on interactive and mixed workloads, close to RR.",
  "**H2.** AW-MLFQ has lower average turnaround than RR on the mixed workload, because CPU-bound jobs get longer quanta in the lower queues.",
  "**H3.** SRTF stays best for average waiting time on CPU-bound work.",
  "**H4.** AW-MLFQ makes more context switches than FCFS.",
  "**H5.** Aging and the boost keep the longest wait bounded under overload, where fixed priority starves low-priority jobs.",
  "**H6.** With the allotment rule, a process that blocks just before its quantum ends loses its top-queue position, while honest interactive processes are unaffected.",
]);

// ---------------------------------------------------------------- 3 background

H1("3. Background and Related Concepts");
H2("3.1 Processes, states and the CPU-I/O burst cycle");
P("The operating system represents each process with a process control block (PCB) that holds its identity, state, scheduling information and accounting data [1]. A process moves between five states: New, Ready (waiting for the CPU), Running, Waiting (blocked, usually for I/O) and Terminated. Program execution alternates between CPU bursts and I/O bursts. Measurements of real systems show many short CPU bursts and a few long ones [1]; I/O-bound processes have short CPU bursts, CPU-bound processes have long ones. A scheduler that can tell the two apart can give the CPU quickly to interactive work, which uses it briefly and then blocks again.");
H2("3.2 Scheduling criteria and preemption");
P("The usual criteria are CPU utilization and throughput, which should be high, and turnaround, waiting and response time, which should be low [1]. A non-preemptive scheduler lets a process run until it blocks or finishes; a preemptive one can take the CPU away, either when a time quantum ends or when a more important process becomes ready. Preemption improves response time but costs context switches, in which the system saves and restores state and does no useful work.");
H2("3.3 Classic scheduling algorithms");
P("**FCFS** serves processes in arrival order. It is fair in a simple sense and has the fewest switches, but it suffers from the *convoy effect*: short processes wait behind one long process, which raises the average waiting time.");
P("**SJF and SRTF.** Shortest-Job-First runs the process with the shortest next CPU burst, and its preemptive form, Shortest-Remaining-Time-First, preempts the running process when a new process needs less time. SJF is provably optimal for average waiting time [1], but the next burst length is unknown in practice and long jobs can starve when short ones keep arriving. Real systems estimate the next burst with an exponential average of past bursts:");
P("τ_{n+1} = α · t_{n} + (1 − α) · τ_{n}", { center: true, run: { italics: true } });
P("where t_{n} is the length of the most recent burst and α (between 0 and 1) sets how fast the estimate forgets older history [1]. AW-MLFQ uses this estimate to place a process when it returns from I/O.");
P("**Round Robin** gives each ready process a fixed time quantum in turn. A large quantum turns RR into FCFS, and a very small one wastes time on context switches. A common rule of thumb is that about 80 percent of CPU bursts should be shorter than the quantum [1]. AW-MLFQ applies this rule separately to each of its queues, which is the idea behind its adaptive quantum.");
P("**Priority scheduling** runs the most important ready process first, preemptively in our case. Low-priority processes can starve; the standard remedy is *aging*, which raises the priority of a process the longer it waits [1].");
H2("3.4 Multilevel feedback queues");
P("A multilevel feedback queue keeps several ready queues with different priorities and moves processes between them based on observed behavior. The idea goes back to the Compatible Time-Sharing System [4]. Arpaci-Dusseau and Arpaci-Dusseau [2] state it as a small set of rules: run the highest non-empty queue, round robin within a queue, put new jobs in the top queue, lower a job's priority once it uses up its time allotment at a level, and after some period move every job to the top queue (the *priority boost*).");
P("Three problems are well known [2]. Without the boost, a steady stream of interactive jobs can starve CPU-bound ones. A job that changes from CPU-bound to interactive stays at low priority unless something lifts it. And a job can *game* the scheduler: if demotion only happens when a whole quantum is used, a CPU-bound job that issues a tiny I/O request just before its quantum ends stays in the top queue forever. The fix in [2] is to account for the CPU time used at a level across bursts instead of per burst. Our allotment rule (Section 4.D) follows this idea but refills the allotment with time spent blocked, so that genuinely interactive jobs are never demoted by it.");
P("Lower queues usually get longer quanta, because the processes there are CPU-bound and benefit from running longer with fewer switches. The Solaris time-sharing class encodes this in a dispatch table that gives each priority level its own quantum [9], and Windows raises the priority of a thread when its I/O completes [10]. AW-MLFQ follows the same pattern, and its adaptive quantum lets each queue's quantum follow the bursts that queue actually receives.");
H2("3.5 Fairness and starvation");
P("Jain's fairness index measures how evenly a resource is shared among n users: J = (Σx_{i})² / (n·Σx_{i}²), where x_{i} is the share each one receives. It ranges from 1/n (one user gets everything) to 1 (all equal) [5]. The value depends on the choice of xᵢ, which the proposal review asked us to specify; we report two versions (Section 4.D). Starvation is measured directly by the longest continuous time a process spends ready but not running, and by the number of processes whose longest wait exceeds a threshold.");
H2("3.6 Discrete-event simulation");
P("A discrete-event simulation keeps a list of future events ordered by time and jumps the clock from one event to the next, instead of advancing it one tick at a time [6]. Nothing changes between events, so the result is the same as a tick-by-tick simulation, but the cost depends on the number of events rather than on the length of simulated time. Two details matter for correctness. Events that happen at the same time must be processed in a fixed, documented order, or the outcome depends on accidents of the implementation. And events that become invalid, such as the planned end of a burst for a process that was preempted, must be recognized and skipped. Section 4.D describes how the engine handles both.");
H2("3.7 Relation to this project");
P("The four baselines implement the policies of Section 3.3 as described in [1]. AW-MLFQ starts from the MLFQ rules of [2] and adds three things from the rest of this section: the exponential burst estimate from SJF, the 80 percent rule from RR applied per queue, and an allotment rule against gaming. The simulator follows the event-list design of Section 3.6, and the evaluation uses the criteria of Section 3.2 and the fairness and starvation measures of Section 3.5.");

// ---------------------------------------------------------------- 4 design

H1("4. Methodology and System Design");
P("The system has two layers. The simulator is a C99 program, `sched`, that reads a workload, runs one or all five policies on it, and prints or exports the results. On top of it, two Python scripts run the experiments and draw the charts from the simulator's CSV output. This section describes the design; the implementation details and the experiments are covered in later sections.");

H2("4.A Overall system architecture");
const fArch = FIG(F("architecture.png"), "System architecture. Blue boxes are the C modules of the simulator, pink is our scheduler, green is the Python experiment layer and yellow marks outputs.");
P(`Figure ${fArch} shows the components. The design is built around one simulation engine and one policy interface, so every scheduler runs on exactly the same engine and differs only in its decisions.`);
BUL("**Command line and configuration (main.c)** reads options from the command line and from configuration files, validates them, loads or generates the workload, runs the selected policies and chooses the output format.");
BUL("**Workload module (workload.c)** parses and validates workload files, reports errors with line numbers, saves workloads, and generates seeded random workloads of five types.");
BUL("**Simulation engine (engine.c)** owns the simulated clock, the event heap, the process table, the ready set, the CPU state, the I/O model and the Gantt timeline. It never decides who runs: it asks the active policy.");
BUL("**Policy interface (sim.h)** is a table of function pointers (Table 3). FCFS, SRTF, RR and PRIO are in sched_basic.c and AW-MLFQ is in sched_awmlfq.c.");
BUL("**Metrics (metrics.c)** computes the metrics of Table 1 and runs the eight invariant checks.");
BUL("**Report (report.c)** prints the ASCII Gantt chart, the per-process table, the summary and the comparison table, and exports CSV files.");
BUL("**Experiment layer (Python).** experiments.py runs the simulator many times and writes per-run results and summaries; charts.py draws the figures from them.");

H2("4.B System workflow");
const fFlow = FIG(F("workflow.png"), "Workflow of one program run (left) and of the event loop inside one simulation (right).", 560);
P(`Figure ${fFlow} shows how the system goes from input to output. The program reads and validates all options first, so a mistake is reported before any work is done. It then loads the workload file (or generates one from a seed) and runs each selected policy on its own copy of the same processes. For each policy, sim_run() resets every PCB, schedules one arrival event per process, lets the policy initialize its state, and schedules the first boost if the policy uses one.`);
P("The event loop then repeats until every process has terminated. It removes the earliest event from the heap and sets the clock to its time. If the event belongs to a process that has since left the CPU, it is stale and is skipped. Otherwise the engine applies it: an arrival or an I/O completion makes a process ready, the end of a CPU burst sends the process to I/O or terminates it, a quantum expiry returns it to the ready set, the end of a context switch starts the chosen process, and a boost lets the policy reset its queues. Only after all events at the current time have been applied does the engine make one scheduling decision (dispatch): apply aging, preempt the running process if the policy says a ready process should replace it, and if the CPU is free, pick the best ready process and start a context switch to it.");
P("Events at the same time are applied in a fixed order: I/O completion, arrival, CPU burst completion, quantum expiry, context switch completion, boost, and by lower process ID within the same type. Making the decision once, after all of them, means that a process returning from I/O and a process arriving at the same moment compete fairly, and that the result never depends on the order in which events happened to be inserted. When all processes have finished, the engine closes the Gantt timeline, the metrics module computes the results and runs the checks, and the report module prints them or writes one CSV row per policy.");
const fStates = FIG(F("states.png"), "Process states and the transitions the engine allows. Any other transition is counted as an error and fails the valid-transitions check.", 600);
P(`Figure ${fStates} shows the process life cycle as the engine implements it. Every state change goes through one function, which checks the transition against the allowed table and adds the time spent in the old state to the process's ready, running or I/O counter. These counters give the waiting time directly and feed the per-process conservation check.`);

H2("4.C Module description");
TABLE("Modules, their files and their main responsibilities.", ["Module", "Files", "Responsibility and main functions"], [
  ["Core types", "include/sim.h", "Proc (the PCB), Config, Event, Policy (the scheduler interface) and Sim (the whole simulation state)"],
  ["Engine", "src/engine.c", "sim_run(), event heap (push, pop), set_state(), cpu_set(), make_ready(), begin_io(), start_running(), stop_running(), dispatch(), handle()"],
  ["Baselines", "src/sched_basic.c", "FCFS, SRTF, RR and PRIO as Policy tables; policy_by_name()"],
  ["AW-MLFQ", "src/sched_awmlfq.c", "classify(), enqueue(), allotment(), adapt(), aging(), boost(), percentile()"],
  ["Workload", "src/workload.c, include/workload.h", "workload_parse(), workload_load(), workload_save(), workload_generate() with a splitmix64 generator"],
  ["Metrics", "src/metrics.c, include/report.h", "metrics_compute(): averages, utilization, throughput, starvation, both Jain indices, eight checks"],
  ["Report", "src/report.c", "print_gantt(), print_procs(), print_summary(), comparison table, write_csv(), CSV summary rows"],
  ["Front end", "src/main.c", "Option parsing shared by the command line and config files, validation, policy selection, output"],
  ["Experiments", "scripts/experiments.py, scripts/seeds.sh", "Policy comparison, parameter sweeps, ablation, repeated stress runs; mean and standard deviation"],
  ["Charts", "scripts/charts.py", "Gantt charts, quantum trace, comparison, ablation, sweep and stress figures"],
  ["Tests", "tests/test_sched.c, tests/cli_tests.sh", "84 unit checks and 42 command-line checks"],
], [1.4, 2.4, 5.6]);
P("**Process control block.** Each Proc record holds the static description of a process (ID, arrival, priority, burst list) and its run-time state: current state and since when, index and remaining time of the current burst, leftover quantum, a version number for stale-event detection, its FIFO position in the ready set, the AW-MLFQ fields (queue level, burst estimate τ, aging clock, allotment balance, the queue its current burst started in), and accounting fields (time ready, running and in I/O, first run, finish, longest single wait).");
P("**Engine.** The event heap is a binary min-heap ordered by time, then event type, then process ID. The ready set is an array of pointers; to choose a process the engine scans it once and keeps the best according to the policy's comparison function. The CPU is always in one of three states, idle, switching or running, and every change of CPU state adds the elapsed time to the matching counter and appends a slice to the Gantt timeline (merging it with the previous slice when the same activity continues). I/O is independent by default: each process's I/O completes after its own I/O burst. With `--io=serial`, one device serves requests in FIFO order.");
const tHooks = TABLE("The policy interface. Only cmp is required; a missing hook means the default behavior.", ["Hook", "Question it answers", "Default when absent"], [
  ["cmp(a, b)", "Which of two ready processes should run first?", "required"],
  ["preempts(cand, run)", "Should this ready process take the CPU from the running one?", "never (non-preemptive)"],
  ["quantum(p)", "How long may p run before a quantum expiry?", "until its burst ends"],
  ["enqueue(p, reason)", "A process is becoming ready (arrival, I/O return, preemption, quantum expiry): update its policy state", "nothing"],
  ["burst_done(p)", "A CPU burst just completed", "nothing"],
  ["boost()", "Periodic boost event", "no boost events"],
  ["before_pick()", "Called before every scheduling decision", "nothing"],
  ["init()", "Called once before the first event", "nothing"],
], [2.0, 5.0, 2.4]);
P(`Table ${tHooks} lists the hooks. A baseline policy needs at most three of them, which keeps each one a few lines long and easy to check. AW-MLFQ uses all eight.`);
P("**Workload module.** The file format has one process per line: ID, arrival, priority and the burst list, with `#` comments. The parser rejects a wrong number of bursts, non-numeric values, negative arrival or priority, non-positive bursts, duplicate IDs, over-long lines and empty files, and reports the line number. The generator uses its own splitmix64 random number generator [7], so the same seed gives the same workload on any platform. It produces five types that match the workloads of the proposal: I/O-bound (short CPU bursts of 1 to 4 units, I/O of 6 to 20), CPU-bound (bursts of 20 to 60, arriving together to show the convoy effect), mixed (half of each), stress (mixed, in groups of 8 to 15 that arrive at the same instant, 110% load) and phase change (processes switch between short and long bursts halfway through). Arrival gaps are drawn so that the CPU load is close to a target, 70% for I/O-bound and 90% for mixed and phase change.");
P("**Front end.** One function applies an option, whether it came from the command line or from a configuration file, so both accept exactly the same names. Options are applied left to right, so a flag after `--config` overrides the file. Integers must parse completely and lie in range; on/off and enumerated options accept only their listed values. The program exits with 1 on bad input and 2 if any run fails an invariant check.");

H2("4.D Algorithms and techniques");
H3("D.1 Event-driven simulation");
CODE([
  "sim_run(processes, config, policy):",
  "    reset every PCB; push ARRIVAL(a_i) for every process",
  "    policy.init(); if policy has boost: push BOOST(boost interval)",
  "    while some process is not terminated:",
  "        e = pop earliest event             # (time, type, PID) order",
  "        now = e.time",
  "        if e is a CPU/quantum/switch event and e.version != proc.version:",
  "            continue                         # stale: the process left the CPU",
  "        handle(e)                            # state changes only, no decisions",
  "        if the next event is at a later time:",
  "            dispatch()                       # one decision per time step",
  "",
  "dispatch():",
  "    policy.before_pick()                     # AW-MLFQ aging",
  "    if CPU is running and best ready process should preempt it:",
  "        stop it (version++), return it to the ready set",
  "    if CPU is idle and some process is ready:",
  "        p = best ready process by policy.cmp",
  "        if p differs from the last process: context switch for cs units, then run",
  "        else: run p now",
]);
P("When a process starts running, the engine asks the policy for its quantum q (or uses the quantum it kept after a preemption) and schedules either the end of its burst or the end of its quantum, whichever comes first. If both happen at the same moment it counts as the end of the burst, so a process whose burst exactly fills its quantum is not demoted. When a process leaves the CPU for any reason, its version number is incremented; the events it had scheduled still sit in the heap, but they carry the old version and are skipped when they come up. This is cheaper and simpler than searching the heap to delete them.");
P("A context switch is charged only when the dispatched process differs from the one that ran last, so a process that is re-dispatched right after its own quantum expiry pays nothing. The switch cannot be interrupted: processes that arrive during it wait in the ready set, and preemption is checked as soon as it ends. If a process is preempted at the very instant its switch ends, it has not run, so its waiting time simply continues.");
H3("D.2 Baseline policies");
TABLE("How each baseline policy is expressed through the interface.", ["Policy", "cmp (who goes first)", "preempts", "quantum"], [
  ["FCFS", "Earlier entry into the ready set", "no", "none (run to burst end)"],
  ["SRTF", "Shorter remaining time in the current burst", "only if strictly shorter", "none"],
  ["RR", "Earlier entry into the ready set", "no", "fixed, --quantum (default 4)"],
  ["PRIO", "Lower priority number", "only if strictly more important", "none"],
], [1.2, 3.4, 2.6, 2.4]);
P("Every comparison falls back to the order of entry into the ready set and then to the lower process ID, so ties are always broken the same way. SRTF and PRIO preempt only for a strictly better process, which avoids switching back and forth between equal ones. Round Robin needs no preemption hook: its time slicing comes from the quantum expiry event.");
H3("D.3 AW-MLFQ");
const fAw = FIG(F("awmlfq.png"), "AW-MLFQ: three queues with strict priority, how processes move between them, and how each queue's quantum adapts.", 600);
P(`Figure ${fAw} summarizes the scheduler. It has nq queues (three by default) with strict priority between them and FIFO order inside each. A ready process in a higher queue preempts a running process in a lower one. The queue a process goes to depends on why it is becoming ready:`);
BUL("**New arrival:** queue 0, so that every new process gets a fast first response.");
BUL("**Used its whole quantum:** one queue down. A process that keeps running to the end of its slice behaves like CPU-bound work.");
BUL("**Preempted by a higher queue:** the front of its own queue, keeping the rest of its quantum, so that preemption does not cost it its turn.");
BUL("**Back from I/O:** the queue chosen from its burst estimate τ, limited by the allotment rule below. After every completed CPU burst, τ = α·burst + (1 − α)·τ, with α = 0.5 and τ starting at the top-queue quantum. The process goes to the first queue whose current quantum is at least τ, or to the bottom queue.");
P("**Allotment rule (anti-gaming).** Demotion on a full quantum alone can be gamed: a process that runs 3 units and blocks for 1, over and over, never uses a full quantum of 4 and so never leaves queue 0, while its τ stays at 3 and keeps classifying it as interactive. AW-MLFQ therefore keeps, for each process, a balance of CPU time used at its current level minus the time it has spent blocked since entering that level, never below zero. When the process returns from I/O, the balance is updated first. If it is still positive, the process has run more than it has waited, and it may not move up. If it has reached the level's quantum, the allotment is used up and the process moves one queue down, even though no single burst filled a quantum. A move to a new level, a boost or a promotion by aging starts a fresh balance.");
CODE([
  "on I/O return of p:",
  "    target  = first queue whose quantum >= tau(p), else the bottom queue",
  "    balance = max(0, balance + cpu_used_since_update - io_time_since_update)",
  "    if balance > 0 and target < level:  target = level      # no promotion while owing",
  "    if balance >= quantum(level):                            # allotment used up",
  "        balance = quantum(level)",
  "        if target == level and level is not the bottom:  target = level + 1",
  "    if target != level:  move p to target (fresh balance)",
]);
P("A real interactive process blocks for longer than it runs (in our workloads, CPU bursts of 1 to 4 units and I/O of 6 to 20), so its balance returns to zero at every I/O completion and the rule never affects it. Unlike pure allotment accounting [2], which would also demote an interactive process after a few bursts until the next boost, the I/O refill targets only processes that use the CPU more than they wait.");
P("**Adaptive quantum.** Each queue keeps the lengths of the last 20 completed CPU bursts that *started* in that queue. Every 10 such bursts, the queue's quantum is set to the 80th percentile of the remembered lengths (nearest-rank method), kept between the queue's base quantum and twice that value. With the default base quanta 4, 8 and 16, the limits are [4, 8], [8, 16] and [16, 32]. The aim is the RR rule of thumb from Section 3.3, applied per queue: about 80% of the bursts a queue receives should finish within one quantum, so that only the longer ones are demoted. The classifier uses the current quanta, so the queue boundaries move with them. Section 4.E explains why bursts are recorded in the queue where they started and why the quantum does not shrink below its base.");
P("**Aging and boost.** Before every scheduling decision, each ready process moves up one queue for every full 50 units it has waited since it entered the ready set or was last aged. Every 200 units, a boost moves every unfinished process to queue 0. A process that is running when the boost fires moves to queue 0 but finishes the quantum it has already started; since no queue is above 0, nothing can preempt it. A process that is doing I/O during a boost is classified from τ as usual when it returns. Aging bounds the wait of a process in a busy system, and the boost lets a process whose behavior has changed from CPU-bound to interactive regain the top queue.");
TABLE("AW-MLFQ parameters, their defaults and the command-line options that change them.", ["Parameter", "Default", "Option", "Notes"], [
  ["Number of queues and base quanta", "3 queues: 4, 8, 16", "--queues=4,8,16", "up to 8 queues"],
  ["EWMA weight α and initial τ", "0.5; initial τ = top quantum (4)", "--alpha", "0 ≤ α ≤ 1"],
  ["Aging interval", "50 time units", "--aging", "0 turns aging off"],
  ["Boost interval", "200 time units", "--boost", "0 turns the boost off"],
  ["Adaptive quantum", "on", "--adapt", "off = fixed quanta, as in Phase 2"],
  ["Percentile, history, recompute period", "80th, last 20 bursts, every 10 bursts", "--pct, --window, --every", "limits [base, 2 × base]"],
  ["Allotment rule", "on", "--allot", "allotment = current quantum of the level"],
], [2.8, 2.4, 2.0, 2.2]);
H3("D.4 Metrics and invariant checks");
P("Waiting, turnaround and response time are computed per process as in Table 1 and averaged. Jain's index is computed twice. The first version uses x_{i} = CPU time / turnaround, the share of its lifetime a process spent running, as stated in the proposal; it includes I/O time, so an I/O-heavy process scores low under any scheduler. The second uses x_{i} = CPU time / (CPU time + waiting time), the share of the time it wanted the CPU that it actually got, which isolates the scheduler's own fairness. A process counts as starved if its longest single wait exceeds the threshold (100 units by default); the measure restarts every time the process runs.");
P("Every run is checked against eight conditions, and any failure is reported by name and makes the program exit with code 2:");
NUMS([
  "every process finished;",
  "CPU busy time + idle time + switching time = makespan;",
  "total busy time = the sum of all CPU bursts;",
  "each process received exactly its own CPU time;",
  "for each process, ready time + running time + I/O time = turnaround;",
  "no process ran before it arrived;",
  "every state change followed an allowed transition (Figure 3);",
  "the Gantt timeline is contiguous from 0 to the makespan, with no gaps or overlaps.",
]);
P("These checks catch whole classes of bookkeeping errors, such as time counted twice, lost time, or a process run while blocked, that would otherwise only show up as slightly wrong averages.");

H2("4.E Design decisions");
TABLE("Main design decisions, the alternatives we considered, and why we chose as we did.", ["Decision", "Alternatives", "Reason for the choice"], [
  ["C99 for the simulator", "Python (the proposal's plan)", "Closer to how a kernel scheduler is written (a struct per process as the PCB, function pointers as the policy interface); fast enough to run the whole test suite, including 750 simulations, in about 0.1 s. Python is kept for experiments and charts."],
  ["Discrete-event engine", "Tick-by-tick loop", "Cost depends on the number of events, not on simulated time; exact integer times; same results."],
  ["Binary heap for events", "Sorted list", "O(log n) insertion and removal; thousands of events per run."],
  ["Version numbers for stale events", "Deleting events from the heap", "O(1) to invalidate; no search inside the heap."],
  ["One ready array scanned with cmp", "A separate queue structure per policy", "One engine for all policies; each policy is only a comparison function. O(n) per decision is negligible for a few hundred processes."],
  ["Fixed event order at equal times, one decision per time step", "Process events in insertion order", "Results do not depend on implementation accidents; ties are documented and testable."],
  ["Independent I/O by default", "One shared FIFO device (the proposal's plan)", "With one device, I/O became the bottleneck on I/O-bound workloads (CPU utilization 24%) and all policies looked the same. The shared device remains available with --io=serial."],
  ["Switch cost only when the process changes", "Charge every dispatch", "Re-dispatching the same process needs no state save or restore."],
  ["Plain-text workloads and key=value config files", "JSON (the proposal's plan)", "Easier to write and read by hand for small test cases; no parser library needed in C."],
  ["Own PRNG (splitmix64)", "C library rand()", "Identical workloads on every platform and compiler, so results reproduce exactly."],
  ["Eight invariant checks on every run", "Checks only in tests", "A bookkeeping bug cannot produce silent wrong numbers in an experiment."],
  ["Adaptive quantum: record bursts where they started", "Record where they finished (the Phase 2 wording)", "Measured: recording where bursts finish biases each queue toward bursts that already fit, so the quantum can only shrink; average wait on the I/O-bound workload rose 59%."],
  ["Adaptive quantum limits [q, 2q]", "[q/2, 2q] (the Phase 2 specification)", "Measured: letting the top queue shrink demoted interactive bursts slightly longer than the new quantum and raised average wait on the I/O-bound workload by 30%, for no gain elsewhere."],
  ["Allotment refilled by blocked time", "Pure allotment per level until the next boost [2]; no allotment", "Pure allotment also demotes honest interactive jobs; with the refill, honest workloads are unchanged (identical results on all 50 generated workloads of the ablation study) and the gaming process is demoted."],
  ["Both aging and a boost", "Only one of them", "Aging bounds the wait of a ready process; the boost also lifts processes whose behavior changed. Each is configurable and can be turned off for experiments."],
], [2.3, 2.3, 4.8], { size: 18 });
P("Two of these decisions changed during Phase 3 because of measurements, which is how the proposal review asked us to treat improvements: as hypotheses. The adaptive quantum specified in the Phase 2 report recorded bursts in the queue where they completed and allowed each quantum to shrink to half its base value. Running it over ten seeds of all five workload types showed that it helped CPU-bound, stressed and phase-change workloads but made the I/O-bound workload clearly worse. The cause was a bias in the measurement: a queue only saw the bursts that already fit its quantum, so its percentile could only go down, and once the top quantum dropped to 3, the 4-unit interactive bursts were demoted every time. Recording each burst in the queue where it started, and keeping the quantum at or above its base, removed the problem. With these two changes, the adaptive quantum lowered AW-MLFQ's average waiting time on four of the five workload types and left the fifth unchanged.");

H2("4.F Operating systems concepts demonstrated");
TABLE("Operating systems concepts and where the implementation demonstrates them.", ["Concept", "Where it appears"], [
  ["Process control block", "Proc record in sim.h: identity, state, burst progress, scheduling fields, accounting"],
  ["Process states and transitions", "New, Ready, Running, Waiting, Terminated; transitions checked against an allowed table (Figure 3)"],
  ["CPU-I/O burst cycle", "Every process alternates CPU and I/O bursts, blocks for I/O and returns to the ready set"],
  ["Dispatcher and context switch", "dispatch() and the switching CPU state; a configurable cost charged when the process changes, counted and shown in the Gantt chart"],
  ["Preemptive and non-preemptive scheduling", "FCFS is non-preemptive; SRTF, PRIO and AW-MLFQ preempt; RR slices with a timer (quantum expiry event)"],
  ["Time quantum selection", "Fixed in RR; per queue and adaptive in AW-MLFQ (80th percentile rule)"],
  ["Burst prediction", "Exponential average τ, used by AW-MLFQ to classify processes returning from I/O"],
  ["Multilevel feedback queues", "AW-MLFQ queues with demotion, classification, allotment, aging and boost"],
  ["Starvation and aging", "Aging and boost in AW-MLFQ; starvation measured by longest single wait; a test with a steady stream of short jobs"],
  ["I/O device and wait queue", "Independent I/O, or one device with a FIFO wait queue (--io=serial)"],
  ["Scheduling criteria", "Waiting, turnaround and response time, utilization, throughput, switches, fairness (Table 1)"],
  ["Interrupt-driven timing", "Timer (quantum expiry) and I/O completion modeled as events that cause a scheduling decision"],
], [2.6, 6.8]);

H2("4.G Assumptions and constraints");
BUL("One CPU and no multithreading inside a process. Multicore scheduling, load balancing and processor affinity are out of scope.");
BUL("Burst lengths are fixed in the input and known to the simulator. Only SRTF uses the remaining burst length; AW-MLFQ sees only completed bursts, as a real scheduler would.");
BUL("Time is discrete (integer units); all bursts are at least 1 unit.");
BUL("A context switch has a constant cost and cannot be interrupted. Cache and TLB effects of switching are not modeled.");
BUL("Scheduling decisions take no time, apart from the context-switch cost.");
BUL("I/O is independent per process by default (each process has its own device); the shared FIFO device is an option. There is no I/O scheduling beyond FIFO.");
BUL("A process's priority is static; only AW-MLFQ moves processes between queues.");
BUL("No process creation or termination during the run other than arrival and completion; no inter-process communication or synchronization.");
BUL("Limits: up to 64 bursts per process, 8 queues, a history window of 64 bursts, and 100,000 generated processes. Generated workloads use uniform random burst lengths within the ranges given in Section 4.C, which are simpler than measured real distributions.");

H2("4.H Changes from the proposal and response to the proposal review");
P("Table 8 lists what changed since the approved proposal and the Phase 2 report. The six modules and the policy interface are the same as in the proposal; the changes concern the language, file formats, the I/O default, and two refinements of the adaptive quantum that our measurements called for. All Phase 2 features still work, and the Phase 2 configuration of AW-MLFQ is available as configs/phase2_fixed.conf, which reproduces every Phase 2 number exactly.");
TABLE("Changes since the proposal and the Phase 2 report.", ["Item", "Before", "Now, and why"], [
  ["Language and tests", "Python 3 with pytest (proposal)", "C99 with our own C test program and a shell script for the command line (Section 4.E). Python is used for experiments and charts."],
  ["Workload and config format", "JSON files (proposal)", "Plain text workloads; key=value config files with the same names as the command-line options"],
  ["I/O model", "One shared I/O device (proposal)", "Independent I/O by default; the shared device is --io=serial (Section 4.E)"],
  ["Adaptive quantum", "Planned in Phase 2: bursts recorded where they finished, limits [q/2, 2q]", "Implemented in Phase 3: bursts recorded where they started, limits [q, 2q] (Section 4.E)"],
  ["Gaming", "Named as a risk in the proposal; confirmed in Phase 2", "Allotment rule with I/O refill (Section 4.D)"],
  ["Fairness", "Jain's index over CPU / turnaround", "Kept, plus a second index over CPU / (CPU + waiting)"],
  ["Experiments", "One workload type, 10 seeds (Phase 2)", "All five types, 10 seeds, parameter sweeps, ablation and repeated stress runs"],
], [2.0, 3.0, 4.4]);
P("The proposal review raised six points. Table 9 shows where each one is answered.");
TABLE("Response to the proposal review.", ["Review point", "How the final design answers it"], [
  ["1. Specify the EWMA α and initial estimate, quantum limits, percentile sample size, when quanta are recomputed, and how new and returning processes are classified", "α = 0.5, initial τ = top-queue quantum; limits [q, 2q]; last 20 bursts per queue, recomputed every 10 bursts that started in that queue; new processes enter queue 0, returning ones go to the queue chosen by τ and the allotment rule (Section 4.D, Table 5)"],
  ["2. Tie-breaking, event precedence, invalidation of stale events", "Fixed event order at equal times, then PID; one decision per time step; FIFO then PID in the ready set; version numbers for stale events (Sections 4.B, 4.D)"],
  ["3. Serial or independent I/O; arrivals during a context switch; whether a preempted job keeps its quantum", "Independent by default, serial as an option; the switch is not interruptible and arrivals wait; a preempted AW-MLFQ process keeps its leftover quantum and goes to the front of its queue (Section 4.D)"],
  ["4. Jain's index inputs; starvation threshold and reset; long processes must still progress under sustained short arrivals", "Two Jain indices with stated inputs; threshold 100 by default, measure resets when the process runs; a test runs one long job against 100 short ones: its longest wait is 300 under PRIO and 51 under AW-MLFQ (Section 4.D)"],
  ["5. Conservation checks, per-process CPU service, valid transitions, input validation tests", "Eight checks on every run, including all of these (Section 4.D); invalid files and options are covered by 6 unit and 30 command-line tests"],
  ["6. Multiple seeds, repeated stress runs; treat improvements as hypotheses and report trade-offs", "All five workload types over 10 seeds with mean and standard deviation and win counts; stress runs at 60, 120 and 240 processes; ablation of each AW-MLFQ feature; hypotheses H1 to H6 (Section 2.5)"],
], [3.6, 5.8], { size: 18 });

// ---------------------------------------------------------------- remaining sections (to be written)

const TODO = (t) => body.push(new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: t, italics: true, color: "A05A00" })] }));
H1("5. Implementation Details");
TODO("[To be written: how the design was translated into code, key data structures in practice, build and run instructions, screenshots of the program running.]");
H1("6. Experimental Setup and Testing Methodology");
TODO("[To be written: A. hardware, B. software, C. workloads W1 to W5 and the gaming workload, D. test scenarios (normal, boundary, error), F. metrics, G. reproducibility (make experiments, seeds 1 to 10).]");
H1("7. Results");
TODO("[To be written from results/ and results/figures/: policy comparison, hypotheses H1 to H6, ablation, parameter studies, stress runs, gaming test.]");
H1("8. Limitations and Future Improvements");
TODO("[To be written.]");
H1("9. Conclusion");
TODO("[To be written.]");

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
H1("Appendices");
TODO("[Optional: full option list, workload file format, sample outputs, per-seed tables.]");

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
