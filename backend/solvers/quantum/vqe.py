"""Qiskit VQE over the shared scheduling Ising objective."""

from dataclasses import dataclass, replace
from math import pi
from time import perf_counter
from uuid import uuid4

import numpy as np
from qiskit import QuantumCircuit
from qiskit.circuit import ParameterVector
from qiskit.primitives import StatevectorEstimator
from qiskit.quantum_info import Statevector
from qiskit_aer import AerSimulator
from qiskit_aer.primitives import EstimatorV2 as AerEstimatorV2
from qiskit_algorithms import VQE
from qiskit_algorithms.optimizers import COBYLA

from backend.core.case import SchedulingCase
from backend.core.result import SolverRun
from backend.core.scoring import score_soft_constraints
from backend.core.validation import validate_timetable
from backend.solvers.quantum.encoding import EmptyAssignmentDomain, build_one_hot_encoding
from backend.solvers.quantum.noise import AerNoiseConfig, IDEAL_NOISE_SETTINGS


@dataclass(frozen=True)
class VQEConfig:
    qubit_limit: int = 16
    layers: int = 1
    max_evaluations: int = 100
    shots: int = 1024
    estimation_shots: int = 128
    seed: int = 42
    noise: AerNoiseConfig | None = None
    sampled_estimator: bool = False

    def __post_init__(self):
        for name in ("qubit_limit", "layers", "max_evaluations", "shots", "estimation_shots"):
            if type(getattr(self, name)) is not int or getattr(self, name) < 1:
                raise ValueError(f"{name} must be a positive integer")
        if type(self.seed) is not int or self.seed < 0:
            raise ValueError("seed must be a non-negative integer")
        if type(self.sampled_estimator) is not bool:
            raise ValueError("sampled_estimator must be a boolean")


def build_vqe_ansatz(qubits: int, layers: int) -> QuantumCircuit:
    """Create the parameterized RY/linear-CX ansatz used by Qiskit's VQE."""
    parameters = ParameterVector("theta", qubits * (layers + 1))
    circuit = QuantumCircuit(qubits)
    for layer in range(layers + 1):
        for qubit in range(qubits):
            circuit.ry(parameters[layer * qubits + qubit], qubit)
        if layer < layers:
            for qubit in range(qubits - 1):
                circuit.cx(qubit, qubit + 1)
    return circuit


def build_vqe_circuit(qubits: int, layers: int, parameters) -> QuantumCircuit:
    """Bind numeric values to the project VQE ansatz (kept for inspection/tests)."""
    if len(parameters) != qubits * (layers + 1):
        raise ValueError("Incorrect number of circuit parameters")
    return build_vqe_ansatz(qubits, layers).assign_parameters(list(map(float, parameters)))


@dataclass(frozen=True)
class VQEPairedRuns:
    """Matched ideal and Aer-noisy runs of one VQE configuration."""

    noiseless: SolverRun
    noisy: SolverRun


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
        rng = np.random.default_rng(config.seed)
        initial = rng.uniform(-pi, pi, n * (config.layers + 1))
        hamiltonian, _ = encoding.to_ising()
        ansatz = build_vqe_ansatz(n, config.layers)
        callback_evaluations = 0

        def callback(*_):
            nonlocal callback_evaluations
            callback_evaluations += 1

        estimator = StatevectorEstimator(seed=config.seed)
        if config.noise or config.sampled_estimator:
            estimator = AerEstimatorV2(options={
                # Shot-based noisy statevector trajectories avoid Aer choosing
                # a much larger density-matrix simulation for this experiment.
                "backend_options": {"noise_model": config.noise.build_model() if config.noise else None,
                                    "method": "statevector"},
                "run_options": {"shots": config.estimation_shots, "seed_simulator": config.seed},
            })
        optimized = VQE(
            estimator, ansatz, COBYLA(maxiter=config.max_evaluations),
            initial_point=initial, callback=callback,
        ).compute_minimum_eigenvalue(hamiltonian)
        final_parameters = np.asarray(optimized.optimal_point, dtype=float)
        if not np.all(np.isfinite(final_parameters)) or not np.isfinite(float(optimized.optimal_value)):
            raise ValueError("Qiskit VQE returned non-finite values")
        circuit = ansatz.assign_parameters(final_parameters)
        if config.noise:
            measured = circuit.measure_all(inplace=False)
            samples = AerSimulator(noise_model=config.noise.build_model(), method="statevector").run(
                measured, shots=config.shots, seed_simulator=config.seed,
            ).result().get_counts()
        else:
            state = Statevector.from_instruction(circuit)
            state.seed(config.seed)
            samples = state.sample_counts(config.shots)
    except (ValueError, OverflowError, MemoryError) as error:
        return run("failed", reason={"code": "vqe_simulation_failed", "message": str(error) or type(error).__name__})

    # Qiskit's integer index uses qubit 0 as the least significant bit; store
    # strings in the encoder's mapping order (qubit 0 first).
    counts = {bitstring[::-1]: int(count) for bitstring, count in samples.items()}
    settings = case.soft_objectives
    weights = {name: (settings[name].weight if settings[name].enabled else 0.0)
               if name in settings else 1.0 for name in ("s1", "s2", "s3")}
    best = None
    feasible_shots = 0
    for key in counts:
        decoded = encoding.decode(tuple(map(int, key)))
        if not decoded.one_hot_valid:
            continue
        validation = validate_timetable(case, decoded.assignments)
        if validation.hard_violation_count:
            continue
        feasible_shots += counts[key]
        score = score_soft_constraints(case.model_dump(), [a.model_dump() for a in decoded.assignments], weights=weights)
        if best is None or score.weighted_total < best[0].weighted_total:
            best = score, decoded.assignments, validation

    metrics = {"simulator": "qiskit_aer" if config.noise else "qiskit_statevector", "logical_qubits": n,
               "noise_settings": config.noise.as_dict() if config.noise else IDEAL_NOISE_SETTINGS,
               "original_assignment_variables": encoding.original_variable_count,
               "qubo_variables": encoding.qubo.get_num_vars(),
               "auxiliary_variables": encoding.auxiliary_variable_count,
               "hard_penalty": encoding.hard_penalty, "soft_objective_upper_bound": encoding.soft_upper_bound,
               "ising_offset": encoding.ising_offset, "circuit_depth": circuit.depth(),
               "optimizer_iterations": callback_evaluations, "measurement_shots": config.shots,
               "measurement_counts": counts, "feasible_shots": feasible_shots,
               "feasible_shot_rate": feasible_shots / config.shots,
               "best_measured_energy": float(min(encoding.energy(tuple(map(int, k))) for k in counts)),
               "best_valid_score": best[0].weighted_total if best else None,
               "circuit_settings": {"ansatz": "ry_linear_cx", "layers": config.layers,
                                    "initial_parameters": initial.tolist(), "final_parameters": final_parameters.tolist(),
                                    "bit_order": "mapping_index_0_first"},
               "optimizer_settings": {"method": "COBYLA", "max_evaluations": config.max_evaluations,
                                      "estimation_shots": config.estimation_shots,
                                      "estimation_mode": "aer_sampled" if (config.noise or config.sampled_estimator)
                                      else "exact_statevector",
                                      "success": True, "message": "Qiskit VQE completed",
                                      "final_expected_energy": float(optimized.optimal_value + encoding.ising_offset),
                                      "qubit_limit": config.qubit_limit},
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


def solve_vqe_paired(case: SchedulingCase, *, config: VQEConfig | None = None,
                     noise: AerNoiseConfig | None = None) -> VQEPairedRuns:
    """Run matched ideal and noisy VQE experiments for one scheduling case."""
    config = config or VQEConfig()
    if config.noise is not None:
        raise ValueError("paired VQE config must not already include noise")
    noise = noise or AerNoiseConfig()
    return VQEPairedRuns(solve_vqe(case, config=replace(config, noise=None, sampled_estimator=True)),
                         solve_vqe(case, config=replace(config, noise=noise, sampled_estimator=True)))
