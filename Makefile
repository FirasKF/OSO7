# OS07 CPU scheduling simulator.
#   make             build ./sched
#   make test        unit tests + command-line tests
#   make experiments run every experiment (needs python3), results in results/
#   make charts      draw the figures from the results (needs matplotlib)
#   make dist        build OS07-scheduler.zip for submission
CC      = gcc
CFLAGS  = -std=c99 -Wall -Wextra -O2 -Iinclude
CORE    = src/engine.c src/sched_basic.c src/sched_awmlfq.c src/workload.c src/metrics.c src/report.c
PYTHON ?= python3

all: sched

sched: src/main.c $(CORE) include/*.h
	$(CC) $(CFLAGS) -o $@ src/main.c $(CORE)

test_sched: tests/test_sched.c $(CORE) include/*.h
	$(CC) $(CFLAGS) -o $@ tests/test_sched.c $(CORE)

test: sched test_sched
	./test_sched
	sh tests/cli_tests.sh

experiments: sched
	$(PYTHON) scripts/experiments.py all

charts:
	$(PYTHON) scripts/charts.py

dist:
	rm -f OS07-scheduler.zip
	git archive --format=zip --prefix=OS07-scheduler/ -o OS07-scheduler.zip HEAD

clean:
	rm -f sched test_sched sched.exe test_sched.exe

.PHONY: all test experiments charts dist clean
