# Qiskit Optimization scheduling encoding

`backend.solvers.quantum.encoding.build_one_hot_encoding` is the shared model
builder for quantum solvers. It first filters individually ineligible choices,
then creates binary variables in lexicographic exam ID, slot ID, room ID order.
Variable `x_i` selects the corresponding `(exam, slot, room)` assignment.
An exam with no eligible assignment raises `EmptyAssignmentDomain` before a
quantum model is built.

The builder creates a Qiskit `QuadraticProgram`. Exactly-one rules are linear
constraints, while student-group, teacher, and room overlap conflicts are direct
quadratic penalties. The latter avoids slack variables for pairwise conflicts.
S1 is quadratic for same-day shared groups; S2 and S3 are linear. Therefore a
feasible QUBO state has the same objective as the shared soft scorer.

`QuadraticProgramToQubo(penalty=hard_penalty)` converts the constraints. The
penalty is `soft_objective_upper_bound + 1`, where the bound includes only
enabled, non-negative objectives. This keeps every invalid state above every
feasible state when a feasible timetable exists. Finally `qubo.to_ising()`
returns Qiskit's `SparsePauliOp` and a separate constant offset. VQE consumes
that operator directly; report full energies as operator energy plus offset.

The encoding exposes the original assignment-variable count, QUBO-variable
count, auxiliary-variable count, variable names, generated QUBO, Hamiltonian,
offset, and penalty. The Qiskit equality conversion used here adds no auxiliary
variables. The quantum solvers enforce their 16-qubit limit after conversion,
so any future converter-added variables are included in the budget.

Qiskit state-vector indices use qubit 0 as the least-significant bit. Measured
bits are consequently decoded in QUBO variable order with mapping index 0
first. If a future conversion introduces auxiliaries, decoding retains the
original variables and ignores auxiliaries; the converter remains attached to
the encoding for interpretation workflows.

To inspect a model, run:

```powershell
.\.venv\Scripts\python.exe -m experiments.inspect_ising data/optimization-demo.json
```

The previous hand-written QUBO coefficient expansion and QUBO-to-Ising utility
have been removed. Qiskit Optimization now owns both transformations, leaving
the project focused on the scheduling formulation and solver comparison.
