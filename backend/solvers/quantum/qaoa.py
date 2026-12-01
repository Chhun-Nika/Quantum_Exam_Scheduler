"""Qiskit QAOA over the shared scheduling Ising objective."""

from dataclasses import dataclass, replace
from math import pi
from time import perf_counter
from uuid import uuid4

import numpy as np
from qiskit.primitives import StatevectorSampler
from qiskit.transpiler.preset_passmanagers import generate_preset_pass_manager
from qiskit_algorithms import QAOA
from qiskit_algorithms.optimizers import COBYLA
from qiskit_aer.primitives import SamplerV2 as AerSamplerV2

from backend.core.case import SchedulingCase
from backend.core.result import SolverRun
from backend.core.scoring import score_soft_constraints
from backend.core.validation import validate_timetable
from backend.solvers.quantum.encoding import EmptyAssignmentDomain, build_one_hot_encoding
from backend.solvers.quantum.noise import AerNoiseConfig, IDEAL_NOISE_SETTINGS


@dataclass(frozen=True)
class QAOAConfig:
    qubit_limit: int = 16
    repetitions: int = 1
    max_evaluations: int = 100
    shots: int = 1024
    seed: int = 42
    noise: AerNoiseConfig | None = None

    def __post_init__(self):
        for name in ("qubit_limit", "repetitions", "max_evaluations", "shots"):
            if type(getattr(self, name)) is not int or getattr(self, name) < 1:
                raise ValueError(f"{name} must be a positive integer")
        if type(self.seed) is not int or self.seed < 0:
            raise ValueError("seed must be a non-negative integer")


@dataclass(frozen=True)
class QAOAPairedRuns:
    """Matched ideal and Aer-noisy runs of one QAOA configuration."""

    noiseless: SolverRun
    noisy: SolverRun


def _integer_counts(probabilities: dict[str, float], shots: int) -> dict[str, int]:
    """Convert Qiskit's final sampled distribution to exactly ``shots`` counts."""
    raw = {bitstring[::-1]: probability * shots for bitstring, probability in probabilities.items()}
    counts = {bitstring: int(np.floor(value)) for bitstring, value in raw.items()}
    remainder = shots - sum(counts.values())
    for bitstring, _ in sorted(raw.items(), key=lambda item: item[1] - np.floor(item[1]), reverse=True)[:remainder]:
        counts[bitstring] += 1
    return {bitstring: count for bitstring, count in counts.items() if count}


def solve_qaoa(case: SchedulingCase, *, config: QAOAConfig | None = None,
               run_id: str | None = None) -> SolverRun:
    """Optimize with Qiskit's QAOA, decode final samples, and validate them."""
    config = config or QAOAConfig()
    run_id = run_id or str(uuid4())
    start = perf_counter()

    def run(state, result=None, reason=None):
        return SolverRun(run_id=run_id, method="qaoa", state=state,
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
        initial = rng.uniform(-pi, pi, 2 * config.repetitions)
        evaluations = 0

        def callback(*_):
            nonlocal evaluations
            evaluations += 1

        hamiltonian, _ = encoding.to_ising()
        # StatevectorSampler otherwise receives QAOA's undecomposed evolution
        # gate and forms a dense 2**n operator. Decomposing to Pauli rotations
        # keeps the 12--16 qubit simulator path circuit based.
        transpiler = generate_preset_pass_manager(
            optimization_level=0, basis_gates=["rz", "sx", "x", "cx"],
        )
        sampler = StatevectorSampler(default_shots=config.shots, seed=config.seed)
        if config.noise:
            sampler = AerSamplerV2(default_shots=config.shots, seed=config.seed, options={
                "backend_options": {"noise_model": config.noise.build_model(), "method": "statevector"},
                "run_options": {"seed_simulator": config.seed},
            })
        optimized = QAOA(
            sampler,
            COBYLA(maxiter=config.max_evaluations), reps=config.repetitions,
            initial_point=initial, callback=callback, transpiler=transpiler,
        ).compute_minimum_eigenvalue(hamiltonian)
        final_parameters = np.asarray(optimized.optimal_point, dtype=float)
        if not np.all(np.isfinite(final_parameters)) or not np.isfinite(float(np.real(optimized.eigenvalue))):
            raise ValueError("Qiskit QAOA returned non-finite values")
        circuit = optimized.optimal_circuit
        counts = _integer_counts(optimized.eigenstate, config.shots)
    except (ValueError, OverflowError, MemoryError) as error:
        return run("failed", reason={"code": "qaoa_simulation_failed", "message": str(error) or type(error).__name__})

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

    metrics = {"simulator": "qiskit_aer_sampler" if config.noise else "qiskit_statevector_sampler", "logical_qubits": n,
               "noise_settings": config.noise.as_dict() if config.noise else IDEAL_NOISE_SETTINGS,
               "original_assignment_variables": encoding.original_variable_count,
               "qubo_variables": encoding.qubo.get_num_vars(), "auxiliary_variables": encoding.auxiliary_variable_count,
               "hard_penalty": encoding.hard_penalty, "soft_objective_upper_bound": encoding.soft_upper_bound,
               "ising_offset": encoding.ising_offset, "circuit_depth": circuit.depth(),
               "optimizer_iterations": evaluations,
               "measurement_shots": config.shots, "measurement_counts": counts,
               "feasible_shots": feasible_shots, "feasible_shot_rate": feasible_shots / config.shots,
               "best_measured_energy": float(min(encoding.energy(tuple(map(int, key))) for key in counts)),
               "best_valid_score": best[0].weighted_total if best else None,
               "circuit_settings": {"algorithm": "qaoa", "repetitions": config.repetitions,
                                    "initial_parameters": initial.tolist(), "final_parameters": final_parameters.tolist(),
                                    "bit_order": "mapping_index_0_first"},
               "optimizer_settings": {"method": "COBYLA", "max_evaluations": config.max_evaluations,
                                      "success": True, "message": "Qiskit QAOA completed",
                                      "final_expected_energy": float(np.real(optimized.eigenvalue) + encoding.ising_offset),
                                      "qubit_limit": config.qubit_limit}, "sampling_seed": config.seed}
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


def solve_qaoa_paired(case: SchedulingCase, *, config: QAOAConfig | None = None,
                      noise: AerNoiseConfig | None = None) -> QAOAPairedRuns:
    """Run matched ideal and noisy QAOA experiments for one scheduling case."""
    config = config or QAOAConfig()
    if config.noise is not None:
        raise ValueError("paired QAOA config must not already include noise")
    noise = noise or AerNoiseConfig()
    return QAOAPairedRuns(solve_qaoa(case, config=replace(config, noise=None)),
                          solve_qaoa(case, config=replace(config, noise=noise)))
