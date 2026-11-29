/*
 * main.c - command-line front end.
 *
 * Reads options (from the command line and optional --config files),
 * loads or generates the workload, runs one policy (or all five on the same
 * input with --algo=ALL) and prints the results as text or CSV.
 * Exit code: 0 = success, 1 = bad input or options, or an output file could
 * not be written, 2 = a run failed an invariant check.
 */
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "sim.h"
#include "workload.h"
#include "report.h"

#define MAX_N 100000                 /* largest generated workload */

/* Everything the command line can set. */
typedef struct {
    Config cfg;
    const char *algo, *input, *gen, *save, *csv;
    int n, gantt, table, csv_out;
    unsigned long long seed;
    int depth;                       /* --config nesting (only one level allowed) */
} Opts;

/* Prints the option summary (also shown on any invalid option). */
static void usage(void)
{
    printf(
        "usage: sched --algo=FCFS|SRTF|RR|PRIO|AWMLFQ|ALL (--input=FILE | --gen=TYPE) [options]\n"
        "  --config=FILE    read options from FILE (one key=value per line)\n"
        "  --gen=io|cpu|mixed|stress|phase   generate a workload instead of reading one\n"
        "  --n=N --seed=S --save=FILE        generator size, seed, and where to save it\n"
        "  --quantum=Q      RR quantum (default 4)\n"
        "  --cs=C           context-switch cost (default 1)\n"
        "  --io=serial|parallel  independent I/O or one FIFO device (default parallel)\n"
        "  --queues=4,8,16  AW-MLFQ base quanta, one per queue (top first)\n"
        "  --alpha=A        EWMA weight of the newest burst (default 0.5)\n"
        "  --aging=T --boost=S  AW-MLFQ aging and boost intervals, 0 = off (default 50, 200)\n"
        "  --adapt=on|off   AW-MLFQ adaptive quantum (default on)\n"
        "  --pct=P --window=W --every=K  adaptive quantum: percentile, history size,\n"
        "                   recompute period in bursts (default 80, 20, 10)\n"
        "  --allot=on|off   AW-MLFQ anti-gaming allotment (default on)\n"
        "  --starve=T       report processes that waited longer than T at once (default 100)\n"
        "  --gantt=K        show the first K Gantt slices and I/O periods (default 40, 0 = none)\n"
        "  --table          print the per-process table\n"
        "  --csv=PREFIX     export results to PREFIX_*.csv\n"
        "  --format=text|csv  print the normal report or one CSV summary line per policy\n");
}

/* If argument a has the form "key=value", returns value; otherwise NULL. */
static const char *arg(const char *a, const char *key)
{
    size_t k = strlen(key);
    return strncmp(a, key, k) == 0 && a[k] == '=' ? a + k + 1 : NULL;
}

/* Strict integer parse: the whole value must be a number in int range, so a
 * typo like --cs=l is rejected instead of silently becoming 0. */
static int num(const char *v, const char *name, int *ok)
{
    char *end;
    errno = 0;
    long x = strtol(v, &end, 10);
    if (*v == '\0' || *end != '\0' || errno == ERANGE || x < INT_MIN || x > INT_MAX) {
        fprintf(stderr, "error: %s needs an integer, got '%s'\n", name, v);
        *ok = 0;
        return 0;
    }
    return (int)x;
}

/* Strict real-number parse (for --alpha). */
static double real(const char *v, const char *name, int *ok)
{
    char *end;
    double x = strtod(v, &end);
    if (*v == '\0' || *end != '\0') {
        fprintf(stderr, "error: %s needs a number, got '%s'\n", name, v);
        *ok = 0;
    }
    return x;
}

/* on/off switch. */
static int onoff(const char *v, const char *name, int *ok)
{
    if (strcmp(v, "on") == 0 || strcmp(v, "1") == 0) return 1;
    if (strcmp(v, "off") == 0 || strcmp(v, "0") == 0) return 0;
    fprintf(stderr, "error: %s must be on or off, got '%s'\n", name, v);
    *ok = 0;
    return 0;
}

static int load_config(const char *path, Opts *o);

/* Applies one option. Returns 0 if it was accepted, 1 on error, 2 for --help. */
static int apply(const char *a, Opts *o)
{
    Config *c = &o->cfg;
    const char *v;
    int ok = 1;

    if      ((v = arg(a, "--algo")))    o->algo = v;
    else if ((v = arg(a, "--input")))   o->input = v;
    else if ((v = arg(a, "--gen")))     o->gen = v;
    else if ((v = arg(a, "--save")))    o->save = v;
    else if ((v = arg(a, "--csv")))     o->csv = v;
    else if ((v = arg(a, "--n")))       o->n = num(v, "--n", &ok);
    else if ((v = arg(a, "--quantum"))) c->quantum = num(v, "--quantum", &ok);
    else if ((v = arg(a, "--cs")))      c->cs = num(v, "--cs", &ok);
    else if ((v = arg(a, "--alpha")))   c->alpha = real(v, "--alpha", &ok);
    else if ((v = arg(a, "--aging")))   c->aging = num(v, "--aging", &ok);
    else if ((v = arg(a, "--boost")))   c->boost = num(v, "--boost", &ok);
    else if ((v = arg(a, "--adapt")))   c->adapt = onoff(v, "--adapt", &ok);
    else if ((v = arg(a, "--pct")))     c->pct = num(v, "--pct", &ok);
    else if ((v = arg(a, "--window")))  c->window = num(v, "--window", &ok);
    else if ((v = arg(a, "--every")))   c->every = num(v, "--every", &ok);
    else if ((v = arg(a, "--allot")))   c->allot = onoff(v, "--allot", &ok);
    else if ((v = arg(a, "--starve")))  c->starve = num(v, "--starve", &ok);
    else if ((v = arg(a, "--gantt")))   o->gantt = num(v, "--gantt", &ok);
    else if ((v = arg(a, "--seed"))) {
        char *end;
        errno = 0;
        o->seed = strtoull(v, &end, 10);
        if (*v == '\0' || *v == '-' || *end != '\0' || errno == ERANGE) {
            fprintf(stderr, "error: --seed needs a non-negative integer, got '%s'\n", v);
            ok = 0;
        }
    }
    else if ((v = arg(a, "--io"))) {
        if      (strcmp(v, "parallel") == 0) c->io_parallel = 1;
        else if (strcmp(v, "serial") == 0)   c->io_parallel = 0;
        else { fprintf(stderr, "error: --io must be parallel or serial\n"); ok = 0; }
    }
    else if ((v = arg(a, "--format"))) {
        if      (strcmp(v, "text") == 0) o->csv_out = 0;
        else if (strcmp(v, "csv") == 0)  o->csv_out = 1;
        else { fprintf(stderr, "error: --format must be text or csv\n"); ok = 0; }
    }
    else if ((v = arg(a, "--queues"))) {
        char buf[128];
        snprintf(buf, sizeof buf, "%s", v);
        c->nq = 0;
        for (char *t = strtok(buf, ","); t; t = strtok(NULL, ",")) {
            if (c->nq == MAX_QUEUES) {
                fprintf(stderr, "error: at most %d queues\n", MAX_QUEUES);
                return 1;
            }
            c->q[c->nq++] = num(t, "--queues", &ok);
        }
    }
    else if ((v = arg(a, "--config"))) {
        if (o->depth > 0) { fprintf(stderr, "error: --config cannot be used inside a config file\n"); return 1; }
        return load_config(v, o);
    }
    else if (strcmp(a, "--table") == 0) o->table = 1;
    else if (strcmp(a, "--help") == 0) return 2;
    else { fprintf(stderr, "error: unknown option: %s\n", a); return 1; }
    return ok ? 0 : 1;
}

/* Reads a config file: one option per line, written as key=value or
 * --key=value; '#' starts a comment. Options are applied in file order, so
 * flags given after --config on the command line override the file.
 * The file text is kept in memory because string options point into it. */
static int load_config(const char *path, Opts *o)
{
    char *text = read_text_file(path);
    if (!text) { fprintf(stderr, "error: cannot read config '%s' as a text file\n", path); return 1; }

    int lineno = 0, rc = 0;
    o->depth++;
    for (char *line = text; line && *line && rc == 0; ) {
        char *eol = strchr(line, '\n');
        if (eol) *eol = '\0';
        lineno++;
        char *hash = strchr(line, '#');
        if (hash) *hash = '\0';
        while (*line == ' ' || *line == '\t') line++;          /* trim */
        char *e = line + strlen(line);
        while (e > line && (e[-1] == ' ' || e[-1] == '\t' || e[-1] == '\r')) *--e = '\0';

        if (*line) {
            char opt[512];
            snprintf(opt, sizeof opt, "%s%s", strncmp(line, "--", 2) ? "--" : "", line);
            /* string options must outlive this function: point into text */
            char *keep = line;
            if (strncmp(line, "--", 2) != 0) {
                keep = malloc(strlen(opt) + 1);
                strcpy(keep, opt);
            }
            rc = apply(keep, o);
            if (rc == 2) rc = 0;                    /* --help in a file is ignored */
            if (rc) fprintf(stderr, "  (in %s, line %d)\n", path, lineno);
        }
        line = eol ? eol + 1 : NULL;
    }
    o->depth--;
    return rc;
}

/* Checks the combined option values before anything runs. */
static int validate(const Opts *o)
{
    const Config *c = &o->cfg;
    if (!o->algo || (!o->input && !o->gen)) {
        fprintf(stderr, "error: --algo and one of --input or --gen are required\n");
        return 0;
    }
    if (o->input && o->gen) {
        fprintf(stderr, "error: use either --input or --gen, not both\n");
        return 0;
    }
    /* !(...) rather than < and >: every comparison with NaN is false */
    if (c->quantum <= 0 || c->cs < 0 || c->nq < 1 || !(c->alpha >= 0 && c->alpha <= 1) || o->n <= 0 || o->n > MAX_N) {
        fprintf(stderr, "error: invalid option value (quantum > 0, cs >= 0, 0 <= alpha <= 1, 0 < n <= %d)\n", MAX_N);
        return 0;
    }
    if (c->aging < 0 || c->boost < 0 || c->starve < 0 || o->gantt < 0) {
        fprintf(stderr, "error: aging, boost, starve and gantt must be >= 0\n");
        return 0;
    }
    if (c->quantum > MAX_VALUE || c->cs > MAX_VALUE || c->aging > MAX_VALUE || c->boost > MAX_VALUE) {
        fprintf(stderr, "error: quantum, cs, aging and boost must be at most %d\n", MAX_VALUE);
        return 0;
    }
    if (c->pct < 1 || c->pct > 100 || c->window < 1 || c->window > MAX_WINDOW || c->every < 1) {
        fprintf(stderr, "error: need 1 <= pct <= 100, 1 <= window <= %d, every >= 1\n", MAX_WINDOW);
        return 0;
    }
    for (int i = 0; i < c->nq; i++)
        if (c->q[i] <= 0 || c->q[i] > MAX_VALUE) {
            fprintf(stderr, "error: queue quanta must be between 1 and %d\n", MAX_VALUE);
            return 0;
        }
    return 1;
}

int main(int argc, char **argv)
{
    Opts o = {0};
    o.cfg = default_config();
    o.n = 20;
    o.gantt = 40;
    o.seed = 1;

    /* 1. Read and check the options. */
    for (int i = 1; i < argc; i++) {
        int rc = apply(argv[i], &o);
        if (rc == 2) { usage(); return 0; }
        if (rc) { fprintf(stderr, "run 'sched --help' for the option list\n"); return 1; }
    }
    if (!validate(&o)) return 1;
    const Config *cfg = &o.cfg;

    /* 2. Pick which policies to run (one, or all five). */
    const Policy *all[] = { &POL_FCFS, &POL_SRTF, &POL_RR, &POL_PRIO, &POL_AWMLFQ };
    int first = 0, last = 4;
    if (strcmp(o.algo, "ALL") != 0) {
        const Policy *p = policy_by_name(o.algo);
        if (!p) { fprintf(stderr, "error: unknown policy '%s'\n", o.algo); return 1; }
        for (first = 0; all[first] != p; first++) {}
        last = first;
    }

    /* 3. Load the workload from a file, or generate it from a seed. */
    Proc *procs;
    int np;
    char err[256];
    if (o.input) {
        if (workload_load(o.input, &procs, &np, err, sizeof err) != 0) {
            fprintf(stderr, "error: %s\n", err);
            return 1;
        }
    } else if (workload_generate(o.gen, o.n, o.seed, &procs, &np) != 0) {
        fprintf(stderr, "error: unknown workload type '%s' (use io, cpu, mixed, stress or phase)\n", o.gen);
        return 1;
    }
    if (o.save && workload_save(o.save, procs, np) != 0) {
        fprintf(stderr, "error: could not save workload to '%s'\n", o.save);
        free(procs);
        return 1;
    }

    if (o.csv_out) {
        csv_summary_header(stdout);
    } else {
        printf("Workload: %s (%d processes) | cs=%d | io=%s | RR q=%d | AW-MLFQ q=",
               o.input ? o.input : o.gen, np, cfg->cs, cfg->io_parallel ? "parallel" : "serial", cfg->quantum);
        for (int i = 0; i < cfg->nq; i++) printf(i ? ",%d" : "%d", cfg->q[i]);
        printf(" aging=%d boost=%d alpha=%.2f adapt=%s allot=%s\n\n", cfg->aging, cfg->boost, cfg->alpha,
               cfg->adapt ? "on" : "off", cfg->allot ? "on" : "off");
    }

    /* 4. Run each policy on the same input; full output for a single policy,
     *    one comparison row per policy for ALL. */
    Metrics ms[5];
    int failed = 0;
    for (int i = first; i <= last; i++) {
        Sim s;
        int rc = sim_run(&s, procs, np, cfg, all[i]);
        if (rc == SIM_TOO_LONG) {
            fprintf(stderr, "error: %s: simulated time passed the limit of %d units\n", all[i]->name, MAX_TIME);
            sim_free(&s);
            free(procs);
            return 1;
        }
        if (rc != 0) failed = 1;
        metrics_compute(&s, &ms[i]);
        if (ms[i].checks_passed != ms[i].checks_total) failed = 1;
        if (o.csv_out) {
            csv_summary_row(stdout, all[i]->name, &ms[i]);
        } else if (first == last) {
            printf("=== %s ===\n", all[i]->name);
            if (o.gantt > 0) { print_gantt(&s, o.gantt); print_io(&s, o.gantt); }
            if (o.table) print_procs(&s);
            print_summary(&s, &ms[i]);
        }
        int csv_failed = o.csv && write_csv(o.csv, &s, &ms[i]) != 0;
        sim_free(&s);
        if (csv_failed) {
            fprintf(stderr, "error: could not write CSV files with prefix '%s'\n", o.csv);
            free(procs);
            return 1;
        }
    }

    if (!o.csv_out && first != last) {
        print_compare_header();
        for (int i = first; i <= last; i++) print_compare_row(all[i]->name, &ms[i]);
    }
    free(procs);
    if (failed) fprintf(stderr, "error: a run failed an invariant check\n");
    return failed ? 2 : 0;
}
