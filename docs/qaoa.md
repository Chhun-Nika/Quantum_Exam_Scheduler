# QAOA simulator

`backend.solvers.quantum.qaoa.solve_qaoa(case, config=QAOAConfig(...))` uses
Qiskit's `QAOA`, `COBYLA`, and `StatevectorSampler` with the same
Qiskit-Optimization-generated `SparsePauliOp` used by VQE. QAOA repetitions,
optimizer evaluation budget, measurement shots, seed, and qubit limit are
configurable.

After Qiskit optimizes the QAOA angles, its final sampled distribution is
converted from Qiskit's displayed bit order to mapping-index-0-first order.
Every sampled candidate is decoded through the shared converter, validated, and
scored before a timetable is returned. QAOA is approximate: a feasible result
does not claim global optimality, and `no_feasible_found` is not a proof that
the scheduling case is infeasible.

QAOA is eligible in the comparison API for converted models at or below the
16-qubit limit. Models above that limit are skipped with a clear budget reason.
