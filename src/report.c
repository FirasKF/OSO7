/*
 * report.c - text output (ASCII Gantt chart, per-process table, summary,
 * comparison table) and CSV export for the Phase 3 Python charts.
 */
#include <stdio.h>
#include <string.h>
#include "report.h"

#define ROW_WIDTH 78   /* wrap the Gantt chart at this many characters */

/* Label shown in a Gantt cell: process ID, "idle" or "cs" (context switch). */
static void slice_label(const Slice *g, char *buf, size_t len)
{
    if (g->pid == -1)      snprintf(buf, len, "idle");
    else if (g->pid == -2) snprintf(buf, len, "cs");
    else                   snprintf(buf, len, "P%d", g->pid);
}

/* Textbook-style chart: one cell per slice, start times underneath. */
void print_gantt(const Sim *s, int max_slices)
{
    int count = s->ngantt < max_slices ? s->ngantt : max_slices;
    char bar[ROW_WIDTH + 16], times[ROW_WIDTH + 16];
    int i = 0;

    printf("Gantt chart (cs = context switch):\n");
    while (i < count) {
        int pos = 0;
        bar[0] = '\0';
        times[0] = '\0';
        /* Fill one row: each cell is centered, start time printed under it. */
        while (i < count) {
            char label[16];
            slice_label(&s->gantt[i], label, sizeof label);
            int l = (int)strlen(label), w = l + 2 < 5 ? 5 : l + 2, left = (w - l) / 2;
            if (pos + w + 1 > ROW_WIDTH && pos > 0) break;
            pos += sprintf(bar + strlen(bar), "|%*s%s%*s", left, "", label, w - l - left, "");
            sprintf(times + strlen(times), "%-*d", w + 1, s->gantt[i].start);
            i++;
        }
        printf("  %s|\n  %s%d\n", bar, times, s->gantt[i - 1].end);
    }
    if (s->ngantt > count)
        printf("  ... %d more slices (full timeline in the CSV export)\n", s->ngantt - count);
}

/* I/O periods under the Gantt chart: one row per process, in time order.
 * Stops after max_periods periods, like the chart itself. */
void print_io(const Sim *s, int max_periods)
{
    int shown = 0;
    if (s->nio == 0) return;
    printf("I/O periods (start-end):\n");
    for (int i = 0; i < s->n && shown < max_periods; i++) {
        int pos = 0;
        for (int k = 0; k < s->nio && shown < max_periods; k++) {
            if (s->io[k].pid != s->procs[i].pid) continue;
            char cell[32];
            int w = snprintf(cell, sizeof cell, "  %d-%d", s->io[k].start, s->io[k].end);
            if (pos == 0)                  pos = printf("  P%-5d", s->procs[i].pid);
            else if (pos + w > ROW_WIDTH)  pos = printf("\n  %6s", "") - 1;
            pos += printf("%s", cell);
            shown++;
        }
        if (pos > 0) printf("\n");
    }
    if (shown < s->nio)
        printf("  ... %d more periods (all of them in the CSV export)\n", s->nio - shown);
}

/* Per-process results table (--table). */
void print_procs(const Sim *s)
{
    printf("%5s %6s %5s %6s %6s %6s %6s %6s %6s %7s\n",
           "PID", "Arrive", "Prio", "CPU", "Finish", "TAT", "Wait", "Resp", "IO", "MaxWait");
    for (int i = 0; i < s->n; i++) {
        const Proc *p = &s->procs[i];
        printf("%5d %6d %5d %6d %6d %6d %6d %6d %6d %7d\n",
               p->pid, p->arrival, p->priority, p->t_run, p->finish, p->finish - p->arrival,
               p->t_ready, p->first_run - p->arrival, p->t_io, p->max_wait);
    }
}

/* Summary for a single-policy run, including the result of the checks. */
void print_summary(const Sim *s, const Metrics *m)
{
    printf("Avg waiting %.2f | Avg turnaround %.2f | Avg response %.2f\n",
           m->avg_wait, m->avg_tat, m->avg_resp);
    printf("Max waiting %d | Max turnaround %d | Max response %d\n", m->max_total_wait, m->max_tat, m->max_resp);
    printf("Makespan %d = busy %d + idle %d + switching %d | CPU util %.1f%% | Throughput %.2f /100t\n",
           m->makespan, m->busy, m->idle, m->sw, m->util, m->thru);
    printf("Context switches %d | Preemptions %d | Max single wait %d | Starved (wait > %d) %d\n",
           m->nswitch, m->npreempt, m->max_wait, s->cfg.starve, m->starved);
    printf("Jain's index: %.3f over CPU/turnaround, %.3f over CPU/(CPU+waiting)\n", m->jain, m->jain_w);
    if (s->pol == &POL_AWMLFQ) {
        printf("AW-MLFQ quanta: start ");
        for (int l = 0; l < s->cfg.nq; l++) printf(l ? ",%d" : "%d", s->cfg.q[l]);
        printf(" -> end ");
        for (int l = 0; l < s->cfg.nq; l++) printf(l ? ",%d" : "%d", s->qcur[l]);
        if (s->cfg.adapt)
            printf(" (adaptive: p%d of last %d bursts, recomputed %d times)", s->cfg.pct, s->cfg.window, s->nadapt);
        else
            printf(" (fixed)");
        printf(" | allotment %s\n", s->cfg.allot ? "on" : "off");
    }
    if (m->checks_passed == m->checks_total)
        printf("Checks: all %d passed\n", m->checks_total);
    else
        printf("Checks: %d/%d passed, FAILED: %s\n", m->checks_passed, m->checks_total, m->failed);
}

/* Header and one row per policy for the --algo=ALL comparison table. */
void print_compare_header(void)
{
    printf("%-8s %8s %8s %8s %8s %6s %6s %5s %7s %6s %6s %7s\n",
           "Policy", "AvgWait", "AvgTAT", "AvgResp", "MaxWait", "Util%", "Thru", "CS", "Starved", "Jain", "JainW", "Checks");
}

void print_compare_row(const char *label, const Metrics *m)
{
    printf("%-8s %8.2f %8.2f %8.2f %8d %6.1f %6.2f %5d %7d %6.3f %6.3f %4d/%d\n",
           label, m->avg_wait, m->avg_tat, m->avg_resp, m->max_wait, m->util, m->thru,
           m->nswitch, m->starved, m->jain, m->jain_w, m->checks_passed, m->checks_total);
}

/* Summary CSV columns. checks_ok is 1 when every invariant check passed. */
void csv_summary_header(FILE *f)
{
    fprintf(f, "policy,avg_wait,avg_tat,avg_resp,max_wait,util,throughput,switches,preemptions,"
               "starved,jain,jain_w,makespan,switch_time,checks_ok,max_total_wait,max_tat,max_resp\n");
}

void csv_summary_row(FILE *f, const char *policy, const Metrics *m)
{
    fprintf(f, "%s,%.3f,%.3f,%.3f,%d,%.2f,%.3f,%d,%d,%d,%.4f,%.4f,%d,%d,%d,%d,%d,%d\n", policy, m->avg_wait,
            m->avg_tat, m->avg_resp, m->max_wait, m->util, m->thru, m->nswitch, m->npreempt, m->starved,
            m->jain, m->jain_w, m->makespan, m->sw, m->checks_passed == m->checks_total,
            m->max_total_wait, m->max_tat, m->max_resp);
}

/* Writes <prefix>_procs.csv, _gantt.csv and _io.csv, and appends to <prefix>_summary.csv. */
int write_csv(const char *prefix, const Sim *s, const Metrics *m)
{
    char path[512];
    FILE *f;

    snprintf(path, sizeof path, "%s_%s_procs.csv", prefix, s->pol->name);
    if (!(f = fopen(path, "w"))) return -1;
    fprintf(f, "pid,arrival,priority,cpu,io,finish,turnaround,waiting,response,max_wait\n");
    for (int i = 0; i < s->n; i++) {
        const Proc *p = &s->procs[i];
        fprintf(f, "%d,%d,%d,%d,%d,%d,%d,%d,%d,%d\n", p->pid, p->arrival, p->priority, p->t_run,
                p->t_io, p->finish, p->finish - p->arrival, p->t_ready, p->first_run - p->arrival, p->max_wait);
    }
    fclose(f);

    snprintf(path, sizeof path, "%s_%s_gantt.csv", prefix, s->pol->name);
    if (!(f = fopen(path, "w"))) return -1;
    fprintf(f, "start,end,pid\n");
    for (int i = 0; i < s->ngantt; i++)
        fprintf(f, "%d,%d,%d\n", s->gantt[i].start, s->gantt[i].end, s->gantt[i].pid);
    fclose(f);

    snprintf(path, sizeof path, "%s_%s_io.csv", prefix, s->pol->name);
    if (!(f = fopen(path, "w"))) return -1;
    fprintf(f, "start,end,pid\n");
    for (int i = 0; i < s->nio; i++)
        fprintf(f, "%d,%d,%d\n", s->io[i].start, s->io[i].end, s->io[i].pid);
    fclose(f);

    /* AW-MLFQ only: every change of a queue's quantum (starting values at t=0). */
    if (s->pol == &POL_AWMLFQ) {
        snprintf(path, sizeof path, "%s_%s_quanta.csv", prefix, s->pol->name);
        if (!(f = fopen(path, "w"))) return -1;
        fprintf(f, "time,queue,quantum\n");
        for (int i = 0; i < s->nqtrace; i++)
            fprintf(f, "%d,%d,%d\n", s->qtrace[i].time, s->qtrace[i].level, s->qtrace[i].quantum);
        fclose(f);
    }

    snprintf(path, sizeof path, "%s_summary.csv", prefix);
    int fresh = (f = fopen(path, "r")) == NULL;
    if (f) fclose(f);
    if (!(f = fopen(path, "a"))) return -1;
    if (fresh) csv_summary_header(f);
    csv_summary_row(f, s->pol->name, m);
    fclose(f);
    return 0;
}
