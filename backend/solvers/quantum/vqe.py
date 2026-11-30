"""Noiseless state-vector VQE using the shared scheduling Ising objective."""

from dataclasses import dataclass
from math import isfinite, pi
from time import perf_counter
from uuid import uuid4

import numpy as np
from qiskit import QuantumCircuit
from qiskit.quantum_info import Statevector
from scipy.optimize import minimize

from backend.core.case import SchedulingCase
from backend.core.result import SolverRun
from backend.core.scoring import score_soft_constraints
from backend.core.validation import validate_timetable
from backend.solvers.quantum.encoding import EmptyAssignmentDomain, OneHotEncoding, build_one_hot_encoding


@dataclass(frozen=True)
class VQEConfig:
    qubit_limit: int = 16
    layers: int = 1
    max_evaluations: int = 100
    shots: int = 1024
    seed: int = 42

    def __post_init__(self):
        for name in ("qubit_limit", "layers", "max_evaluations", "shots"):
            if type(getattr(self, name)) is not int or getattr(self, name) < 1:
                raise ValueError(f"{name} must be a positive integer")
        if type(self.seed) is not int or self.seed < 0:
            raise ValueError("seed must be a non-negative integer")


def build_vqe_circuit(qubits: int, layers: int, parameters) -> QuantumCircuit:
    """RY layers with nearest-neighbour CX gates; parameter order is layer, qubit."""
    if len(parameters) != qubits * (layers + 1):
        raise ValueError("Incorrect number of circuit parameters")
    circuit = QuantumCircuit(qubits)
    for layer in range(layers + 1):
        for qubit in range(qubits):
            circuit.ry(float(parameters[layer * qubits + qubit]), qubit)
        if layer < layers:
            for qubit in range(qubits - 1):
                circuit.cx(qubit, qubit + 1)
    return circuit


def _ising_diagonal(encoding: OneHotEncoding) -> np.ndarray:
    """Compute Qiskit's SparsePauliOp diagonal in little-endian basis order."""
    hamiltonian, offset = encoding.to_ising()
    basis = np.arange(1 << encoding.qubit_count, dtype=np.uint64)
    diagonal = np.full(len(basis), offset, dtype=float)
    # PauliList arrays are indexed by Qiskit qubit number (qubit 0 is the
    # least-significant state-vector bit). The QUBO Hamiltonian is diagonal.
    for pauli, coefficient in zip(hamiltonian.paulis, hamiltonian.coeffs):
        if np.any(pauli.x):
            raise ValueError("QUBO conversion produced a non-diagonal Hamiltonian")
        term = np.ones(len(basis), dtype=float)
        for qubit, has_z in enumerate(pauli.z):
            if has_z:
                term *= 1.0 - 2.0 * ((basis >> qubit) & 1).astype(float)
        diagonal += float(np.real(coefficient)) * term
    if not np.all(np.isfinite(diagonal)):
        raise ValueError("Ising coefficients exceed the simulator's numeric range")
    return diagonal


def solve_vqe(case: SchedulingCase, *, config: VQEConfig | None = None,
              run_id: str | None = None) -> SolverRun:
    """Optimize exact simulated expectation, sample once, and validate candidates."""
    config = config or VQEConfig()
    run_id = run_id or str(uuid4())
    start = perf_counter()

    def run(state, result=None, reason=None):
        return SolverRun(run_id=run_id, method="vqe", state=state,
                         elapsed_ms=None if state == "skipped" else int((perf_counter() - start) * 1000),
                         result=result, reason=reason)

    try:
        encoding = build_one_hot_encoding(case)
    except EmptyAssignmentDomain as error:
        return run("completed", {"outcome": "infeasible_proven"},
                   {"code": "no_eligible_assignment", "message": str(error)})
    n = encoding.qubit_count
    if not encoding.within_qubit_limit(config.qubit_limit):
        return run("skipped", reason={"code": "quantum_qubit_budget_exceeded",
                   "message": (f"{n} QUBO variables ({encoding.original_variable_count} assignment variables "
                               f"and {encoding.auxiliary_variable_count} auxiliary variables) exceed the "
                               f"configured limit of {config.qubit_limit}.")})

    try:
        diagonal = _ising_diagonal(encoding)
        rng = np.random.default_rng(config.seed)
        initial = rng.uniform(-pi, pi, n * (config.layers + 1))

        def objective(parameters):
            state = Statevector.from_instruction(build_vqe_circuit(n, config.layers, parameters))
            return float(np.dot(state.probabilities(), diagonal))

        optimized = minimize(objective, initial, method="COBYLA", options={"maxiter": config.max_evaluations})
        if not np.all(np.isfinite(optimized.x)) or not isfinite(float(optimized.fun)):
            raise ValueError("Optimizer returned non-finite values")
        circuit = build_vqe_circuit(n, config.layers, optimized.x)
        probabilities = Statevector.from_instruction(circuit).probabilities()
        samples = rng.choice(len(probabilities), size=config.shots, p=probabilities / probabilities.sum())
    except (ValueError, OverflowError, MemoryError) as error:
        return run("failed", reason={"code": "vqe_simulation_failed", "message": str(error) or type(error).__name__})

    # Qiskit's integer index uses qubit 0 as the least significant bit; store
    # strings in the encoder's mapping order (qubit 0 first).
    counts = {}
    for index in samples:
        key = "".join(str((int(index) >> i) & 1) for i in range(n))
        counts[key] = counts.get(key, 0) + 1
    settings = case.soft_objectives
    weights = {name: (settings[name].weight if settings[name].enabled else 0.0)
               if name in settings else 1.0 for name in ("s1", "s2", "s3")}
    best = None
    for key in counts:
        decoded = encoding.decode(tuple(map(int, key)))
        if not decoded.one_hot_valid:
            continue
        validation = validate_timetable(case, decoded.assignments)
        if validation.hard_violation_count:
            continue
        score = score_soft_constraints(case.model_dump(), [a.model_dump() for a in decoded.assignments], weights=weights)
        if best is None or score.weighted_total < best[0].weighted_total:
            best = score, decoded.assignments, validation

    metrics = {"simulator": "qiskit_statevector", "logical_qubits": n,
               "original_assignment_variables": encoding.original_variable_count,
               "qubo_variables": encoding.qubo.get_num_vars(),
               "auxiliary_variables": encoding.auxiliary_variable_count,
               "hard_penalty": encoding.hard_penalty, "soft_objective_upper_bound": encoding.soft_upper_bound,
               "ising_offset": encoding.ising_offset, "circuit_depth": circuit.depth(),
               "optimizer_iterations": int(optimized.nfev), "measurement_shots": config.shots,
               "measurement_counts": counts, "best_measured_energy": float(min(encoding.energy(tuple(map(int, k))) for k in counts)),
               "circuit_settings": {"ansatz": "ry_linear_cx", "layers": config.layers,
                                    "initial_parameters": initial.tolist(), "final_parameters": optimized.x.tolist(),
                                    "bit_order": "mapping_index_0_first"},
               "optimizer_settings": {"method": "COBYLA", "max_evaluations": config.max_evaluations,
                                      "success": bool(optimized.success), "message": str(optimized.message),
                                      "final_expected_energy": float(optimized.fun), "qubit_limit": config.qubit_limit},
               "sampling_seed": config.seed}
    if best is None:
        return run("completed", {"outcome": "no_feasible_found", "quantum": metrics})
    score, assignments, validation = best
    values = {"s1": score.same_day_pairs, "s2": score.average_unused_seat_proportion,
              "s3": score.teacher_preference_violations}
    components = {name: {"value": value, "enabled": settings[name].enabled if name in settings else True,
                         "weight": settings[name].weight if name in settings else 1.0}
                  for name, value in values.items()}
    return run("completed", {"outcome": "feasible", "assignments": assignments, "validation": validation,
               "optimality_proven": False, "score": {"total": score.weighted_total, "components": components},
               "quantum": metrics})
