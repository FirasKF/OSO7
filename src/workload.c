/*
 * workload.c - reading, validating, saving and generating workloads.
 */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "workload.h"

/* Parses a whole workload text, one process per line. Every value is
 * validated and the first problem is reported with its line number. */
int workload_parse(const char *text, Proc **out, int *n, char *err, size_t errlen)
{
    int cap = 16, cnt = 0, lineno = 0;
    Proc *ps = malloc(cap * sizeof(Proc));
    const char *line = text;

    while (*line) {
        const char *eol = strchr(line, '\n');
        size_t len = eol ? (size_t)(eol - line) : strlen(line);
        char buf[1024];
        lineno++;
        if (len >= sizeof buf) {
            snprintf(err, errlen, "line %d: line too long", lineno);
            goto fail;
        }
        memcpy(buf, line, len);
        buf[len] = '\0';
        char *hash = strchr(buf, '#');            /* strip comments */
        if (hash) *hash = '\0';

        /* Split the line into integers: pid, arrival, priority, bursts... */
        long v[MAX_BURSTS + 3];
        int k = 0;
        char *tok = strtok(buf, " \t\r,");
        while (tok) {
            char *end;
            if (k == MAX_BURSTS + 3) {
                snprintf(err, errlen, "line %d: more than %d bursts", lineno, MAX_BURSTS);
                goto fail;
            }
            long limit = k == 1 ? MAX_TIME : MAX_VALUE;   /* an arrival is a clock time */
            errno = 0;
            v[k] = strtol(tok, &end, 10);
            if (*end) {
                snprintf(err, errlen, "line %d: '%s' is not an integer", lineno, tok);
                goto fail;
            }
            if (errno == ERANGE || v[k] > limit || v[k] < -limit) {
                snprintf(err, errlen, "line %d: '%s' is out of range (largest value is %ld)", lineno, tok, limit);
                goto fail;
            }
            k++;
            tok = strtok(NULL, " \t\r,");
        }

        if (k > 0) {                              /* blank lines are skipped */
            int nb = k - 3;
            if (nb < 1 || nb % 2 == 0) {
                snprintf(err, errlen, "line %d: need pid, arrival, priority and an odd number of bursts (CPU first and last)", lineno);
                goto fail;
            }
            if (v[0] <= 0) { snprintf(err, errlen, "line %d: pid must be positive", lineno); goto fail; }
            if (v[1] < 0)  { snprintf(err, errlen, "line %d: arrival must be >= 0", lineno); goto fail; }
            if (v[2] < 0)  { snprintf(err, errlen, "line %d: priority must be >= 0", lineno); goto fail; }
            for (int i = 0; i < cnt; i++)
                if (ps[i].pid == v[0]) { snprintf(err, errlen, "line %d: duplicate pid %ld", lineno, v[0]); goto fail; }
            for (int i = 3; i < k; i++)
                if (v[i] <= 0) { snprintf(err, errlen, "line %d: bursts must be positive", lineno); goto fail; }

            if (cnt == cap) ps = realloc(ps, (cap *= 2) * sizeof(Proc));
            Proc *p = &ps[cnt++];
            memset(p, 0, sizeof *p);
            p->pid = (int)v[0];
            p->arrival = (int)v[1];
            p->priority = (int)v[2];
            p->nbursts = nb;
            for (int i = 0; i < nb; i++) p->bursts[i] = (int)v[3 + i];
        }
        line = eol ? eol + 1 : line + len;
    }

    if (cnt == 0) {
        snprintf(err, errlen, "workload has no processes");
        goto fail;
    }
    *out = ps;
    *n = cnt;
    return 0;
fail:
    free(ps);
    return -1;
}

/* Reads a file in chunks until end of file. Asking for the size first would
 * not work for pipes, and on Linux a directory can be opened but not read. A
 * NUL byte means it is not a text file (parsing would silently stop there). */
char *read_text_file(const char *path)
{
    FILE *f = fopen(path, "rb");
    if (!f) return NULL;
    size_t cap = 4096, len = 0, got;
    char *text = malloc(cap);
    while ((got = fread(text + len, 1, cap - len - 1, f)) > 0) {
        len += got;
        if (len + 1 == cap) text = realloc(text, cap *= 2);
    }
    int bad = ferror(f);
    fclose(f);
    text[len] = '\0';
    if (bad || strlen(text) != len) {
        free(text);
        return NULL;
    }
    return text;
}

/* Reads a workload file into memory and parses it. */
int workload_load(const char *path, Proc **out, int *n, char *err, size_t errlen)
{
    char *text = read_text_file(path);
    if (!text) {
        snprintf(err, errlen, "cannot read '%s' as a text file", path);
        return -1;
    }
    int rc = workload_parse(text, out, n, err, errlen);
    free(text);
    return rc;
}

/* Writes processes in the same text format, so a generated workload can be
 * saved and replayed later (--save). */
int workload_save(const char *path, const Proc *p, int n)
{
    FILE *f = fopen(path, "w");
    if (!f) return -1;
    fprintf(f, "# pid arrival priority cpu io cpu ... cpu\n");
    for (int i = 0; i < n; i++) {
        fprintf(f, "%d %d %d", p[i].pid, p[i].arrival, p[i].priority);
        for (int b = 0; b < p[i].nbursts; b++) fprintf(f, " %d", p[i].bursts[b]);
        fprintf(f, "\n");
    }
    fclose(f);
    return 0;
}

/* ---------- generator ---------- */

/* splitmix64: own PRNG so results do not depend on the C library's rand(). */
static unsigned long long rng;

static unsigned long long next_u64(void)
{
    unsigned long long z = (rng += 0x9E3779B97F4A7C15ULL);
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
    return z ^ (z >> 31);
}

/* Uniform random integer in [lo, hi]. */
static int rnd(int lo, int hi)
{
    return lo + (int)(next_u64() % (unsigned long long)(hi - lo + 1));
}

/* Fills in one process's burst list.
 * kind: 0 = I/O-bound, 1 = CPU-bound, 2 = short then long, 3 = long then short
 * Short CPU bursts are 1-4 units, long ones 20-60. Kinds 2 and 3 switch
 * behaviour halfway through, for the phase-change workload. */
static void make_bursts(Proc *p, int kind)
{
    int ncpu = kind == 0 ? rnd(4, 8) : kind == 1 ? rnd(2, 4) : 6;
    p->nbursts = 2 * ncpu - 1;
    for (int i = 0; i < ncpu; i++) {
        int longb = kind == 1 || (kind == 2 && i >= ncpu / 2) || (kind == 3 && i < ncpu / 2);
        p->bursts[2 * i] = longb ? rnd(20, 60) : rnd(1, 4);
        if (i < ncpu - 1) p->bursts[2 * i + 1] = longb ? rnd(4, 10) : rnd(6, 20);
    }
}

/* Generates n processes of the given type from a seed. Arrivals are spaced
 * so the CPU load is close to a target (see load[] below), except the
 * CPU-bound batch, which arrives close together to show the convoy effect.
 * Returns -1 for an unknown type. */
int workload_generate(const char *type, int n, unsigned long long seed, Proc **out, int *nout)
{
    int mode;
    if      (strcmp(type, "io") == 0)     mode = 0;
    else if (strcmp(type, "cpu") == 0)    mode = 1;
    else if (strcmp(type, "mixed") == 0)  mode = 2;
    else if (strcmp(type, "stress") == 0) mode = 3;
    else if (strcmp(type, "phase") == 0)  mode = 4;
    else return -1;

    /* Target CPU load in percent; the gap after a job is random with mean cpu*100/load. */
    static const int load[] = { 70, 0, 90, 110, 90 };

    rng = seed;
    Proc *ps = calloc(n, sizeof(Proc));
    int t = 0, group_left = 0, group_cpu = 0;

    for (int i = 0; i < n; i++) {
        Proc *p = &ps[i];
        p->pid = i + 1;
        p->priority = rnd(0, 9);

        /* io/cpu: one kind; phase: kinds 2-3; mixed/stress: half I/O, half CPU */
        int kind;
        if (mode == 0 || mode == 1) kind = mode;
        else if (mode == 4)         kind = 2 + (int)(next_u64() % 2);
        else                        kind = (int)(next_u64() % 2);
        make_bursts(p, kind);

        int cpu = 0;
        for (int b = 0; b < p->nbursts; b += 2) cpu += p->bursts[b];

        if (mode == 3) {                 /* stress: groups of 8-15 arrive on the same tick */
            if (group_left == 0) {
                if (i > 0) t += rnd(group_cpu * 70, group_cpu * 130) / load[mode];
                group_left = rnd(8, 15);
                group_cpu = 0;
            }
            group_left--;
            group_cpu += cpu;
            p->arrival = t;
        } else {
            p->arrival = t;
            t += mode == 1 ? rnd(0, 8) : rnd(0, 2 * cpu * 100 / load[mode]);  /* cpu = batch */
        }
    }
    *out = ps;
    *nout = n;
    return 0;
}
