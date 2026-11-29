/* sim.h - core types: process (PCB), configuration, events, the policy
 * interface and the simulation state shared by the engine and policies. */
#ifndef SIM_H
#define SIM_H

#define MAX_BURSTS 64
#define MAX_QUEUES 8
#define MAX_WINDOW 64                /* largest adaptive-quantum history window */

/* Input limits. Every duration (bursts, quanta, intervals, switch cost) is at
 * most MAX_VALUE, arrivals are at most MAX_TIME, and a run stops when the
 * clock passes MAX_TIME, so "now + duration" can never overflow an int. */
#define MAX_VALUE 1000000
#define MAX_TIME  1000000000

typedef enum { ST_NEW, ST_READY, ST_RUNNING, ST_WAITING, ST_DONE } State;

typedef struct {
    int pid, arrival, priority;      /* lower priority number = more important */
    int nbursts;                     /* odd: CPU, IO, CPU, ..., CPU */
    int bursts[MAX_BURSTS];

    State state;
    int state_since;
    int burst;                       /* index of the current burst */
    int remaining;                   /* time left in the current burst */
    int q_left;                      /* quantum left, kept across a preemption */
    int version;                     /* bumped to invalidate pending CPU events */
    long ready_seq;                  /* FIFO order inside the ready set */

    int level;                       /* AW-MLFQ queue */
    double tau;                      /* AW-MLFQ burst estimate (EWMA) */
    int age_since;
    int burst_level;                 /* AW-MLFQ queue the current CPU burst started in */
    int allot_used;                  /* AW-MLFQ: CPU minus blocked time at this level */
    int mark_run, mark_io;           /* t_run / t_io when allot_used was last updated */

    int t_ready, t_run, t_io;        /* time spent in each state */
    int first_run, finish;
    int wait_start, max_wait;        /* longest single stay in READY */
} Proc;

typedef struct {
    int quantum;                     /* RR */
    int cs;                          /* context-switch cost */
    int io_parallel;                 /* 0 = one FIFO device, 1 = independent I/O */
    int nq, q[MAX_QUEUES];           /* AW-MLFQ queue quanta */
    double alpha;                    /* EWMA weight of the newest burst */
    int aging, boost;                /* AW-MLFQ intervals, 0 = off */
    int adapt;                       /* AW-MLFQ adaptive quantum on/off */
    int pct, window, every;          /* adaptive quantum: percentile, history size, recompute period */
    int allot;                       /* AW-MLFQ anti-gaming allotment on/off */
    int starve;                      /* starvation threshold for reporting */
} Config;

typedef struct { int start, end, pid; } Slice;   /* pid -1 = idle, -2 = switch */
typedef struct { int time, level, quantum; } QChange;   /* adaptive quantum trace */

enum { CPU_IDLE, CPU_SWITCH, CPU_RUN };

/* Event types double as the precedence order for events at the same time. */
enum { EV_IO_DONE, EV_ARRIVAL, EV_CPU_DONE, EV_QUANTUM, EV_SWITCH_DONE, EV_BOOST };

/* Why a process is (re)entering the ready set. */
enum { R_ARRIVE, R_IO_RETURN, R_PREEMPTED, R_QUANTUM };

typedef struct { int time, type, pid, idx, version; } Event;

typedef struct Sim Sim;

/* A scheduling policy. Only cmp is required. */
typedef struct {
    const char *name;
    int  (*cmp)(const Sim *s, const Proc *a, const Proc *b);       /* <0: a goes first */
    int  (*preempts)(const Sim *s, const Proc *cand, const Proc *run);
    int  (*quantum)(const Sim *s, const Proc *p);                 /* 0 = run to burst end */
    void (*enqueue)(Sim *s, Proc *p, int reason);
    void (*burst_done)(Sim *s, Proc *p);
    void (*boost)(Sim *s);
    void (*before_pick)(Sim *s);
    void (*init)(Sim *s);                                          /* once, before the first event */
} Policy;

struct Sim {
    Config cfg;
    const Policy *pol;
    Proc *procs;
    int n, now, done;

    Proc **ready;
    int nready;
    long seq, front_seq;

    Event *heap;
    int nheap, capheap;

    int *ioq, ioq_head, ioq_len, io_busy;

    int cpu_state, cpu_idx, cpu_since, run_start, last_pid;
    int t_busy, t_idle, t_switch, nswitch, npreempt;

    Slice *gantt;
    int ngantt, capgantt;
    Slice *io;                       /* I/O periods in order of completion */
    int nio, capio;
    int errors;                      /* invalid state transitions */

    /* AW-MLFQ adaptive quantum state: current quanta, their limits, and a
     * ring buffer of recent completed burst lengths per queue. */
    int qcur[MAX_QUEUES], qmin[MAX_QUEUES], qmax[MAX_QUEUES];
    int hist[MAX_QUEUES][MAX_WINDOW];
    int hist_n[MAX_QUEUES], hist_pos[MAX_QUEUES], since_adapt[MAX_QUEUES];
    int nadapt;                      /* how many times a quantum was recomputed */
    QChange *qtrace;                 /* every change of a queue's quantum */
    int nqtrace, capqtrace;
};

#define SIM_STUCK    (-1)            /* event queue empty before all processes finished */
#define SIM_TOO_LONG (-2)            /* simulated time passed MAX_TIME */
int  sim_run(Sim *s, const Proc *procs, int n, const Config *cfg, const Policy *pol);
void sim_free(Sim *s);
int  sim_remaining(const Sim *s, const Proc *p);
int  seq_cmp(const Proc *a, const Proc *b);
Config default_config(void);

/* Nearest-rank percentile of v[0..n-1] (pct in 1..100); v is not modified. */
int  percentile(const int *v, int n, int pct);

extern const Policy POL_FCFS, POL_SRTF, POL_RR, POL_PRIO, POL_AWMLFQ;
const Policy *policy_by_name(const char *name);

#endif
