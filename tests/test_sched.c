/* Hand-checked scheduling cases, input validation, and invariant sweeps. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "sim.h"
#include "workload.h"
#include "report.h"

static int passed, failed;

#define EXPECT(cond, ...) do { if (cond) passed++; else { failed++; \
    printf("  FAIL %s:%d: ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)

static Proc *load(const char *text, int *n)
{
    Proc *p;
    char err[256];
    if (workload_parse(text, &p, n, err, sizeof err) != 0) {
        printf("  bad test workload: %s\n", err);
        exit(1);
    }
    return p;
}

static const Proc *find(const Sim *s, int pid)
{
    for (int i = 0; i < s->n; i++)
        if (s->procs[i].pid == pid) return &s->procs[i];
    return NULL;
}

/* Runs one case with cs = 0 unless given, and checks the invariants every time. */
static void run(Sim *s, Metrics *m, const char *text, const Policy *pol, Config cfg)
{
    int n;
    Proc *p = load(text, &n);
    sim_run(s, p, n, &cfg, pol);
    metrics_compute(s, m);
    EXPECT(m->checks_passed == m->checks_total, "%s invariants failed: %s", pol->name, m->failed);
    free(p);
}

static Config cfg0(void)
{
    Config c = default_config();
    c.cs = 0;
    return c;
}

static void test_fcfs_convoy(void)
{
    Sim s; Metrics m;
    run(&s, &m, "1 0 0 24\n2 0 0 3\n3 0 0 3\n", &POL_FCFS, cfg0());
    EXPECT(find(&s, 1)->t_ready == 0 && find(&s, 2)->t_ready == 24 && find(&s, 3)->t_ready == 27,
           "FCFS waits should be 0, 24, 27");
    EXPECT(m.avg_wait == 17.0, "FCFS avg wait %.2f, expected 17", m.avg_wait);
    sim_free(&s);
}

static void test_rr(void)
{
    Sim s; Metrics m;
    run(&s, &m, "1 0 0 24\n2 0 0 3\n3 0 0 3\n", &POL_RR, cfg0());
    EXPECT(find(&s, 1)->t_ready == 6 && find(&s, 2)->t_ready == 4 && find(&s, 3)->t_ready == 7,
           "RR q=4 waits should be 6, 4, 7");
    EXPECT(find(&s, 3)->first_run == 7, "RR P3 should first run at 7");
    EXPECT(m.nswitch == 4, "RR switches %d, expected 4", m.nswitch);
    sim_free(&s);
}

static void test_srtf(void)
{
    Sim s; Metrics m;
    run(&s, &m, "1 0 0 8\n2 1 0 4\n3 2 0 9\n4 3 0 5\n", &POL_SRTF, cfg0());
    EXPECT(m.avg_wait == 6.5, "SRTF avg wait %.2f, expected 6.5", m.avg_wait);
    EXPECT(find(&s, 1)->finish == 17 && find(&s, 3)->finish == 26, "SRTF finish times");
    sim_free(&s);
}

static void test_priority(void)
{
    Sim s; Metrics m;
    run(&s, &m, "1 0 3 5\n2 1 1 3\n3 2 2 2\n", &POL_PRIO, cfg0());
    EXPECT(find(&s, 1)->finish == 10 && find(&s, 2)->finish == 4 && find(&s, 3)->finish == 6,
           "PRIO finish should be 10, 4, 6");
    EXPECT(m.npreempt == 1, "PRIO preemptions %d, expected 1", m.npreempt);
    sim_free(&s);
}

static void test_io_and_switch_cost(void)
{
    Sim s; Metrics m;
    Config c = cfg0();
    c.cs = 1;
    run(&s, &m, "1 0 0 3 4 2\n", &POL_FCFS, c);
    EXPECT(find(&s, 1)->finish == 10, "finish %d, expected 10", find(&s, 1)->finish);
    EXPECT(m.busy == 5 && m.idle == 4 && m.sw == 1, "busy/idle/switch %d/%d/%d, expected 5/4/1", m.busy, m.idle, m.sw);
    sim_free(&s);
}

static void test_io_device(void)
{
    Sim s; Metrics m;
    const char *w = "1 0 0 2 5 1\n2 0 0 2 5 1\n";
    Config serial = cfg0();
    serial.io_parallel = 0;
    run(&s, &m, w, &POL_FCFS, serial);
    EXPECT(find(&s, 2)->finish == 13, "serial I/O: P2 finish %d, expected 13", find(&s, 2)->finish);
    sim_free(&s);

    Config c = cfg0();
    c.io_parallel = 1;
    run(&s, &m, w, &POL_FCFS, c);
    EXPECT(find(&s, 2)->finish == 10, "parallel I/O: P2 finish %d, expected 10", find(&s, 2)->finish);
    sim_free(&s);
}

static void test_idle_gap(void)
{
    Sim s; Metrics m;
    run(&s, &m, "1 5 0 3\n", &POL_FCFS, cfg0());
    EXPECT(find(&s, 1)->finish == 8 && m.idle == 5, "idle gap: finish 8 and idle 5");
    sim_free(&s);
}

static void test_mlfq_demotion(void)
{
    Sim s; Metrics m;
    Config c = cfg0();
    c.aging = c.boost = 0;
    run(&s, &m, "1 0 0 30\n", &POL_AWMLFQ, c);
    EXPECT(find(&s, 1)->finish == 30 && find(&s, 1)->level == 2, "one CPU-bound job ends in the bottom queue");
    sim_free(&s);
}

static void test_mlfq_preempt_keeps_quantum(void)
{
    Sim s; Metrics m;
    Config c = cfg0();
    c.aging = c.boost = 0;
    /* P1 is demoted at 4, preempted by P2 at 6, then resumes with its leftover quantum. */
    run(&s, &m, "1 0 0 10\n2 6 0 2\n", &POL_AWMLFQ, c);
    EXPECT(find(&s, 2)->finish == 8 && find(&s, 1)->finish == 12, "P2 finish 8, P1 finish 12");
    EXPECT(m.npreempt == 1, "preemptions %d, expected 1", m.npreempt);
    sim_free(&s);
}

static void test_mlfq_classification(void)
{
    Sim s; Metrics m;
    Config c = cfg0();
    c.aging = c.boost = 0;
    /* tau starts at q0 = 4; alpha = 0.5. Short bursts keep tau <= 4, long ones push it past 8. */
    run(&s, &m, "1 0 0 2 5 2 5 2\n2 0 0 20 5 20\n", &POL_AWMLFQ, c);
    EXPECT(find(&s, 1)->level == 0, "short-burst job should stay in queue 0, got %d", find(&s, 1)->level);
    EXPECT(find(&s, 2)->level == 2, "long-burst job should be in queue 2, got %d", find(&s, 2)->level);
    sim_free(&s);
}

/* One long low-priority job against a stream of short jobs that keeps the CPU full. */
static void test_starvation_stream(void)
{
    char text[8192];
    int len = sprintf(text, "1 0 9 100\n");
    for (int i = 0; i < 100; i++)
        len += sprintf(text + len, "%d %d 0 3\n", i + 2, 1 + 3 * i);

    Sim s; Metrics m;
    run(&s, &m, text, &POL_PRIO, cfg0());
    int prio_wait = find(&s, 1)->max_wait;
    sim_free(&s);

    run(&s, &m, text, &POL_AWMLFQ, cfg0());
    int mlfq_wait = find(&s, 1)->max_wait, mlfq_finish = find(&s, 1)->finish;
    sim_free(&s);

    printf("  starvation stream: long job max wait PRIO=%d, AWMLFQ=%d (finish %d)\n",
           prio_wait, mlfq_wait, mlfq_finish);
    EXPECT(prio_wait >= 290, "PRIO should starve the long job (max wait %d)", prio_wait);
    EXPECT(mlfq_wait <= 60, "AW-MLFQ aging should bound the long job's wait (max wait %d)", mlfq_wait);
}

static void test_bad_input(void)
{
    const char *bad[] = {
        "1 0 0 5 3\n",          /* ends with I/O */
        "1 -2 0 5\n",           /* negative arrival */
        "1 0 0 5\n1 3 0 2\n",   /* duplicate pid */
        "1 0 0 5x\n",           /* not a number */
        "1 0 0 0\n",            /* zero burst */
        "# only a comment\n",   /* empty */
        "1 0\n",                /* missing fields */
        "0 0 0 5\n",            /* pid not positive */
        "1 0 -1 5\n",           /* negative priority */
        "1 0 0 1000001\n",      /* burst just over MAX_VALUE */
        "1 0 0 99999999999\n",  /* does not even fit in an int */
        "9999999999 0 0 5\n",   /* pid out of range */
        "1 1000000001 0 5\n",   /* arrival after MAX_TIME */
    };
    for (int i = 0; i < (int)(sizeof bad / sizeof bad[0]); i++) {
        Proc *p;
        int n;
        char err[256] = "";
        int rc = workload_parse(bad[i], &p, &n, err, sizeof err);
        EXPECT(rc != 0 && err[0], "bad input %d should be rejected", i);
        if (rc == 0) free(p);
    }
    Proc *p;
    int n;
    char err[256];
    EXPECT(workload_parse("# comment\n\n1 0 2 3 4 5  # trailing\r\n", &p, &n, err, sizeof err) == 0 && n == 1
           && p[0].nbursts == 3, "valid input with comments and CRLF should parse");
    free(p);
}

/* Largest accepted inputs: MAX_TIME / MAX_VALUE in a field, MAX_BURSTS - 1 bursts on a line. */
static void test_input_limits(void)
{
    Proc *p;
    int n;
    char err[256], text[512];
    EXPECT(workload_parse("1 1000000 1000000 1000000\n", &p, &n, err, sizeof err) == 0 && p[0].bursts[0] == MAX_VALUE,
           "values equal to the limits should be accepted");
    free(p);

    int len = sprintf(text, "1 0 0");
    for (int i = 0; i < MAX_BURSTS - 1; i++) len += sprintf(text + len, " 1");
    EXPECT(workload_parse(text, &p, &n, err, sizeof err) == 0 && p[0].nbursts == MAX_BURSTS - 1,
           "%d bursts should be accepted", MAX_BURSTS - 1);
    free(p);
    sprintf(text + len, " 1 1");
    EXPECT(workload_parse(text, &p, &n, err, sizeof err) != 0, "%d bursts should be rejected", MAX_BURSTS + 1);
}

/* A run may last exactly MAX_TIME; one unit more must stop with an error
 * instead of overflowing the clock. */
static void test_time_limit(void)
{
    int n = MAX_TIME / MAX_VALUE;
    Proc *p = calloc(n, sizeof(Proc));
    for (int i = 0; i < n; i++) {
        p[i].pid = i + 1;
        p[i].nbursts = 1;
        p[i].bursts[0] = MAX_VALUE;
    }
    Config c = cfg0();
    Sim s; Metrics m;
    int rc = sim_run(&s, p, n, &c, &POL_FCFS);
    metrics_compute(&s, &m);
    EXPECT(rc == 0 && m.makespan == MAX_TIME && m.checks_passed == m.checks_total,
           "a run of exactly MAX_TIME should finish (rc %d, makespan %d)", rc, m.makespan);
    sim_free(&s);

    for (int i = 0; i < n; i++) p[i].arrival = 1;   /* same work, one unit later */
    rc = sim_run(&s, p, n, &c, &POL_FCFS);
    EXPECT(rc == SIM_TOO_LONG, "a run of MAX_TIME + 1 should return SIM_TOO_LONG, got %d", rc);
    sim_free(&s);
    free(p);
}

/* Every policy on many generated workloads must keep all invariants. */
static void test_invariant_sweep(void)
{
    const char *types[] = { "io", "cpu", "mixed", "stress", "phase" };
    const Policy *pols[] = { &POL_FCFS, &POL_SRTF, &POL_RR, &POL_PRIO, &POL_AWMLFQ };
    int runs = 0, bad = 0;

    for (int t = 0; t < 5; t++)
        for (unsigned long long seed = 1; seed <= 5; seed++)
            for (int cs = 0; cs <= 2; cs++)
                for (int io = 0; io <= 1; io++)
                    for (int k = 0; k < 5; k++) {
                        Proc *p;
                        int n;
                        workload_generate(types[t], t == 3 ? 120 : 30, seed, &p, &n);
                        Config c = default_config();
                        c.cs = cs;
                        c.io_parallel = io;
                        Sim s; Metrics m;
                        sim_run(&s, p, n, &c, pols[k]);
                        metrics_compute(&s, &m);
                        runs++;
                        if (m.checks_passed != m.checks_total) {
                            bad++;
                            printf("  sweep fail: %s %s seed=%llu cs=%d io=%d: %s\n",
                                   pols[k]->name, types[t], seed, cs, io, m.failed);
                        }
                        sim_free(&s);
                        free(p);
                    }
    printf("  invariant sweep: %d runs, %d failed\n", runs, bad);
    EXPECT(bad == 0, "invariant sweep had %d failing runs", bad);
}

static void test_generator_repeatable(void)
{
    Proc *a, *b;
    int na, nb;
    workload_generate("mixed", 50, 42, &a, &na);
    workload_generate("mixed", 50, 42, &b, &nb);
    EXPECT(na == nb && memcmp(a, b, na * sizeof(Proc)) == 0, "same seed should give the same workload");
    free(a);
    free(b);
}

/* ---------- Phase 3: adaptive quantum ---------- */

static void test_percentile(void)
{
    int v[] = { 5, 1, 4, 2, 3 }, w[20];
    for (int i = 0; i < 20; i++) w[i] = 20 - i;               /* 20..1, unsorted */
    EXPECT(percentile(v, 5, 80) == 4, "p80 of 1..5 = %d, expected 4", percentile(v, 5, 80));
    EXPECT(percentile(v, 5, 100) == 5 && percentile(v, 5, 1) == 1, "p100 = max and p1 = min");
    EXPECT(percentile(w, 20, 80) == 16, "p80 of 1..20 = %d, expected 16", percentile(w, 20, 80));
    EXPECT(v[0] == 5 && v[1] == 1, "percentile must not reorder its input");
}

/* n jobs that all arrive at 0 with one CPU burst of the given length. */
static void same_jobs(char *text, int n, int burst)
{
    int len = 0;
    for (int i = 0; i < n; i++) len += sprintf(text + len, "%d 0 0 %d\n", i + 1, burst);
}

static void test_adaptive_grows(void)
{
    char text[1024];
    Sim s; Metrics m;
    Config c = cfg0();
    c.aging = c.boost = 0;
    same_jobs(text, 10, 20);       /* 10 bursts of 20 start in queue 0 */
    run(&s, &m, text, &POL_AWMLFQ, c);
    EXPECT(s.qcur[0] == 8 && s.nadapt == 1, "q0 should grow to its 2q limit 8 (got %d, %d updates)", s.qcur[0], s.nadapt);
    EXPECT(s.qcur[1] == 8 && s.qcur[2] == 16, "q1, q2 should not change yet");
    sim_free(&s);

    c.adapt = 0;
    run(&s, &m, text, &POL_AWMLFQ, c);
    EXPECT(s.qcur[0] == 4 && s.nadapt == 0, "--adapt=off keeps q0 = 4");
    sim_free(&s);
}

static void test_adaptive_limits_and_period(void)
{
    char text[1024];
    Sim s; Metrics m;
    Config c = cfg0();
    c.aging = c.boost = 0;
    same_jobs(text, 12, 1);        /* very short bursts: p80 = 1 */
    run(&s, &m, text, &POL_AWMLFQ, c);
    EXPECT(s.qcur[0] == 4 && s.nadapt == 1, "q0 must not drop below its base 4 (got %d)", s.qcur[0]);
    sim_free(&s);

    same_jobs(text, 9, 20);        /* only 9 bursts: no recompute yet */
    run(&s, &m, text, &POL_AWMLFQ, c);
    EXPECT(s.qcur[0] == 4 && s.nadapt == 0, "quantum is recomputed every 10 bursts, not 9");
    sim_free(&s);

    c.every = 3;                   /* --every=3: recomputed after 3, 6, 9 */
    run(&s, &m, text, &POL_AWMLFQ, c);
    EXPECT(s.nadapt == 3 && s.qcur[0] == 8, "--every=3 gives 3 recomputes (got %d)", s.nadapt);
    EXPECT(s.nqtrace == 4, "trace = 3 start values + 1 change (got %d)", s.nqtrace);
    sim_free(&s);
}

/* ---------- Phase 3: gaming the classifier ---------- */

/* P1 runs 3, blocks 1, repeatedly: it never uses a full quantum, so without
 * the allotment rule it stays in queue 0. P2 is an honest CPU-bound job and
 * P3 an honest interactive one. */
static void test_gaming(void)
{
    const char *w = "1 0 0 3 1 3 1 3 1 3 1 3 1 3 1 3 1 3 1 3 1 3\n2 0 0 40\n3 2 0 2 5 2 5 2\n";
    Sim s; Metrics m;
    Config c = default_config();   /* cs = 1, as in the original report */
    c.adapt = 0;
    c.allot = 0;
    run(&s, &m, w, &POL_AWMLFQ, c);
    int off_p1 = find(&s, 1)->finish, off_p2 = find(&s, 2)->max_wait, off_p3 = find(&s, 3)->finish;
    EXPECT(off_p1 == 60 && off_p2 == 52, "without allotment the gamer finishes at 60 (got %d), P2 waits 52 (got %d)",
           off_p1, off_p2);
    EXPECT(find(&s, 1)->level == 0, "without allotment the gamer stays in queue 0");
    sim_free(&s);

    c.allot = 1;
    run(&s, &m, w, &POL_AWMLFQ, c);
    printf("  gaming: gamer finish %d -> %d, honest CPU job max wait %d -> %d, interactive finish %d -> %d\n",
           off_p1, find(&s, 1)->finish, off_p2, find(&s, 2)->max_wait, off_p3, find(&s, 3)->finish);
    EXPECT(find(&s, 1)->finish > off_p1, "allotment should slow the gamer down");
    EXPECT(find(&s, 2)->max_wait < off_p2, "allotment should cut the honest job's longest wait");
    EXPECT(find(&s, 3)->finish <= off_p3, "allotment must not hurt the interactive job");
    EXPECT(find(&s, 1)->level == 2, "the gamer should end in the bottom queue (got %d)", find(&s, 1)->level);
    sim_free(&s);
}

/* Runs the 50 workloads of the comparison (5 types x seeds 1-10) with the
 * allotment rule on and off and counts the identical schedules. */
static int same_schedules(int adapt)
{
    const char *types[] = { "cpu", "io", "mixed", "stress", "phase" };
    int same = 0;
    for (int t = 0; t < 5; t++)
        for (unsigned long long seed = 1; seed <= 10; seed++) {
            Proc *p;
            int n;
            workload_generate(types[t], t == 3 ? 120 : 30, seed, &p, &n);
            Config on = default_config(), off = default_config();
            on.adapt = off.adapt = adapt;
            off.allot = 0;
            Sim a, b;
            sim_run(&a, p, n, &on, &POL_AWMLFQ);
            sim_run(&b, p, n, &off, &POL_AWMLFQ);
            same += a.ngantt == b.ngantt && memcmp(a.gantt, b.gantt, a.ngantt * sizeof(Slice)) == 0;
            sim_free(&a);
            sim_free(&b);
            free(p);
        }
    return same;
}

/* Interactive jobs block longer than they run, so the allotment rule should
 * not touch them. With fixed quanta it changes no schedule at all. With
 * adaptive quanta it may act on the CPU-bound half of a phase-change process
 * (bursts of 20-60, I/O of 4-10); among these workloads that happens once. */
static void test_allotment_neutral(void)
{
    int fixed = same_schedules(0), adaptive = same_schedules(1);
    printf("  allotment on/off: identical schedules on %d/50 (fixed quanta), %d/50 (adaptive)\n", fixed, adaptive);
    EXPECT(fixed == 50, "fixed quanta: allotment changed %d of 50 schedules", 50 - fixed);
    EXPECT(adaptive >= 49, "adaptive quanta: allotment changed %d of 50 schedules", 50 - adaptive);
}

/* ---------- aging and boost, each on its own ---------- */

/* A lone job runs 0-4 in queue 0, 4-12 in queue 1 and starts a 16-unit slice
 * in queue 2 at 12. The boost at 20 moves it to queue 0 but it finishes that
 * slice at 28, so its last 2 units run in queue 1 instead of queue 2. */
static void test_boost_while_running(void)
{
    Sim s; Metrics m;
    Config c = cfg0();
    c.adapt = c.aging = 0;
    c.boost = 20;
    run(&s, &m, "1 0 0 30\n", &POL_AWMLFQ, c);
    EXPECT(find(&s, 1)->finish == 30 && find(&s, 1)->level == 1, "boosted job should end in queue 1, got %d",
           find(&s, 1)->level);
    sim_free(&s);
}

/* The starvation stream again, with only one of the two mechanisms on, and
 * with neither: then the long job must wait for the whole stream. */
static void test_aging_and_boost_alone(void)
{
    char text[8192];
    int len = sprintf(text, "1 0 9 100\n");
    for (int i = 0; i < 100; i++)
        len += sprintf(text + len, "%d %d 0 3\n", i + 2, 1 + 3 * i);

    int aging[] = { 50, 0, 0 }, boost[] = { 0, 50, 0 }, wait[3];
    for (int k = 0; k < 3; k++) {
        Sim s; Metrics m;
        Config c = cfg0();
        c.aging = aging[k];
        c.boost = boost[k];
        run(&s, &m, text, &POL_AWMLFQ, c);
        wait[k] = find(&s, 1)->max_wait;
        sim_free(&s);
    }
    printf("  long job max wait: aging only %d, boost only %d, neither %d\n", wait[0], wait[1], wait[2]);
    EXPECT(wait[0] <= 60, "aging alone should bound the wait (max wait %d)", wait[0]);
    EXPECT(wait[1] <= 60, "boost alone should bound the wait (max wait %d)", wait[1]);
    EXPECT(wait[2] >= 290, "without both the long job should starve (max wait %d)", wait[2]);
}

/* ---------- boundary cases ---------- */

/* Equal remaining time (SRTF) or priority (PRIO): no preemption, FIFO order. */
static void test_ties(void)
{
    Sim s; Metrics m;
    run(&s, &m, "1 0 0 6\n2 2 0 4\n3 2 0 4\n", &POL_SRTF, cfg0());   /* at 2 all need 4 */
    EXPECT(find(&s, 1)->finish == 6 && find(&s, 2)->finish == 10 && find(&s, 3)->finish == 14,
           "SRTF tie on remaining time: finish 6, 10, 14");
    EXPECT(m.npreempt == 0, "SRTF tie should not preempt (got %d)", m.npreempt);
    sim_free(&s);

    run(&s, &m, "1 0 2 5\n2 1 2 3\n3 2 2 1\n", &POL_PRIO, cfg0());
    EXPECT(find(&s, 1)->finish == 5 && find(&s, 2)->finish == 8 && find(&s, 3)->finish == 9,
           "PRIO tie on priority: finish 5, 8, 9");
    EXPECT(m.npreempt == 0, "PRIO tie should not preempt (got %d)", m.npreempt);
    sim_free(&s);
}

/* Burst ends exactly when the quantum ends: a burst end, so no demotion. */
static void test_burst_equals_quantum(void)
{
    Sim s; Metrics m;
    run(&s, &m, "1 0 0 4 10 4\n", &POL_AWMLFQ, cfg0());
    EXPECT(find(&s, 1)->level == 0 && find(&s, 1)->finish == 18, "burst = quantum: stays in queue 0, finish 18 (got %d, %d)",
           find(&s, 1)->level, find(&s, 1)->finish);
    sim_free(&s);
}

/* Three requests on the one serial device are served in FIFO order. */
static void test_serial_fifo(void)
{
    Sim s; Metrics m;
    Config c = cfg0();
    c.io_parallel = 0;
    /* CPU 0-1, 1-2, 2-3; device P1 1-11, P2 11-15, P3 15-18; then one unit of CPU each */
    run(&s, &m, "1 0 0 1 10 1\n2 0 0 1 4 1\n3 0 0 1 3 1\n", &POL_FCFS, c);
    EXPECT(find(&s, 1)->finish == 12 && find(&s, 2)->finish == 16 && find(&s, 3)->finish == 19,
           "serial device FIFO: finish 12, 16, 19 (got %d, %d, %d)",
           find(&s, 1)->finish, find(&s, 2)->finish, find(&s, 3)->finish);
    sim_free(&s);
}

/* I/O periods for the Gantt output: independent ones may overlap, the serial
 * device serves one at a time (P2 waits in its queue from 4 to 7). */
static void test_io_periods(void)
{
    Sim s; Metrics m;
    const char *w = "1 0 0 2 5 1\n2 0 0 2 5 1\n";
    run(&s, &m, w, &POL_FCFS, cfg0());
    EXPECT(s.nio == 2 && s.io[0].pid == 1 && s.io[0].start == 2 && s.io[0].end == 7
           && s.io[1].pid == 2 && s.io[1].start == 4 && s.io[1].end == 9, "independent I/O: P1 2-7, P2 4-9");
    sim_free(&s);

    Config c = cfg0();
    c.io_parallel = 0;
    run(&s, &m, w, &POL_FCFS, c);
    EXPECT(s.nio == 2 && s.io[0].start == 2 && s.io[0].end == 7 && s.io[1].start == 7 && s.io[1].end == 12,
           "serial I/O: P1 2-7, P2 7-12");
    sim_free(&s);

    /* every I/O burst of a generated workload is recorded exactly once */
    Proc *p;
    int n, count = 0, total = 0, seen = 0;
    workload_generate("mixed", 30, 3, &p, &n);
    for (int i = 0; i < n; i++)
        for (int b = 1; b < p[i].nbursts; b += 2) { count++; total += p[i].bursts[b]; }
    c = default_config();
    sim_run(&s, p, n, &c, &POL_AWMLFQ);
    for (int k = 0; k < s.nio; k++) seen += s.io[k].end - s.io[k].start;
    EXPECT(s.nio == count && seen == total, "I/O periods %d/%d, time %d/%d", s.nio, count, seen, total);
    sim_free(&s);
    free(p);
}

/* Largest waiting, turnaround and response time (FCFS, bursts 24, 3, 3). */
static void test_maximums(void)
{
    Sim s; Metrics m;
    run(&s, &m, "1 0 0 24\n2 0 0 3\n3 0 0 3\n", &POL_FCFS, cfg0());
    EXPECT(m.max_total_wait == 27 && m.max_tat == 30 && m.max_resp == 27, "FCFS maximums 27, 30, 27 (got %d, %d, %d)",
           m.max_total_wait, m.max_tat, m.max_resp);
    sim_free(&s);
    run(&s, &m, "1 0 0 24\n2 0 0 3\n3 0 0 3\n", &POL_RR, cfg0());
    EXPECT(m.max_total_wait == 7 && m.max_tat == 30 && m.max_resp == 7, "RR maximums 7, 30, 7 (got %d, %d, %d)",
           m.max_total_wait, m.max_tat, m.max_resp);
    sim_free(&s);
}

/* A large overloaded run per policy: 1000 processes arriving in groups. */
static void test_large_stress(void)
{
    const Policy *pols[] = { &POL_FCFS, &POL_SRTF, &POL_RR, &POL_PRIO, &POL_AWMLFQ };
    Proc *p;
    int n;
    workload_generate("stress", 1000, 1, &p, &n);
    for (int k = 0; k < 5; k++) {
        Sim s; Metrics m;
        Config c = default_config();
        int rc = sim_run(&s, p, n, &c, pols[k]);
        metrics_compute(&s, &m);
        EXPECT(rc == 0 && m.checks_passed == m.checks_total, "%s on 1000 processes: %s", pols[k]->name, m.failed);
        sim_free(&s);
    }
    free(p);
}

static void test_simultaneous_arrivals(void)
{
    Sim s; Metrics m;
    run(&s, &m, "2 0 0 5\n1 0 0 3\n", &POL_FCFS, cfg0());     /* file order 2, 1 */
    EXPECT(find(&s, 1)->finish == 3 && find(&s, 2)->finish == 8, "same arrival time: lower PID first");
    sim_free(&s);
}

static void test_arrival_during_switch(void)
{
    Sim s; Metrics m;
    Config c = cfg0();
    c.cs = 2;
    /* Switch to P1 runs 0-2. P3 (1 unit) arrives at 1 but cannot interrupt the
     * switch; at 2 SRTF preempts P1 before it runs, switches 2-4, runs P3 4-5. */
    run(&s, &m, "1 0 0 5\n2 0 0 5\n3 1 0 1\n", &POL_SRTF, c);
    EXPECT(find(&s, 3)->first_run == 4 && find(&s, 3)->finish == 5, "P3 runs 4-5 (got first %d, finish %d)",
           find(&s, 3)->first_run, find(&s, 3)->finish);
    EXPECT(m.npreempt == 1 && m.sw == 2 * m.nswitch, "one preemption, switch time = 2 x switches");
    sim_free(&s);
}

static void test_rr_large_quantum_is_fcfs(void)
{
    Proc *p;
    int n;
    workload_generate("mixed", 30, 7, &p, &n);
    Config c = default_config();
    c.quantum = 1000;              /* longer than any burst */
    Sim a, b; Metrics ma, mb;
    sim_run(&a, p, n, &c, &POL_RR);
    sim_run(&b, p, n, &c, &POL_FCFS);
    metrics_compute(&a, &ma);
    metrics_compute(&b, &mb);
    EXPECT(ma.avg_wait == mb.avg_wait && ma.makespan == mb.makespan, "RR with a huge quantum should equal FCFS");
    sim_free(&a);
    sim_free(&b);
    free(p);
}

static void test_single_and_serial(void)
{
    Sim s; Metrics m;
    const Policy *pols[] = { &POL_FCFS, &POL_SRTF, &POL_RR, &POL_PRIO, &POL_AWMLFQ };
    for (int k = 0; k < 5; k++) {   /* one process: every policy gives the same answer */
        run(&s, &m, "1 3 0 6 2 6\n", pols[k], cfg0());
        EXPECT(find(&s, 1)->finish == 17 && m.avg_wait == 0, "%s single process finish %d", pols[k]->name,
               find(&s, 1)->finish);
        sim_free(&s);
    }
}

int main(void)
{
    test_fcfs_convoy();
    test_rr();
    test_srtf();
    test_priority();
    test_io_and_switch_cost();
    test_io_device();
    test_idle_gap();
    test_mlfq_demotion();
    test_mlfq_preempt_keeps_quantum();
    test_mlfq_classification();
    test_starvation_stream();
    test_bad_input();
    test_input_limits();
    test_time_limit();
    test_generator_repeatable();
    test_percentile();
    test_adaptive_grows();
    test_adaptive_limits_and_period();
    test_gaming();
    test_allotment_neutral();
    test_boost_while_running();
    test_aging_and_boost_alone();
    test_ties();
    test_burst_equals_quantum();
    test_serial_fifo();
    test_io_periods();
    test_maximums();
    test_large_stress();
    test_simultaneous_arrivals();
    test_arrival_during_switch();
    test_rr_large_quantum_is_fcfs();
    test_single_and_serial();
    test_invariant_sweep();
    printf("%d checks passed, %d failed\n", passed, failed);
    return failed != 0;
}
