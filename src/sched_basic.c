/*
 * sched_basic.c - the four baseline policies: FCFS, SRTF, RR and PRIO.
 *
 * Each policy only fills in the hooks it needs (see Policy in sim.h).
 * Ties always fall back to FIFO order, then lower PID.
 */
#include <string.h>
#include "sim.h"

/* FCFS and RR: whoever entered the ready set first runs first. */
static int fifo_cmp(const Sim *s, const Proc *a, const Proc *b)
{
    (void)s;
    return seq_cmp(a, b);
}

/* SRTF: shortest remaining time in the current CPU burst first. */
static int srtf_cmp(const Sim *s, const Proc *a, const Proc *b)
{
    int ra = sim_remaining(s, a), rb = sim_remaining(s, b);
    return ra != rb ? ra - rb : seq_cmp(a, b);
}

/* SRTF preempts only if the newcomer needs strictly less time (no churn on ties). */
static int srtf_preempts(const Sim *s, const Proc *cand, const Proc *run)
{
    return sim_remaining(s, cand) < sim_remaining(s, run);
}

/* PRIO: lower priority number runs first (0 = most important). */
static int prio_cmp(const Sim *s, const Proc *a, const Proc *b)
{
    (void)s;
    return a->priority != b->priority ? a->priority - b->priority : seq_cmp(a, b);
}

/* PRIO preempts only for a strictly more important process. */
static int prio_preempts(const Sim *s, const Proc *cand, const Proc *run)
{
    (void)s;
    return cand->priority < run->priority;
}

/* RR: same fixed quantum for everyone (--quantum). RR never preempts
 * early; the engine's quantum-expiry event does the time slicing. */
static int rr_quantum(const Sim *s, const Proc *p)
{
    (void)p;
    return s->cfg.quantum;
}

/* Hook order: name, cmp, preempts, quantum, enqueue, burst_done, boost, before_pick, init.
 * NULL quantum = run to the end of the burst; NULL preempts = non-preemptive. */
const Policy POL_FCFS = { "FCFS", fifo_cmp, NULL, NULL, NULL, NULL, NULL, NULL, NULL };
const Policy POL_SRTF = { "SRTF", srtf_cmp, srtf_preempts, NULL, NULL, NULL, NULL, NULL, NULL };
const Policy POL_RR   = { "RR",   fifo_cmp, NULL, rr_quantum, NULL, NULL, NULL, NULL, NULL };
const Policy POL_PRIO = { "PRIO", prio_cmp, prio_preempts, NULL, NULL, NULL, NULL, NULL, NULL };

/* Looks up a policy by its command-line name; NULL if unknown. */
const Policy *policy_by_name(const char *name)
{
    const Policy *all[] = { &POL_FCFS, &POL_SRTF, &POL_RR, &POL_PRIO, &POL_AWMLFQ };
    for (int i = 0; i < 5; i++)
        if (strcmp(name, all[i]->name) == 0) return all[i];
    return NULL;
}
