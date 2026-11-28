// Draws the report's design diagrams as SVG (report/figures/*.svg).
// render.ps1 turns them into PNG with headless Edge.
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "figures");
fs.mkdirSync(OUT, { recursive: true });

const C = {
  text: "#191919", muted: "#5f6670", line: "#4a5560",
  box: "#f3f5f8", boxLine: "#8a96a3",
  core: "#e3eefc", coreLine: "#257de0",
  aw: "#fde7f0", awLine: "#d9548b",
  io: "#e2f6f0", ioLine: "#00a383",
  out: "#fff4dc", outLine: "#d99500",
};
const FONT = "Segoe UI, Arial, sans-serif";

function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

// Box with a bold title and optional smaller lines underneath.
function box(x, y, w, h, title, lines = [], st = {}) {
  const fill = st.fill || C.box, stroke = st.stroke || C.boxLine;
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${st.r ?? 8}" fill="${fill}" stroke="${stroke}" stroke-width="${st.sw || 1.6}"${st.dash ? ' stroke-dasharray="6 4"' : ""}/>`;
  const ts = st.ts || 17, ls = st.ls || 14, gap = st.gap || 19;
  const total = (title ? ts + 6 : 0) + lines.length * gap;
  let ty = st.top ? y + 26 : y + h / 2 - total / 2 + ts - 2;
  const align = st.left ? "start" : "middle", tx = st.left ? x + 14 : x + w / 2;
  if (title) { s += `<text x="${tx}" y="${ty}" font-size="${ts}" font-weight="700" fill="${C.text}" text-anchor="${align}">${esc(title)}</text>`; ty += ts + 8; }
  for (const l of lines) { s += `<text x="${tx}" y="${ty}" font-size="${ls}" fill="${C.muted}" text-anchor="${align}">${esc(l)}</text>`; ty += gap; }
  return s;
}

// Straight or elbow arrow through the given points, with an optional label.
function arrow(pts, label, lp = {}) {
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ");
  let s = `<path d="${d}" fill="none" stroke="${lp.color || C.line}" stroke-width="${lp.w || 1.8}"${lp.dash ? ' stroke-dasharray="6 4"' : ""} marker-end="url(#ah${lp.color ? "c" : ""})"/>`;
  if (label) {
    const [a, b] = lp.seg != null ? [pts[lp.seg], pts[lp.seg + 1]] : [pts[0], pts[pts.length - 1]];
    const mx = lp.x ?? (a[0] + b[0]) / 2, my = lp.y ?? (a[1] + b[1]) / 2;
    const lines = Array.isArray(label) ? label : [label];
    lines.forEach((t, i) => {
      s += `<text x="${mx + (lp.dx || 0)}" y="${my + (lp.dy || -6) + i * 16}" font-size="${lp.fs || 13}" fill="${lp.color || C.muted}" text-anchor="${lp.anchor || "middle"}" font-style="${lp.italic === false ? "normal" : "italic"}">${esc(t)}</text>`;
    });
  }
  return s;
}

function svg(name, w, h, body) {
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${FONT}">
<defs>
<marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${C.line}"/></marker>
<marker id="ahc" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${C.awLine}"/></marker>
</defs>
<rect width="100%" height="100%" fill="white"/>`;
  fs.writeFileSync(path.join(OUT, name + ".svg"), head + body + "</svg>");
  fs.writeFileSync(path.join(OUT, name + ".size"), `${w},${h}`);
}

// ---------------------------------------------------------------- Figure: architecture
{
  let b = "";
  // inputs
  b += `<text x="40" y="32" font-size="15" font-weight="700" fill="${C.muted}">INPUTS</text>`;
  b += box(40, 50, 230, 70, "Command-line flags", ["--algo, --cs, --queues, ..."]);
  b += box(40, 140, 230, 70, "Config file", ["configs/*.conf"]);
  b += box(40, 230, 230, 70, "Workload file", ["workloads/*.txt"]);
  // front end and workload
  b += box(330, 50, 290, 110, "CLI and config", ["main.c", "parse and validate options,", "run one policy or all five"], { fill: C.core, stroke: C.coreLine });
  b += box(330, 200, 290, 110, "Workload module", ["workload.c", "parse + validate (line numbers),", "seeded generator, save"], { fill: C.core, stroke: C.coreLine });
  // engine
  b += box(680, 50, 360, 260, "Discrete-event engine", [], { fill: C.core, stroke: C.coreLine, top: true });
  b += `<text x="860" y="96" font-size="14" fill="${C.muted}" text-anchor="middle">engine.c</text>`;
  const parts = [["Event heap", "time, type, PID"], ["Process table", "PCB per process"], ["Ready set", "policy orders it"], ["CPU state", "idle / switch / run"], ["I/O model", "parallel or serial"], ["Gantt timeline", "slices"]];
  parts.forEach((p, i) => {
    const x = 700 + (i % 2) * 165, y = 112 + Math.floor(i / 2) * 64;
    b += box(x, y, 155, 54, p[0], [p[1]], { fill: "white", stroke: C.boxLine, ts: 14, ls: 12, gap: 15, sw: 1.2 });
  });
  // policy interface + policies
  b += box(680, 370, 360, 92, "Policy interface (sim.h)", ["cmp, preempts, quantum, enqueue,", "burst_done, boost, before_pick, init"], { fill: C.box });
  const pols = [["FCFS", 0], ["SRTF", 0], ["RR", 0], ["PRIO", 0], ["AW-MLFQ", 1]];
  pols.forEach((p, i) => {
    const x = 560 + i * 124, y = 512;
    b += box(x, y, 112, 52, p[0], [], { fill: p[1] ? C.aw : "white", stroke: p[1] ? C.awLine : C.boxLine, ts: 15 });
    b += arrow([[860, 462], [860, 487], [x + 56, 487], [x + 56, y]], null, {});
  });
  b += `<text x="808" y="590" font-size="13" fill="${C.muted}" text-anchor="middle" font-style="italic">sched_basic.c (FCFS, SRTF, RR, PRIO) and sched_awmlfq.c</text>`;
  // metrics, report, outputs
  b += box(1100, 50, 300, 110, "Metrics and checks", ["metrics.c", "averages, utilization, Jain's index,", "8 invariant checks per run"], { fill: C.core, stroke: C.coreLine });
  b += box(1100, 200, 300, 110, "Report", ["report.c", "ASCII Gantt, per-process table,", "comparison table, CSV export"], { fill: C.core, stroke: C.coreLine });
  b += `<text x="1100" y="488" font-size="15" font-weight="700" fill="${C.muted}">OUTPUTS</text>`;
  b += box(1100, 390, 140, 72, "Terminal", ["report"], { fill: C.out, stroke: C.outLine });
  b += box(1260, 390, 140, 72, "CSV files", ["procs, gantt,", "quanta, summary"], { fill: C.out, stroke: C.outLine, gap: 16 });
  // arrows
  b += arrow([[270, 85], [330, 85]]);
  b += arrow([[270, 175], [300, 175], [300, 120], [330, 120]]);
  b += arrow([[270, 265], [330, 265]]);
  b += arrow([[475, 160], [475, 200]], "processes", { dx: 44, dy: 6 });
  b += arrow([[620, 105], [680, 105]], "Config", { dy: -8 });
  b += arrow([[620, 255], [680, 255]], "Proc[]", { dy: -8 });
  b += arrow([[860, 310], [860, 370]], "asks: who next?", { dx: 66, dy: 4 });
  b += arrow([[1040, 105], [1100, 105]], "Sim", { dy: -8 });
  b += arrow([[1250, 160], [1250, 200]], "Metrics", { dx: 34, dy: 6 });
  b += arrow([[1170, 310], [1170, 390]]);
  b += arrow([[1330, 310], [1330, 390]]);
  // experiment layer
  b += `<line x1="40" y1="630" x2="1400" y2="630" stroke="${C.boxLine}" stroke-dasharray="4 4"/>`;
  b += `<text x="40" y="660" font-size="15" font-weight="700" fill="${C.muted}">EXPERIMENT LAYER (Python)</text>`;
  b += box(40, 680, 330, 92, "Experiment runner", ["scripts/experiments.py", "policies x workloads x seeds, sweeps"], { fill: C.io, stroke: C.ioLine });
  b += box(560, 680, 300, 92, "results/*.csv", ["per-run rows,", "mean and standard deviation"], { fill: C.out, stroke: C.outLine });
  b += box(1050, 680, 350, 92, "Charts", ["scripts/charts.py (matplotlib)", "Gantt, comparison, sweep figures"], { fill: C.io, stroke: C.ioLine });
  b += arrow([[310, 680], [310, 180], [360, 180], [360, 160]], ["runs ./sched", "--format=csv"], { seg: 0, x: 322, y: 560, anchor: "start" });
  b += arrow([[370, 726], [560, 726]], "writes");
  b += arrow([[860, 726], [1050, 726]], "reads");
  svg("architecture", 1440, 800, b);
}

// ---------------------------------------------------------------- Figure: run workflow
{
  let b = "";
  const W = 300, cx1 = 210, cx2 = 900;
  const step = (cx, y, t, l = [], st = {}) => box(cx - (st.w || W) / 2, y, st.w || W, st.h || 64, t, l, st);
  const dia = (cx, y, t, w = 250, h = 84) => {
    return `<polygon points="${cx},${y} ${cx + w / 2},${y + h / 2} ${cx},${y + h} ${cx - w / 2},${y + h / 2}" fill="${C.out}" stroke="${C.outLine}" stroke-width="1.6"/>` +
      `<text x="${cx}" y="${y + h / 2 + 5}" font-size="15" font-weight="600" fill="${C.text}" text-anchor="middle">${esc(t)}</text>`;
  };
  b += `<text x="${cx1}" y="30" font-size="15" font-weight="700" fill="${C.muted}" text-anchor="middle">ONE PROGRAM RUN (main.c)</text>`;
  b += step(cx1, 50, "Read options", ["command line + config files"], { r: 30 });
  b += step(cx1, 144, "Validate options", ["any error: message, exit 1"]);
  b += step(cx1, 238, "Load or generate workload", ["file (validated) or seed"]);
  b += step(cx1, 332, "Next selected policy", ["one policy, or all five"]);
  b += step(cx1, 426, "sim_run(): set up", ["copy processes, reset PCBs,", "push arrivals, policy init, boost"], { h: 76, fill: C.core, stroke: C.coreLine });
  b += step(cx1, 548, "Event loop", ["see right"], { fill: C.core, stroke: C.coreLine, h: 56 });
  b += step(cx1, 640, "Metrics + 8 invariant checks", ["metrics.c"]);
  b += step(cx1, 734, "Print report or CSV row", ["report.c"]);
  b += dia(cx1, 828, "More policies?", 230, 80);
  b += step(cx1, 950, "Exit", ["0 ok, 2 if a check failed"], { r: 30, h: 60 });
  [[114, 144], [208, 238], [302, 332], [396, 426], [502, 548], [604, 640], [704, 734], [798, 828], [908, 950]].forEach(([a, z]) => (b += arrow([[cx1, a], [cx1, z]])));
  b += arrow([[cx1 - 115, 868], [30, 868], [30, 364], [cx1 - W / 2, 364]], "yes", { seg: 0, dy: -8 });
  b += `<text x="${cx1 + 12}" y="930" font-size="13" fill="${C.muted}" font-style="italic">no</text>`;

  // event loop detail
  b += `<rect x="470" y="40" width="880" height="960" rx="12" fill="none" stroke="${C.coreLine}" stroke-dasharray="6 5"/>`;
  b += `<text x="490" y="70" font-size="15" font-weight="700" fill="${C.coreLine}">EVENT LOOP (engine.c)</text>`;
  b += arrow([[cx1 + W / 2, 576], [470, 576]]);
  b += dia(cx2, 90, "All processes done?", 270, 84);
  b += step(cx2, 214, "Pop earliest event, set clock", ["ties: I/O done, arrival, CPU done,", "quantum, switch done, boost; then PID"], { h: 80, w: 340 });
  b += dia(cx2, 330, "Stale (old version)?", 270, 84);
  b += step(cx2, 454, "Handle event", [], { h: 52, w: 340 });
  const ev = [["Arrival", "New to Ready"], ["I/O done", "Waiting to Ready"], ["CPU burst done", "to Waiting or Terminated"], ["Quantum expiry", "Running to Ready"], ["Switch done", "start running"], ["Boost", "all to queue 0"]];
  ev.forEach((e, i) => {
    const x = 520 + (i % 3) * 262, y = 530 + Math.floor(i / 3) * 64;
    b += box(x, y, 250, 54, e[0], [e[1]], { fill: "white", ts: 14, ls: 12, gap: 15, sw: 1.2 });
  });
  b += dia(cx2, 676, "More events at this time?", 300, 84);
  b += step(cx2, 800, "Dispatch (once per time step)", ["1. aging (before_pick)", "2. preempt if the policy says so", "3. if CPU idle: pick best ready;", "   context switch if a different process"], { h: 128, w: 380, left: true });
  b += arrow([[cx2, 174], [cx2, 214]], "no", { dx: 14, anchor: "start", dy: 6 });
  b += arrow([[cx2, 294], [cx2, 330]]);
  b += arrow([[cx2, 414], [cx2, 454]], "no", { dx: 14, anchor: "start", dy: 6 });
  b += arrow([[cx2, 506], [cx2, 530]]);
  b += arrow([[cx2, 648], [cx2, 676]]);
  b += arrow([[cx2, 760], [cx2, 800]], "no", { dx: 14, anchor: "start", dy: 6 });
  // loops
  b += arrow([[cx2 + 135, 372], [1310, 372], [1310, 132], [cx2 + 135, 132]], "yes: skip", { seg: 0, dx: 24, dy: -8 });
  b += arrow([[cx2 + 150, 718], [1330, 718], [1330, 254], [cx2 + 170, 254]], "yes", { seg: 0, dy: -8 });
  b += arrow([[cx2 - 190, 864], [500, 864], [500, 132], [cx2 - 135, 132]]);
  b += arrow([[cx2, 90], [cx2, 50]], "yes: return to main.c", { x: cx2 + 12, y: 70, dy: 4, anchor: "start" });
  svg("workflow", 1380, 1030, b);
}

// ---------------------------------------------------------------- Figure: process states
{
  let b = "";
  const A = (pts, l, o = {}) => arrow(pts, l, { fs: 17, ...o });
  const st = (x, y, t, sub, fill = C.box, stroke = C.boxLine) => box(x, y, 170, 70, t, sub ? [sub] : [], { fill, stroke, r: 35, ts: 21, ls: 16 });
  b += st(30, 140, "New", "not arrived");
  b += st(300, 140, "Ready", "in the ready set", C.core, C.coreLine);
  b += st(640, 140, "Running", "on the CPU", C.core, C.coreLine);
  b += st(980, 140, "Terminated", "finish time set");
  b += st(640, 360, "Waiting", "doing I/O", C.io, C.ioLine);
  b += A([[200, 175], [300, 175]], "arrival", { dy: -10 });
  b += A([[470, 160], [640, 160]], ["dispatch", "(after a context switch", "if the process changed)"], { dy: -46 });
  b += A([[640, 192], [470, 192]], ["quantum expiry or", "preemption"], { dy: 22 });
  b += A([[810, 175], [980, 175]], ["last CPU", "burst done"], { dy: -26 });
  b += A([[725, 210], [725, 360]], ["CPU burst done,", "more bursts left"], { dx: 12, anchor: "start" });
  b += A([[640, 395], [385, 395], [385, 210]], "I/O done", { seg: 0, dy: -8 });
  b += `<text x="30" y="40" font-size="16" fill="${C.muted}">Allowed transitions (any other one is counted as an error by the engine and fails the</text>`;
  b += `<text x="30" y="60" font-size="16" fill="${C.muted}">valid-transitions check). Time in Ready, Running and Waiting is summed per process.</text>`;
  b += box(30, 466, 1120, 76, "", ["AW-MLFQ chooses the queue on every entry to Ready: arrival = queue 0; quantum expiry = one queue down;",
    "I/O done = queue from the EWMA estimate tau, limited by the allotment rule; preemption = front of the same queue."], { fill: C.aw, stroke: C.awLine, ls: 17, gap: 22 });
  svg("states", 1180, 570, b);
}

// ---------------------------------------------------------------- Figure: AW-MLFQ
{
  let b = "";
  const A = (pts, l, o = {}) => arrow(pts, l, { fs: 15, ...o });
  const qs = [["Queue 0", "quantum 4 (adapts within 4 to 8)", "interactive, new arrivals"],
              ["Queue 1", "quantum 8 (adapts within 8 to 16)", "medium bursts"],
              ["Queue 2", "quantum 16 (adapts within 16 to 32)", "CPU-bound"]];
  const QY = [100, 260, 420], QH = 84, QX = 250, QW = 520;
  qs.forEach((q, i) => {
    const y = QY[i];
    b += box(QX, y, QW, QH, "", [], { fill: i === 0 ? C.aw : "white", stroke: C.awLine });
    b += `<text x="270" y="${y + 34}" font-size="18" font-weight="700" fill="${C.text}">${q[0]}</text>`;
    b += `<text x="270" y="${y + 58}" font-size="16" fill="${C.muted}">${q[1]}</text>`;
    for (let k = 0; k < 4; k++) b += `<rect x="${560 + k * 48}" y="${y + 14}" width="40" height="40" rx="5" fill="${C.box}" stroke="${C.boxLine}"/>`;
    b += `<text x="656" y="${y + 72}" font-size="12" fill="${C.muted}" text-anchor="middle">FIFO, head on the right</text>`;
    b += `<text x="236" y="${y + 48}" font-size="15" fill="${C.muted}" text-anchor="end" font-style="italic">${q[2]}</text>`;
    // out to the CPU (upper part of the right edge)
    b += `<path d="M770,${y + 26} L850,${y + 26}" stroke="${C.line}" stroke-width="1.8" fill="none"/>`;
    // in from I/O return (lower part of the right edge)
    b += arrow([[800, y + 62], [770, y + 62]], null, { dash: true });
  });
  b += `<path d="M850,126 L850,446" stroke="${C.line}" stroke-width="1.8" fill="none"/>`;
  b += A([[850, 286], [920, 286]], "dispatch", { dy: -8 });
  b += box(920, 236, 170, 100, "CPU", ["highest non-empty", "queue runs"], { fill: C.core, stroke: C.coreLine, ls: 15, gap: 19 });
  b += `<text x="70" y="45" font-size="15" font-weight="700" fill="${C.text}">New process</text>`;
  b += A([[170, 50], [400, 50], [400, 100]], "arrival", { seg: 0, dy: -8 });
  // demotion (left) and aging (right) in the gaps between queues
  [0, 1].forEach(i => {
    const y1 = QY[i] + QH, y2 = QY[i + 1], my = (y1 + y2) / 2;
    b += A([[300, y1], [300, y2]], "full quantum: down one", { color: C.awLine, x: 312, y: my + 5, dy: 0, anchor: "start" });
    b += A([[730, y2], [730, y1]], "aging: up one per 50 waiting", { x: 718, y: my + 5, dy: 0, anchor: "end" });
  });
  // I/O return
  b += A([[1005, 336], [1005, 400]], "burst ends: I/O", { x: 1015, y: 372, dy: 0, anchor: "start" });
  b += box(920, 400, 330, 120, "Back from I/O", ["tau = a x burst + (1 - a) x tau", "queue = first with quantum >= tau", "allotment: no promotion while CPU", "used > time blocked at this level"], { fill: C.io, stroke: C.ioLine, ls: 14, gap: 18, ts: 16 });
  b += `<path d="M920,500 L800,500 L800,162" stroke="${C.line}" stroke-width="1.8" fill="none" stroke-dasharray="6 4"/>`;
  b += `<text x="812" y="550" font-size="15" fill="${C.muted}" font-style="italic">rejoins the queue it qualifies for</text>`;
  // bottom notes
  b += box(70, 570, 300, 70, "Boost every 200 units", ["all processes to queue 0"], { fill: C.out, stroke: C.outLine, ls: 15 });
  b += box(390, 570, 360, 70, "Preempted by a higher queue", ["front of its queue, keeps leftover quantum"], { fill: C.box, ls: 15 });
  b += box(770, 560, 470, 90, "Adaptive quantum (per queue)", ["every 10 completed bursts that started here:", "quantum = 80th percentile of the last 20,", "clamped to [base, 2 x base]"], { fill: C.aw, stroke: C.awLine, ls: 15, gap: 19 });
  svg("awmlfq", 1270, 670, b);
}
console.log("diagrams written to", OUT);
