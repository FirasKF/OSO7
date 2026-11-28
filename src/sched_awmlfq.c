/*
 * AW-MLFQ: multilevel queues, demotion on a full quantum,
 * EWMA burst classification on return from I/O, aging and a periodic boost.
 */
#include "sim.h"

/* Maps a burst estimate to a queue: the first queue whose quantum is at
 * least tau, otherwise the lowest queue. Short bursts -> high queue. */
static int classify(const Sim *s, double tau)
{
    for (int l = 0; l < s->cfg.nq - 1; l++)
        if (tau <= s->cfg.q[l]) return l;
    return s->cfg.nq - 1;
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

/* Each queue has its own quantum (fixed for now; adaptive in Phase 3). */
static int quantum(const Sim *s, const Proc *p)
{
    return s->cfg.q[p->level];
}

/* Chooses the queue when a process becomes ready:
 *   new arrival     -> top queue
 *   used full slice -> one queue down (CPU-bound behaviour)
 *   back from I/O   -> queue chosen from its EWMA burst estimate
 *   preempted       -> same queue, but at the front, keeping its leftover quantum
 * The aging clock restarts every time the process enters the ready set. */
static void enqueue(Sim *s, Proc *p, int reason)
{
    switch (reason) {
    case R_ARRIVE:    p->level = 0; break;
    case R_QUANTUM:   if (p->level < s->cfg.nq - 1) p->level++; break;
    case R_IO_RETURN: p->level = classify(s, p->tau); break;
    case R_PREEMPTED: p->ready_seq = s->front_seq--; break;  /* front of its queue */
    }
    p->age_since = s->now;
}

/* After each completed CPU burst: tau = alpha * burst + (1 - alpha) * tau. */
static void burst_done(Sim *s, Proc *p)
{
    p->tau = s->cfg.alpha * p->bursts[p->burst] + (1.0 - s->cfg.alpha) * p->tau;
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
            p->level = p->level > k ? p->level - k : 0;
            p->age_since += k * a;
        }
    }
}

/* Periodic boost: every unfinished process goes back to the top queue.
 * A process that is running when the boost fires moves to queue 0 but
 * finishes the quantum it already started. A process waiting on I/O is
 * re-classified from tau when it returns, as usual. */
static void boost(Sim *s)
{
    for (int i = 0; i < s->n; i++) {
        Proc *p = &s->procs[i];
        if (p->state == ST_DONE) continue;
        p->level = 0;
        p->age_since = s->now;
    }
}

/* before_pick = aging, so aging is applied at every scheduling decision. */
const Policy POL_AWMLFQ = { "AWMLFQ", cmp, preempts, quantum, enqueue, burst_done, boost, aging };
