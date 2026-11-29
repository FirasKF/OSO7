/*
 * engine.c - discrete-event simulation engine.
 *
 * Owns the simulated clock, the event heap, process state changes, the CPU
 * (idle / context switch / running), the I/O model and the Gantt timeline.
 * The engine never decides who runs next by itself: it asks the active
 * Policy (see sim.h), so every scheduler runs on exactly the same engine.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "sim.h"

/* Default settings, used unless overridden on the command line. */
Config default_config(void)
{
    Config c = {0};
    c.quantum = 4;
    c.cs = 1;
    c.io_parallel = 1;
    c.nq = 3;
    c.q[0] = 4; c.q[1] = 8; c.q[2] = 16;
    c.alpha = 0.5;
    c.aging = 50;
    c.boost = 200;
    c.adapt = 1;
    c.pct = 80;
    c.window = 20;
    c.every = 10;
    c.allot = 1;
    c.starve = 100;
    return c;
}

/* FIFO tie-break shared by all policies: earlier ready entry first, then lower PID. */
int seq_cmp(const Proc *a, const Proc *b)
{
    if (a->ready_seq != b->ready_seq) return a->ready_seq < b->ready_seq ? -1 : 1;
    return a->pid - b->pid;
}

/* Time left in the current CPU burst. For the running process, subtract
 * what it has used since it was dispatched (remaining is only updated
 * when a process leaves the CPU). Used by SRTF. */
int sim_remaining(const Sim *s, const Proc *p)
{
    if (p->state == ST_RUNNING) return p->remaining - (s->now - s->run_start);
    return p->remaining;
}

/* ---------- event queue: min-heap on (time, type, pid) ---------- */

/* Heap order: earlier time first; at the same time the event type decides
 * (the EV_* enum is the precedence order); then the lower PID. */
static int ev_before(const Event *a, const Event *b)
{
    if (a->time != b->time) return a->time < b->time;
    if (a->type != b->type) return a->type < b->type;
    return a->pid < b->pid;
}

/* Schedules an event. idx is the process index, or -1 for global events
 * (the priority boost). The process's current version is stored with the
 * event so the event can be recognised as stale later. */
static void push(Sim *s, int time, int type, int idx)
{
    if (s->nheap == s->capheap) {
        s->capheap = s->capheap ? 2 * s->capheap : 64;
        s->heap = realloc(s->heap, s->capheap * sizeof(Event));
    }
    Event e = { time, type, idx >= 0 ? s->procs[idx].pid : 0, idx,
                idx >= 0 ? s->procs[idx].version : 0 };
    int i = s->nheap++;
    while (i > 0 && ev_before(&e, &s->heap[(i - 1) / 2])) {
        s->heap[i] = s->heap[(i - 1) / 2];
        i = (i - 1) / 2;
    }
    s->heap[i] = e;                 /* sift-up done: place the new event */
}

/* Removes and returns the earliest event (standard heap sift-down). */
static Event pop(Sim *s)
{
    Event top = s->heap[0], last = s->heap[--s->nheap];
    int i = 0;
    for (;;) {
        int c = 2 * i + 1;
        if (c >= s->nheap) break;
        if (c + 1 < s->nheap && ev_before(&s->heap[c + 1], &s->heap[c])) c++;
        if (!ev_before(&s->heap[c], &last)) break;
        s->heap[i] = s->heap[c];
        i = c;
    }
    if (s->nheap > 0) s->heap[i] = last;
    return top;
}

/* ---------- state bookkeeping ---------- */

/* Allowed process state transitions (1 = allowed). Any other transition is
 * counted as an error and fails the "valid-transitions" check. */
static const int allowed[5][5] = {
    /* to:      NEW READY RUN WAIT DONE */
    /* NEW  */ { 0, 1, 0, 0, 0 },
    /* READY*/ { 0, 0, 1, 0, 0 },
    /* RUN  */ { 0, 1, 0, 1, 1 },
    /* WAIT */ { 0, 1, 0, 0, 0 },
    /* DONE */ { 0, 0, 0, 0, 0 },
};

/* Moves a process to a new state. The time spent in the old state is added
 * to that state's counter (ready / running / I/O), which the metrics module
 * later uses for waiting time and the per-process conservation check. */
static void set_state(Sim *s, Proc *p, State to)
{
    if (!allowed[p->state][to]) {
        fprintf(stderr, "invalid transition for P%d: %d -> %d at t=%d\n", p->pid, p->state, to, s->now);
        s->errors++;
    }
    int dt = s->now - p->state_since;
    if (p->state == ST_READY) p->t_ready += dt;
    else if (p->state == ST_RUNNING) p->t_run += dt;
    else if (p->state == ST_WAITING) p->t_io += dt;
    p->state = to;
    p->state_since = s->now;
}

/* Appends one slice to the Gantt timeline, merging it with the previous
 * slice when the same process (or idle / switch) simply continues. */
static void add_slice(Sim *s, int start, int end, int pid)
{
    if (s->ngantt > 0) {
        Slice *last = &s->gantt[s->ngantt - 1];
        if (last->pid == pid && last->end == start) { last->end = end; return; }
    }
    if (s->ngantt == s->capgantt) {
        s->capgantt = s->capgantt ? 2 * s->capgantt : 64;
        s->gantt = realloc(s->gantt, s->capgantt * sizeof(Slice));
    }
    s->gantt[s->ngantt++] = (Slice){ start, end, pid };
}

/* Records a finished I/O burst for the Gantt output. Periods of different
 * processes may overlap with independent I/O, so they are kept apart from
 * the CPU timeline. With the serial device a period is the time the device
 * served the process, without its time in the device queue. */
static void add_io(Sim *s, int start, int end, int pid)
{
    if (s->nio == s->capio) {
        s->capio = s->capio ? 2 * s->capio : 64;
        s->io = realloc(s->io, s->capio * sizeof(Slice));
    }
    s->io[s->nio++] = (Slice){ start, end, pid };
}

/* Changes what the CPU is doing (idle, switching or running process idx).
 * The time spent in the previous CPU state is added to busy / idle /
 * switching and recorded as a Gantt slice, so busy + idle + switching
 * always adds up to the makespan. */
static void cpu_set(Sim *s, int state, int idx)
{
    int dt = s->now - s->cpu_since;
    if (dt > 0) {
        int pid;
        if (s->cpu_state == CPU_IDLE)        { s->t_idle += dt;   pid = -1; }
        else if (s->cpu_state == CPU_SWITCH) { s->t_switch += dt; pid = -2; }
        else                                 { s->t_busy += dt;   pid = s->procs[s->cpu_idx].pid; }
        add_slice(s, s->cpu_since, s->now, pid);
    }
    s->cpu_state = state;
    s->cpu_idx = idx;
    s->cpu_since = s->now;
}

/* ---------- process movement ---------- */

/* Puts a process into the ready set. reason (arrival, I/O return,
 * preemption, quantum expiry) is passed to the policy's enqueue hook so
 * AW-MLFQ can pick the right queue level. */
static void make_ready(Sim *s, int idx, int reason)
{
    Proc *p = &s->procs[idx];
    set_state(s, p, ST_READY);
    p->ready_seq = s->seq++;
    p->wait_start = s->now;
    if (s->pol->enqueue) s->pol->enqueue(s, p, reason);
    s->ready[s->nready++] = p;
}

/* Blocks a process for its next I/O burst. With independent I/O every
 * process starts at once; with the serial device a process waits in a
 * FIFO queue while another one is using the device. */
static void begin_io(Sim *s, int idx)
{
    Proc *p = &s->procs[idx];
    set_state(s, p, ST_WAITING);
    if (s->cfg.io_parallel || !s->io_busy) {
        s->io_busy = 1;
        push(s, s->now + p->remaining, EV_IO_DONE, idx);
    } else {
        s->ioq[(s->ioq_head + s->ioq_len++) % s->n] = idx;
    }
}

/* Gives the CPU to a process (after any context switch has finished).
 * Records its longest continuous wait, picks its quantum from the policy
 * (or the leftover quantum from a preemption) and schedules either the
 * end of its CPU burst or the end of its quantum, whichever comes first.
 * If both happen at the same time it is treated as a burst end. */
static void start_running(Sim *s, int idx)
{
    Proc *p = &s->procs[idx];
    set_state(s, p, ST_RUNNING);
    if (s->now - p->wait_start > p->max_wait) p->max_wait = s->now - p->wait_start;
    cpu_set(s, CPU_RUN, idx);
    s->run_start = s->now;

    int q = s->pol->quantum ? s->pol->quantum(s, p) : 0;
    if (p->q_left > 0 && (q == 0 || p->q_left < q)) q = p->q_left;  /* retained quantum */
    p->q_left = q;
    if (q == 0 || p->remaining <= q) push(s, s->now + p->remaining, EV_CPU_DONE, idx);
    else                             push(s, s->now + q, EV_QUANTUM, idx);
}

/* Takes the running process off the CPU and returns how long it ran.
 * Bumping the version makes any pending CPU-done or quantum event for this
 * process stale, so it is ignored when it is popped. */
static int stop_running(Sim *s)
{
    Proc *p = &s->procs[s->cpu_idx];
    int ran = s->now - s->run_start;
    p->remaining -= ran;
    if (ran > 0 && p->first_run < 0) p->first_run = s->run_start;
    p->version++;
    cpu_set(s, CPU_IDLE, -1);
    return ran;
}

/* Index in the ready set of the process the policy wants to run next. */
static int best_ready(const Sim *s)
{
    int b = 0;
    for (int i = 1; i < s->nready; i++)
        if (s->pol->cmp(s, s->ready[i], s->ready[b]) < 0) b = i;
    return b;
}

/* Runs once after all events at the current time: preempt, then dispatch. */
static void dispatch(Sim *s)
{
    if (s->pol->before_pick) s->pol->before_pick(s);   /* AW-MLFQ aging */

    /* 1. Preemption: only checked while a process is actually running, so a
     *    context switch in progress is never interrupted. */
    if (s->cpu_state == CPU_RUN && s->nready > 0 && s->pol->preempts) {
        Proc *run = &s->procs[s->cpu_idx];
        if (s->pol->preempts(s, s->ready[best_ready(s)], run)) {
            int idx = s->cpu_idx, ws = run->wait_start;
            int ran = stop_running(s);
            if (run->q_left > 0) run->q_left -= ran;
            make_ready(s, idx, R_PREEMPTED);
            if (ran == 0) run->wait_start = ws;   /* got nothing: its wait continues */
            s->npreempt++;
        }
    }

    /* 2. Dispatch: if the CPU is free, run the best ready process. A context
     *    switch is charged only when it differs from the last process. */
    if (s->cpu_state == CPU_IDLE && s->nready > 0) {
        int b = best_ready(s);
        Proc *p = s->ready[b];
        s->ready[b] = s->ready[--s->nready];
        int idx = (int)(p - s->procs);
        int changed = p->pid != s->last_pid;
        s->last_pid = p->pid;
        if (changed) s->nswitch++;
        if (changed && s->cfg.cs > 0) {
            cpu_set(s, CPU_SWITCH, idx);
            push(s, s->now + s->cfg.cs, EV_SWITCH_DONE, idx);
        } else {
            start_running(s, idx);
        }
    }
}

/* Applies one event to the simulation state. Scheduling decisions are not
 * made here; dispatch() runs once after all events at the same time. */
static void handle(Sim *s, Event e)
{
    Proc *p = e.idx >= 0 ? &s->procs[e.idx] : NULL;

    if ((e.type == EV_CPU_DONE || e.type == EV_QUANTUM || e.type == EV_SWITCH_DONE)
        && e.version != p->version)
        return;                                   /* stale: process was preempted */

    switch (e.type) {
    case EV_ARRIVAL:
        make_ready(s, e.idx, R_ARRIVE);
        break;

    case EV_IO_DONE:                              /* I/O finished: next CPU burst */
        add_io(s, s->now - p->bursts[p->burst], s->now, p->pid);
        p->burst++;
        p->remaining = p->bursts[p->burst];
        make_ready(s, e.idx, R_IO_RETURN);
        if (!s->cfg.io_parallel) {                /* serial device: start the next waiter */
            if (s->ioq_len > 0) {
                int next = s->ioq[s->ioq_head];
                s->ioq_head = (s->ioq_head + 1) % s->n;
                s->ioq_len--;
                push(s, s->now + s->procs[next].remaining, EV_IO_DONE, next);
            } else {
                s->io_busy = 0;
            }
        }
        break;

    case EV_CPU_DONE:                             /* burst finished: block for I/O or terminate */
        stop_running(s);
        p->q_left = 0;
        if (s->pol->burst_done) s->pol->burst_done(s, p);
        p->burst++;
        if (p->burst == p->nbursts) {
            set_state(s, p, ST_DONE);
            p->finish = s->now;
            s->done++;
        } else {
            p->remaining = p->bursts[p->burst];
            begin_io(s, e.idx);
        }
        break;

    case EV_QUANTUM:                              /* used its full quantum: back to ready */
        stop_running(s);
        p->q_left = 0;
        make_ready(s, e.idx, R_QUANTUM);
        break;

    case EV_SWITCH_DONE:
        start_running(s, e.idx);
        break;

    case EV_BOOST:                                /* periodic boost, re-armed until all finish */
        s->pol->boost(s);
        if (s->done < s->n) push(s, s->now + s->cfg.boost, EV_BOOST, -1);
        break;
    }
}

/* Runs one full simulation of n processes under one policy. The input
 * array is copied, so the same workload can be reused for every policy.
 * Returns 0 on success, SIM_STUCK if the event queue empties before all
 * finish, or SIM_TOO_LONG if the clock passes MAX_TIME. After an error the
 * results are incomplete, but sim_free must still be called. */
int sim_run(Sim *s, const Proc *procs, int n, const Config *cfg, const Policy *pol)
{
    memset(s, 0, sizeof *s);
    s->cfg = *cfg;
    s->pol = pol;
    s->n = n;
    s->procs = malloc(n * sizeof(Proc));
    s->ready = malloc(n * sizeof(Proc *));
    s->ioq = malloc(n * sizeof(int));
    s->front_seq = -1;
    s->last_pid = -1;
    s->cpu_idx = -1;

    /* Reset every process's runtime fields and schedule its arrival. */
    for (int i = 0; i < n; i++) {
        Proc *p = &s->procs[i];
        *p = procs[i];
        p->state = ST_NEW;
        p->state_since = p->arrival;
        p->burst = 0;
        p->remaining = p->bursts[0];
        p->q_left = p->version = 0;
        p->level = 0;
        p->tau = cfg->q[0];
        p->burst_level = p->allot_used = p->mark_run = p->mark_io = 0;
        p->t_ready = p->t_run = p->t_io = 0;
        p->first_run = p->finish = -1;
        p->max_wait = 0;
        push(s, p->arrival, EV_ARRIVAL, i);
    }
    if (pol->init) pol->init(s);
    if (pol->boost && cfg->boost > 0) push(s, cfg->boost, EV_BOOST, -1);

    /* Main loop: handle events in time order; once the last event at the
     * current time has been handled, make one scheduling decision. */
    while (s->done < s->n) {
        if (s->nheap == 0) {
            fprintf(stderr, "event queue empty with %d processes unfinished\n", s->n - s->done);
            return SIM_STUCK;
        }
        Event e = pop(s);
        if (e.time > MAX_TIME) return SIM_TOO_LONG;
        s->now = e.time;
        handle(s, e);
        if (s->nheap == 0 || s->heap[0].time != s->now) dispatch(s);
    }
    cpu_set(s, CPU_IDLE, -1);                     /* close the last Gantt slice */
    return 0;
}

/* Frees the memory owned by a finished simulation. */
void sim_free(Sim *s)
{
    free(s->procs);
    free(s->ready);
    free(s->ioq);
    free(s->heap);
    free(s->gantt);
    free(s->io);
    free(s->qtrace);
}
