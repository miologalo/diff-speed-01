[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/miologalo/diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/miologalo/diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed-01

A fast drop-in for makefun-diff 1.0.0: `solve.js` answers every case exactly
as makefun-diff does, but faster.

## How it works

- Lines are hashed to small integer ids once, so the search compares integers
  instead of strings.
- Myers's greedy search keeps its trace in flat `Int32Array`s instead of
  allocating a path object per step, then backtracks the trace into the exact
  edit script — same tie-break as makefun-diff (deletion preferred on a tie,
  no edge pruning), same patch format.
- The common prefix and suffix are trimmed first; identical texts short-circuit.

## Practice set (4 cases, vs the reference expected output)

- All 4 cases byte-identical to makefun-diff 1.0.0.
- `run()` per case: ~116–192 ms vs the baseline's ~337–415 ms
  (2.1x–3.4x faster), plus a 610-case fuzz test with zero mismatches.

## Run

`main.ts` reads every case from `/input/cases.json`, answers each with `run`,
and writes `/output/answers.json` (Node 22, no dependencies).
