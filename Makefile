CC      = gcc
CFLAGS  = -std=c99 -Wall -Wextra -O2 -Iinclude
CORE    = src/engine.c src/sched_basic.c src/sched_awmlfq.c src/workload.c src/metrics.c src/report.c

all: sched

sched: src/main.c $(CORE) include/*.h
	$(CC) $(CFLAGS) -o $@ src/main.c $(CORE)

test_sched: tests/test_sched.c $(CORE) include/*.h
	$(CC) $(CFLAGS) -o $@ tests/test_sched.c $(CORE)

test: test_sched
	./test_sched

clean:
	rm -f sched test_sched sched.exe test_sched.exe

.PHONY: all test clean
