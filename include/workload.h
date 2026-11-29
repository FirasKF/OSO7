#ifndef WORKLOAD_H
#define WORKLOAD_H

#include <stddef.h>
#include "sim.h"

/*
 * File format, one process per line ('#' starts a comment):
 *   pid arrival priority cpu io cpu io ... cpu
 * Bursts alternate CPU and I/O and must start and end with a CPU burst.
 *
 * parse/load return 0 on success and fill *out (caller frees) and *n.
 * Arrivals may be up to MAX_TIME, every other number up to MAX_VALUE (sim.h).
 * On error they return -1 and write a line-numbered message into err.
 */
int workload_parse(const char *text, Proc **out, int *n, char *err, size_t errlen);
int workload_load(const char *path, Proc **out, int *n, char *err, size_t errlen);
/* Whole file as a string (caller frees), or NULL if it cannot be read as text. */
char *read_text_file(const char *path);

int workload_save(const char *path, const Proc *p, int n);   /* 0 on success */

/* Types: cpu, io, mixed, stress, phase. Same seed -> same workload on any OS. */
int workload_generate(const char *type, int n, unsigned long long seed, Proc **out, int *nout);

#endif
