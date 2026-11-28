#ifndef SIM_H
#define SIM_H

#define MAX_BURSTS 64
#define MAX_QUEUES 8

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
    int starve;                      /* starvation threshold for reporting */
} Config;

typedef struct { int start, end, pid; } Slice;   /* pid -1 = idle, -2 = switch */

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
    int errors;                      /* invalid state transitions */
};

int  sim_run(Sim *s, const Proc *procs, int n, const Config *cfg, const Policy *pol);
void sim_free(Sim *s);
int  sim_remaining(const Sim *s, const Proc *p);
int  seq_cmp(const Proc *a, const Proc *b);
Config default_config(void);

extern const Policy POL_FCFS, POL_SRTF, POL_RR, POL_PRIO, POL_AWMLFQ;
const Policy *policy_by_name(const char *name);

#endif
