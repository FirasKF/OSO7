/*
 * metrics.c - per-run metrics and the eight conservation / validity checks.
 * Every run is checked, so a bookkeeping bug shows up as a failed check
 * instead of silently wrong numbers.
 */
#include <stdio.h>
#include <string.h>
#include "report.h"

/* Records one check result; failed check names are collected for printing. */
static void check(Metrics *m, int ok, const char *name)
{
    m->checks_total++;
    if (ok) {
        m->checks_passed++;
    } else if (strlen(m->failed) + strlen(name) + 2 < sizeof m->failed) {
        if (m->failed[0]) strcat(m->failed, ",");
        strcat(m->failed, name);
    }
}

/* Computes averages, utilization, throughput, starvation count and Jain's
 * index from a finished simulation, then runs the eight checks. */
void metrics_compute(const Sim *s, Metrics *m)
{
    memset(m, 0, sizeof *m);
    m->n = s->n;
    m->makespan = s->now;
    m->busy = s->t_busy;
    m->idle = s->t_idle;
    m->sw = s->t_switch;
    m->nswitch = s->nswitch;
    m->npreempt = s->npreempt;

    double sw = 0, st = 0, sr = 0, jx = 0, jx2 = 0, jy = 0, jy2 = 0;
    int all_done = 1, service_ok = 1, time_ok = 1, order_ok = 1;
    long long total_cpu = 0;

    /* Per-process pass: sums for the averages plus per-process checks. */
    for (int i = 0; i < s->n; i++) {
        const Proc *p = &s->procs[i];
        int cpu = 0, tat = p->finish - p->arrival;
        for (int b = 0; b < p->nbursts; b += 2) cpu += p->bursts[b];
        total_cpu += cpu;

        if (p->state != ST_DONE || p->finish < 0) all_done = 0;
        if (p->t_run != cpu) service_ok = 0;
        if (p->t_ready + p->t_run + p->t_io != tat) time_ok = 0;
        if (p->first_run < p->arrival) order_ok = 0;

        sw += p->t_ready;                      /* waiting = time in READY */
        st += tat;                             /* turnaround = finish - arrival */
        sr += p->first_run - p->arrival;       /* response = first run - arrival */
        if (p->t_ready > m->max_total_wait) m->max_total_wait = p->t_ready;
        if (tat > m->max_tat) m->max_tat = tat;
        if (p->first_run - p->arrival > m->max_resp) m->max_resp = p->first_run - p->arrival;
        if (p->max_wait > m->max_wait) m->max_wait = p->max_wait;
        if (p->max_wait > s->cfg.starve) m->starved++;

        double x = tat > 0 ? (double)cpu / tat : 1.0;   /* share of its lifetime spent running */
        jx += x;
        jx2 += x * x;
        /* Same idea without I/O time: how much of the time it wanted the CPU
         * it actually got it. Isolates the scheduler from I/O-heavy jobs. */
        double y = cpu + p->t_ready > 0 ? (double)cpu / (cpu + p->t_ready) : 1.0;
        jy += y;
        jy2 += y * y;
    }

    /* The Gantt slices must cover 0..makespan with no gaps or overlaps. */
    int contiguous = s->ngantt > 0 && s->gantt[0].start == 0 && s->gantt[s->ngantt - 1].end == s->now;
    for (int i = 1; i < s->ngantt; i++)
        if (s->gantt[i].start != s->gantt[i - 1].end) contiguous = 0;

    check(m, all_done, "all-finished");
    check(m, m->busy + m->idle + m->sw == m->makespan, "cpu+idle+switch=makespan");
    check(m, m->busy == total_cpu, "busy=total-cpu");
    check(m, service_ok, "per-process-cpu");
    check(m, time_ok, "ready+run+io=turnaround");
    check(m, order_ok, "no-run-before-arrival");
    check(m, s->errors == 0, "valid-transitions");
    check(m, contiguous, "gantt-contiguous");

    m->avg_wait = sw / s->n;
    m->avg_tat = st / s->n;
    m->avg_resp = sr / s->n;
    m->util = m->makespan ? 100.0 * m->busy / m->makespan : 0;
    m->thru = m->makespan ? 100.0 * s->n / m->makespan : 0;   /* per 100 time units */
    /* Jain's index = (sum x)^2 / (n * sum x^2): 1 = perfectly equal, 1/n = worst. */
    m->jain = jx2 > 0 ? jx * jx / (s->n * jx2) : 1.0;
    m->jain_w = jy2 > 0 ? jy * jy / (s->n * jy2) : 1.0;
}
