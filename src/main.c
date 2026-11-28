/*
 * main.c - command-line front end.
 *
 * Parses the options, loads or generates the workload, runs one policy (or
 * all five on the same input with --algo=ALL) and prints the results.
 * Exit code is non-zero if any run fails one of the invariant checks.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "sim.h"
#include "workload.h"
#include "report.h"

/* Prints the option summary (also shown on any invalid option). */
static void usage(void)
{
    printf(
        "usage: sched --algo=FCFS|SRTF|RR|PRIO|AWMLFQ|ALL (--input=FILE | --gen=TYPE) [options]\n"
        "  --gen=io|cpu|mixed|stress|phase   generate a workload instead of reading one\n"
        "  --n=N --seed=S --save=FILE        generator size, seed, and where to save it\n"
        "  --quantum=Q      RR quantum (default 4)\n"
        "  --cs=C           context-switch cost (default 1)\n"
        "  --io=serial|parallel  independent I/O or one FIFO device (default parallel)\n"
        "  --queues=4,8,16  AW-MLFQ quanta, one per queue\n"
        "  --alpha=A        EWMA weight (default 0.5)\n"
        "  --aging=T --boost=S  AW-MLFQ aging and boost intervals, 0 = off (default 50, 200)\n"
        "  --starve=T       report processes that waited longer than T at once (default 100)\n"
        "  --gantt=K        show the first K Gantt slices (default 40, 0 = none)\n"
        "  --table          print the per-process table\n"
        "  --csv=PREFIX     export results to PREFIX_*.csv\n");
}

/* If argument a has the form "key=value", returns value; otherwise NULL. */
static const char *arg(const char *a, const char *key)
{
    size_t k = strlen(key);
    return strncmp(a, key, k) == 0 && a[k] == '=' ? a + k + 1 : NULL;
}

/* Strict integer parse: the whole value must be a number, so a typo like
 * --cs=l is rejected instead of silently becoming 0. */
static int num(const char *v, const char *name, int *ok)
{
    char *end;
    long x = strtol(v, &end, 10);
    if (*v == '\0' || *end != '\0') {
        fprintf(stderr, "error: %s needs an integer, got '%s'\n", name, v);
        *ok = 0;
    }
    return (int)x;
}

int main(int argc, char **argv)
{
    Config cfg = default_config();
    const char *algo = NULL, *input = NULL, *gen = NULL, *save = NULL, *csv = NULL, *v;
    int n = 20, gantt = 40, table = 0;
    unsigned long long seed = 1;
    int ok = 1;                      /* cleared by num() on a bad number */

    /* 1. Read the options. */
    for (int i = 1; i < argc; i++) {
        const char *a = argv[i];
        if      ((v = arg(a, "--algo")))    algo = v;
        else if ((v = arg(a, "--input")))   input = v;
        else if ((v = arg(a, "--gen")))     gen = v;
        else if ((v = arg(a, "--save")))    save = v;
        else if ((v = arg(a, "--csv")))     csv = v;
        else if ((v = arg(a, "--n")))       n = num(v, "--n", &ok);
        else if ((v = arg(a, "--seed")))    seed = strtoull(v, NULL, 10);
        else if ((v = arg(a, "--quantum"))) cfg.quantum = num(v, "--quantum", &ok);
        else if ((v = arg(a, "--cs")))      cfg.cs = num(v, "--cs", &ok);
        else if ((v = arg(a, "--alpha")))   cfg.alpha = atof(v);
        else if ((v = arg(a, "--aging")))   cfg.aging = num(v, "--aging", &ok);
        else if ((v = arg(a, "--boost")))   cfg.boost = num(v, "--boost", &ok);
        else if ((v = arg(a, "--starve")))  cfg.starve = num(v, "--starve", &ok);
        else if ((v = arg(a, "--gantt")))   gantt = num(v, "--gantt", &ok);
        else if ((v = arg(a, "--io"))) {
            if      (strcmp(v, "parallel") == 0) cfg.io_parallel = 1;
            else if (strcmp(v, "serial") == 0)   cfg.io_parallel = 0;
            else { fprintf(stderr, "error: --io must be parallel or serial\n"); return 1; }
        }
        else if ((v = arg(a, "--queues"))) {
            char buf[128];
            snprintf(buf, sizeof buf, "%s", v);
            cfg.nq = 0;
            for (char *t = strtok(buf, ","); t && cfg.nq < MAX_QUEUES; t = strtok(NULL, ","))
                cfg.q[cfg.nq++] = num(t, "--queues", &ok);
        }
        else if (strcmp(a, "--table") == 0) table = 1;
        else if (strcmp(a, "--help") == 0) { usage(); return 0; }
        else { fprintf(stderr, "unknown option: %s\n", a); usage(); return 1; }
    }

    /* 2. Validate them before running anything. */
    if (!ok) return 1;
    if (!algo || (!input && !gen)) { usage(); return 1; }
    if (cfg.quantum <= 0 || cfg.cs < 0 || cfg.nq < 1 || cfg.alpha < 0 || cfg.alpha > 1 || n <= 0) {
        fprintf(stderr, "invalid option value (quantum > 0, cs >= 0, 0 <= alpha <= 1, n > 0)\n");
        return 1;
    }
    if (cfg.aging < 0 || cfg.boost < 0 || cfg.starve < 0 || gantt < 0) {
        fprintf(stderr, "invalid option value (aging, boost, starve and gantt must be >= 0)\n");
        return 1;
    }
    for (int i = 0; i < cfg.nq; i++)
        if (cfg.q[i] <= 0) { fprintf(stderr, "queue quanta must be positive\n"); return 1; }

    /* 3. Load the workload from a file, or generate it from a seed. */
    Proc *procs;
    int np;
    char err[256];
    if (input) {
        if (workload_load(input, &procs, &np, err, sizeof err) != 0) {
            fprintf(stderr, "error: %s\n", err);
            return 1;
        }
    } else if (workload_generate(gen, n, seed, &procs, &np) != 0) {
        fprintf(stderr, "error: unknown workload type '%s'\n", gen);
        return 1;
    }
    if (save && workload_save(save, procs, np) != 0)
        fprintf(stderr, "warning: could not save workload to %s\n", save);

    /* 4. Pick which policies to run (one, or all five). */
    const Policy *all[] = { &POL_FCFS, &POL_SRTF, &POL_RR, &POL_PRIO, &POL_AWMLFQ };
    int first = 0, last = 4;
    if (strcmp(algo, "ALL") != 0) {
        const Policy *p = policy_by_name(algo);
        if (!p) { fprintf(stderr, "error: unknown policy '%s'\n", algo); return 1; }
        for (first = 0; all[first] != p; first++) {}
        last = first;
    }

    printf("Workload: %s (%d processes) | cs=%d | io=%s | RR q=%d | AW-MLFQ q=",
           input ? input : gen, np, cfg.cs, cfg.io_parallel ? "parallel" : "serial", cfg.quantum);
    for (int i = 0; i < cfg.nq; i++) printf(i ? ",%d" : "%d", cfg.q[i]);
    printf(" aging=%d boost=%d alpha=%.2f\n\n", cfg.aging, cfg.boost, cfg.alpha);

    /* 5. Run each policy on the same input; full output for a single policy,
     *    one comparison row per policy for ALL. */
    Metrics ms[5];
    int failed = 0;
    for (int i = first; i <= last; i++) {
        Sim s;
        if (sim_run(&s, procs, np, &cfg, all[i]) != 0) failed = 1;
        metrics_compute(&s, &ms[i]);
        if (ms[i].checks_passed != ms[i].checks_total) failed = 1;
        if (first == last) {
            printf("=== %s ===\n", all[i]->name);
            if (gantt > 0) print_gantt(&s, gantt);
            if (table) print_procs(&s);
            print_summary(&s, &ms[i]);
        }
        if (csv && write_csv(csv, &s, &ms[i]) != 0)
            fprintf(stderr, "warning: could not write CSV with prefix %s\n", csv);
        sim_free(&s);
    }

    if (first != last) {
        print_compare_header();
        for (int i = first; i <= last; i++) print_compare_row(all[i]->name, &ms[i]);
    }
    free(procs);
    return failed;
}
