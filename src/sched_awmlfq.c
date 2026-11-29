/*
 * sched_awmlfq.c - AW-MLFQ, the Adaptive Workload-Aware Multilevel Feedback Queue.
 *
 * Mechanisms (each can be explained and tested on its own):
 *   1. Multilevel queues: strict priority between queues, FIFO inside a queue.
 *   2. Demotion: a process that uses its whole quantum drops one queue.
 *   3. Classification: on return from I/O, an EWMA of the process's CPU
 *      bursts (tau) picks its queue, so short-burst jobs go to the top.
 *   4. Adaptive quantum: every `every` completed bursts that started in a
 *      queue, that queue's quantum becomes the pct-th percentile of the last
 *      `window` such bursts, clamped to [q, 2q] of its base value q.
 *   5. Allotment (anti-gaming): CPU time used at a level minus time spent
 *      blocked on I/O is tracked across bursts. When it reaches the level's
 *      quantum the process is demoted, even if it always blocks just before
 *      its quantum ends; and while it is positive, returning from I/O cannot
 *      move the process up. Real interactive jobs block longer than they run,
 *      so their balance stays at zero and they are not affected.
 *   6. Aging and a periodic boost prevent starvation.
 */
#include <stdlib.h>
#include <string.h>
#include "sim.h"

/* ---------- helpers ---------- */

/* Nearest-rank percentile: the smallest sample such that at least pct% of
 * the samples are <= it. n is at most MAX_WINDOW. */
int percentile(const int *v, int n, int pct)
{
    int tmp[MAX_WINDOW];
    if (n <= 0) return 0;
    if (n > MAX_WINDOW) n = MAX_WINDOW;
    memcpy(tmp, v, n * sizeof(int));
    for (int i = 1; i < n; i++) {                 /* insertion sort, n <= 64 */
        int x = tmp[i], j = i - 1;
        while (j >= 0 && tmp[j] > x) { tmp[j + 1] = tmp[j]; j--; }
        tmp[j + 1] = x;
    }
    int rank = (pct * n + 99) / 100;              /* ceil(pct / 100 * n) */
    if (rank < 1) rank = 1;
    if (rank > n) rank = n;
    return tmp[rank - 1];
}

/* Records a change of a queue's quantum for the CSV trace. */
static void trace(Sim *s, int level, int q)
{
    if (s->nqtrace == s->capqtrace) {
        s->capqtrace = s->capqtrace ? 2 * s->capqtrace : 32;
        s->qtrace = realloc(s->qtrace, s->capqtrace * sizeof(QChange));
    }
    s->qtrace[s->nqtrace++] = (QChange){ s->now, level, q };
}

/* CPU and I/O time used so far, including the current stay in RUNNING or
 * WAITING (the engine only adds that time when the state changes). */
static int run_now(const Sim *s, const Proc *p)
{
    return p->t_run + (p->state == ST_RUNNING ? s->now - p->state_since : 0);
}

static int io_now(const Sim *s, const Proc *p)
{
    return p->t_io + (p->state == ST_WAITING ? s->now - p->state_since : 0);
}

/* Moves a process to a queue and gives it a fresh allotment there. */
static void set_level(Sim *s, Proc *p, int level)
{
    p->level = level;
    p->allot_used = 0;
    p->mark_run = run_now(s, p);
    p->mark_io = io_now(s, p);
}

/* Maps a burst estimate to a queue: the first queue whose current quantum
 * is at least tau, otherwise the lowest queue. Short bursts -> high queue. */
static int classify(const Sim *s, double tau)
{
    for (int l = 0; l < s->cfg.nq - 1; l++)
        if (tau <= s->qcur[l]) return l;
    return s->cfg.nq - 1;
}

/* ---------- policy hooks ---------- */

/* Starting quanta = the configured base ones; limits = [q, 2q].
 * A quantum may grow up to double its base but never shrink below it: in
 * our experiments, letting the top queue shrink (to q/2) demoted real
 * interactive bursts that were slightly longer than the new quantum and
 * raised average waiting on the I/O-bound workload by about 30%. */
static void init(Sim *s)
{
    for (int l = 0; l < s->cfg.nq; l++) {
        s->qcur[l] = s->cfg.q[l];
        s->qmin[l] = s->cfg.q[l];
        s->qmax[l] = 2 * s->cfg.q[l];
        trace(s, l, s->qcur[l]);
    }
}

/* Higher queue (lower level number) first; FIFO inside a queue. */
static int cmp(const Sim *s, const Proc *a, const Proc *b)
{
    (void)s;
    return a->level != b->level ? a->level - b->level : seq_cmp(a, b);
}

/* A ready process in a strictly higher queue preempts the running one. */
static int preempts(const Sim *s, const Proc *cand, const Proc *run)
{
    (void)s;
    return cand->level < run->level;
}

/* Each queue's current quantum (fixed if --adapt=off). */
static int quantum(const Sim *s, const Proc *p)
{
    return s->qcur[p->level];
}

/* Allotment check on return from I/O. Adds the CPU time used since the
 * last update and subtracts the time spent blocked, kept in [0, quantum].
 * Returns the queue the process may go to, given the classifier's choice. */
static int allotment(Sim *s, Proc *p, int target)
{
    int a = s->qcur[p->level];
    p->allot_used += (p->t_run - p->mark_run) - (p->t_io - p->mark_io);
    p->mark_run = p->t_run;
    p->mark_io = p->t_io;
    if (p->allot_used < 0) p->allot_used = 0;

    if (p->allot_used > 0 && target < p->level)   /* still owes CPU time: no promotion */
        target = p->level;
    if (p->allot_used >= a) {                     /* allotment used up: demote one queue */
        p->allot_used = a;
        if (target == p->level && p->level < s->cfg.nq - 1) target++;
    }
    return target;
}

/* Chooses the queue when a process becomes ready:
 *   new arrival     -> top queue
 *   used full slice -> one queue down (CPU-bound behaviour)
 *   back from I/O   -> queue chosen from its EWMA burst estimate, limited
 *                      by the allotment rule when --allot=on
 *   preempted       -> same queue, but at the front, keeping its leftover quantum
 * The aging clock restarts every time the process enters the ready set. */
static void enqueue(Sim *s, Proc *p, int reason)
{
    switch (reason) {
    case R_ARRIVE:
        set_level(s, p, 0);
        break;
    case R_QUANTUM:
        set_level(s, p, p->level < s->cfg.nq - 1 ? p->level + 1 : p->level);
        break;
    case R_IO_RETURN: {
        int target = classify(s, p->tau);
        if (s->cfg.allot) target = allotment(s, p, target);
        if (target != p->level) set_level(s, p, target);
        break;
    }
    case R_PREEMPTED:
        p->ready_seq = s->front_seq--;            /* front of its queue */
        break;
    }
    if (reason == R_ARRIVE || reason == R_IO_RETURN)
        p->burst_level = p->level;                /* a new CPU burst starts in this queue */
    p->age_since = s->now;
}

/* Adaptive quantum: remember the length of a burst that just completed,
 * in the queue where that burst started, and every `every` bursts set the
 * queue's quantum to the percentile of the remembered ones, within the
 * queue's limits. So about pct% of the bursts a queue receives fit in one
 * quantum. (Recording in the queue where the burst finished would leave
 * out the long bursts a queue demotes. It waits slightly less in our
 * experiments, but under overload it responds more slowly and its longest
 * wait is higher.) */
static void adapt(Sim *s, int l, int len)
{
    int w = s->cfg.window;
    s->hist[l][s->hist_pos[l]] = len;
    s->hist_pos[l] = (s->hist_pos[l] + 1) % w;
    if (s->hist_n[l] < w) s->hist_n[l]++;
    if (++s->since_adapt[l] < s->cfg.every) return;

    s->since_adapt[l] = 0;
    s->nadapt++;
    int q = percentile(s->hist[l], s->hist_n[l], s->cfg.pct);
    if (q < s->qmin[l]) q = s->qmin[l];
    if (q > s->qmax[l]) q = s->qmax[l];
    if (q != s->qcur[l]) {
        s->qcur[l] = q;
        trace(s, l, q);
    }
}

/* After each completed CPU burst: tau = alpha * burst + (1 - alpha) * tau,
 * then feed the burst to the adaptive quantum of the queue it started in. */
static void burst_done(Sim *s, Proc *p)
{
    int len = p->bursts[p->burst];
    p->tau = s->cfg.alpha * len + (1.0 - s->cfg.alpha) * p->tau;
    if (s->cfg.adapt) adapt(s, p->burst_level, len);
}

/* Every full aging interval spent waiting lifts a process one level.
 * Runs before each scheduling decision; k catches up on any intervals that
 * passed since the last decision. */
static void aging(Sim *s)
{
    int a = s->cfg.aging;
    if (a <= 0) return;
    for (int i = 0; i < s->nready; i++) {
        Proc *p = s->ready[i];
        int k = (s->now - p->age_since) / a;
        if (k > 0) {
            if (p->level > 0) set_level(s, p, p->level > k ? p->level - k : 0);
            p->age_since += k * a;
        }
    }
}

/* Periodic boost: every unfinished process goes back to the top queue with
 * a fresh allotment. A process that is running when the boost fires moves
 * to queue 0 but finishes the quantum it already started. A process waiting
 * on I/O is re-classified from tau when it returns, as usual. */
static void boost(Sim *s)
{
    for (int i = 0; i < s->n; i++) {
        Proc *p = &s->procs[i];
        if (p->state == ST_DONE || p->state == ST_NEW) continue;
        set_level(s, p, 0);
        p->age_since = s->now;
    }
}

/* Hook order: name, cmp, preempts, quantum, enqueue, burst_done, boost, before_pick, init.
 * before_pick = aging, so aging is applied at every scheduling decision. */
const Policy POL_AWMLFQ = { "AWMLFQ", cmp, preempts, quantum, enqueue, burst_done, boost, aging, init };
