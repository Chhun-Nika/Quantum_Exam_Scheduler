# Shared one-hot QUBO and Ising encoding

`backend.solvers.quantum.encoding.build_one_hot_encoding` builds the common
encoding for QAOA and VQE. The input is a validated `SchedulingCase`. Assignments
are ordered lexicographically by exam ID, slot ID, then room ID. Bit `i` selects
`encoding.assignments[i]`; this explicit order must accompany measured bits.
No framework-specific bitstring ordering is assumed. `encode` and `decode`
round-trip complete one-hot assignments. Decoding reports missing and duplicate
exam assignments; the shared validator must still check clashes.

Before allocating bits, the encoder filters room capacity, exam room and slot
eligibility, and teacher and room slot availability. If any exam has no eligible
choice, `EmptyAssignmentDomain` identifies it and proves infeasibility. Having
choices for all exams does not prove that the full case is feasible.

For each exam the QUBO adds `P * (sum(x) - 1)^2`. Overlapping choices for
different sessions add `P * x_i * x_j` for each group, teacher, or room clash
rule. S1 adds its weighted number of shared groups for same-day choices; S2 adds
the weighted unused-seat proportion divided by the number of exams to each bit;
S3 adds the teacher preference cost to each bit. Disabled objectives have zero
effective weight. Valid assignments therefore have the same energy as the
shared scorer.

All soft contributions are nonnegative, including on invalid bitstrings. A
valid timetable's soft score is at most `B = w1 * (sum of shared-group counts
over session pairs) + w2 + w3 * number_of_exams`. The hard penalty is `P = B + 1`.
Each invalid bitstring has a hard penalty of at least `P`, so if a valid
timetable exists, every invalid bitstring has higher energy than every valid
one. Exact `Fraction` coefficients avoid rounding the bound; downstream quantum
libraries may need numerical conversion and should check precision.

The QUBO uses one coefficient per pair `i <= j` and includes an offset. Ising
conversion uses `x_i = (1 - z_i)/2`, with `z_i` in `{-1, +1}`, preserving the
offset and energy. `qubit_count` is the number of assignments; callers can use
`within_qubit_limit(limit)` to compare it with a configurable simulator limit.
This is the logical count for this encoding and excludes hardware overhead.

To inspect a small case's complete mapping and Ising coefficients, run from the
project root:

```powershell
.\.venv\Scripts\python.exe -m experiments.inspect_ising data/optimization-demo.json
```

The command prints exact fractions alongside decimal approximations. The
interaction list can be long for larger cases; redirect it to a file if needed.

