import logging
from time import perf_counter_ns
from uuid import uuid4

from backend.core.assignment_domain import eligible_slot_rooms, fitting_rooms
from backend.core.case import SchedulingCase
from backend.core.result import EligibilityReport, MethodEligibility, RunReason, SolverMethod, SolverRun
from backend.solvers.classical.brute_force import DEFAULT_MAX_CANDIDATES, candidate_count, solve_brute_force
from backend.solvers.quantum.noise import AerNoiseConfig

QUANTUM_QUBIT_BUDGET = 16
logger = logging.getLogger(__name__)


def assess_eligibility(case: SchedulingCase) -> EligibilityReport:
    teachers = {teacher.id: teacher for teacher in case.teachers}
    logical_qubits = sum(
        len(rooms)
        for exam in case.exams
        for _, rooms in eligible_slot_rooms(
            exam, teachers[exam.teacher_id], case.slots, fitting_rooms(exam, case.rooms)
        )
    )

    candidates = candidate_count(case)
    exact_search = MethodEligibility(eligible=True)
    if candidates > DEFAULT_MAX_CANDIDATES:
        exact_search = MethodEligibility(
            eligible=False,
            reason=RunReason(
                code="candidate_limit_exceeded",
                message=f"{candidates} candidates exceed the limit of {DEFAULT_MAX_CANDIDATES}.",
            ),
        )

    if logical_qubits > QUANTUM_QUBIT_BUDGET:
        quantum = MethodEligibility(eligible=False, reason=RunReason(
            code="quantum_qubit_budget_exceeded",
            message=f"{logical_qubits} logical qubits exceed the {QUANTUM_QUBIT_BUDGET}-qubit budget.",
        ))
    else:
        quantum = MethodEligibility(eligible=True)
    return EligibilityReport(
        logical_qubits=logical_qubits,
        quantum_qubit_budget=QUANTUM_QUBIT_BUDGET,
        methods={
            "cp_sat": MethodEligibility(eligible=True),
            "exact_search": exact_search,
            "qaoa": quantum,
            "vqe": quantum,
        },
    )



def compare_methods(case: SchedulingCase, methods: list[SolverMethod], *, noise: AerNoiseConfig | None = None) -> list[SolverRun]:
    """Run eligible methods in request order and keep independent outcomes."""
    eligibility = assess_eligibility(case)
    solvers = {"exact_search": solve_brute_force}
    if "cp_sat" in methods:
        from backend.solvers.classical.cp_sat import solve_cp_sat

        solvers["cp_sat"] = solve_cp_sat
    if "qaoa" in methods:
        from backend.solvers.quantum.qaoa import QAOAConfig, solve_qaoa

        solvers["qaoa"] = lambda scheduling_case: solve_qaoa(
            scheduling_case, config=QAOAConfig(noise=noise)
        )
    if "vqe" in methods:
        from backend.solvers.quantum.vqe import VQEConfig, solve_vqe

        solvers["vqe"] = lambda scheduling_case: solve_vqe(
            scheduling_case, config=VQEConfig(noise=noise)
        )
    runs: list[SolverRun] = []

    for method in methods:
        availability = eligibility.methods[method]
        if not availability.eligible:
            runs.append(SolverRun(
                run_id=str(uuid4()), method=method, state="skipped",
                elapsed_ms=None, result=None, reason=availability.reason,
            ))
            continue

        started = perf_counter_ns()
        try:
            run = solvers[method](case)
        except Exception:
            logger.exception("Scheduling method %s failed", method)
            run = SolverRun(
                run_id=str(uuid4()), method=method, state="failed", result=None,
                elapsed_ms=(perf_counter_ns() - started) // 1_000_000,
                reason=RunReason(code="solver_failed", message="The solver could not complete this run."),
            )
        else:
            if run.elapsed_ms is not None:
                # Use the same timing scope for each method, including preparation.
                elapsed_ms = (perf_counter_ns() - started) // 1_000_000
                run = run.model_copy(update={"elapsed_ms": elapsed_ms})
        runs.append(run)

    return runs
