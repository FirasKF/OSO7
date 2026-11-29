/* report.h - metrics for one run, and the text / CSV output functions. */
#ifndef REPORT_H
#define REPORT_H

#include <stdio.h>
#include "sim.h"

/* Results of one simulation run (all times in simulated time units). */
typedef struct {
    int n, makespan, busy, idle, sw, nswitch, npreempt;  /* sw = time spent switching */
    double avg_wait, avg_tat, avg_resp;
    int max_total_wait, max_tat, max_resp;   /* largest value over the processes */
    double util, thru;               /* CPU util %, jobs per 100 units */
    double jain;                     /* Jain's index over CPU / turnaround */
    double jain_w;                   /* Jain's index over CPU / (CPU + waiting) */
    int max_wait, starved;           /* longest single wait; processes over --starve */
    int checks_passed, checks_total; /* conservation / validity checks */
    char failed[256];                /* names of failed checks, comma separated */
} Metrics;

/* Fills m from a finished simulation and runs the eight checks (metrics.c). */
void metrics_compute(const Sim *s, Metrics *m);

/* Text output and CSV export (report.c). */
void print_gantt(const Sim *s, int max_slices);       /* first max_slices slices */
void print_io(const Sim *s, int max_periods);         /* I/O periods, one row per process */
void print_procs(const Sim *s);                       /* per-process table */
void print_summary(const Sim *s, const Metrics *m);   /* single-policy summary */
void print_compare_header(void);                      /* --algo=ALL table */
void print_compare_row(const char *label, const Metrics *m);
int  write_csv(const char *prefix, const Sim *s, const Metrics *m);  /* 0 on success */

/* One summary line per run in CSV form (used by --format=csv and write_csv). */
void csv_summary_header(FILE *f);
void csv_summary_row(FILE *f, const char *policy, const Metrics *m);

#endif
