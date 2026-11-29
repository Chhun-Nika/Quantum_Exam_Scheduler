# VQE simulator

`backend.solvers.quantum.vqe.solve_vqe(case, config=VQEConfig(...))` builds the
same shared one-hot encoding and Ising objective intended for QAOA. It filters
individual assignment restrictions and checks a configurable logical-qubit
limit (default 16) before state-vector allocation. An empty assignment domain
proves infeasibility; a limit skip does not.

The circuit starts in |0>, applies RY rotations to each qubit followed by a
linear chain of CX gates, and ends with another RY layer. The number of CX/RY
layers is configurable. SciPy COBYLA minimizes the exact state-vector expectation
of the shared Ising Hamiltonian, including its offset. The evaluation budget is
`max_evaluations`; an optimizer reaching its limit is recorded in metadata and
its final circuit is still sampled. This is a noiseless simulator, not a quantum
hardware run or a shot-based optimization.

The final state vector is sampled using the configured seed and shots. Counts
use mapping index 0 as the first character (Qiskit's displayed bitstring order
is reversed). Each sampled bitstring goes through the shared decoder, validator,
and scorer; the best valid sampled score is returned without an optimality
claim. With no valid sample the result is `no_feasible_found`, not a proof of
infeasibility. The circuit structure, initial/final angles, optimizer settings,
seed, counts and actual qubit count are recorded in `result.quantum`.

QAOA has not yet been implemented; its later integration must use the same
encoding and objective before a direct implementation-to-implementation
comparison can be tested.
