from dataclasses import dataclass
from math import isfinite
from time import perf_counter_ns
from typing import Literal
from uuid import uuid4

from ortools.sat.python import cp_model

from backend.core.case import SchedulingCase
from backend.core.result import (
    CountComponent,
    ExamAssignment,
    ProportionComponent,
    RunReason,
    RunState,
    SchedulingOutcome,
    ScoreComponents,
    SoftScore,
    SolverResult,
    SolverRun,
    ValidationDetails,
)
from backend.core.scoring import score_soft_constraints
from backend.core.validation import validate_timetable

from .hard_constraints import AssignmentVariables, build_feasibility_model
from .soft_objective import add_soft_objective, objective_settings


@dataclass(frozen=True)
class FeasibilityResult:
    outcome: SchedulingOutcome | Literal["failed"]
    assignments: tuple[ExamAssignment, ...] | None = None
    reason: RunReason | None = None


@dataclass(frozen=True)
class _SearchResult:
    feasibility: FeasibilityResult
    validation: ValidationDetails | None = None
    optimality_proven: bool = False
    timed_out: bool = False


# Find a timetable that satisfies all hard rules and check it with the validator.
# Return the timetable if found, or explain why the search ended.
def solve_cp_sat_feasibility(
    case: SchedulingCase, *, time_limit_seconds: float | None = None
) -> FeasibilityResult:
    _check_time_limit(time_limit_seconds)
    model, variables, empty_domain = build_feasibility_model(case)
    if empty_domain is not None:
        return FeasibilityResult("infeasible_proven", reason=empty_domain)
    return _search(case, model, variables, time_limit_seconds).feasibility


# Search for a valid timetable with the lowest weighted S1–S3 penalty.
# Return the checked timetable, score, and whether the solver proved it optimal.
# The time limit covers search. Reported time also includes setup and checks.
def solve_cp_sat(
    case: SchedulingCase, *, time_limit_seconds: float | None = None, run_id: str | None = None
) -> SolverRun:
    _check_time_limit(time_limit_seconds)
    started = perf_counter_ns()
    run_id = str(uuid4()) if run_id is None else run_id

    # Use the same run ID and timer for every result, even when the solver stops early.
    def run(
        state: RunState, result: SolverResult | None, reason: RunReason | None = None
    ) -> SolverRun:
        return SolverRun(
            run_id=run_id, method="cp_sat", state=state,
            elapsed_ms=(perf_counter_ns() - started) // 1_000_000, result=result, reason=reason,
        )

    model, variables, empty_domain = build_feasibility_model(case)
    if empty_domain is not None:
        return run("completed", SolverResult(outcome="infeasible_proven"), empty_domain)

    settings = objective_settings(case)
    # Use zero for disabled objectives and keep their configured weights for display.
    weights = {name: setting.weight if setting.enabled else 0.0 for name, setting in settings.items()}
    try:
        add_soft_objective(model, case, variables, weights)
    except OverflowError:
        return run("failed", None, _objective_range_error())

    search = _search(case, model, variables, time_limit_seconds)
    outcome = search.feasibility
    if outcome.outcome == "failed":
        return run("failed", None, outcome.reason)
    state = "timed_out" if search.timed_out else "completed"
    reason = outcome.reason
    if search.timed_out:
        reason = RunReason(code="time_limit", message="CP-SAT reached its search time limit.")
    if outcome.assignments is None:
        return run(state, SolverResult(outcome=outcome.outcome), reason)

    assignments = list(outcome.assignments)
    # Use the shared scorer to report the penalty in its original units.
    score = score_soft_constraints(
        case.model_dump(), [assignment.model_dump() for assignment in assignments], weights=weights,
    )
    if not isfinite(score.weighted_total):
        return run("failed", None, _objective_range_error())
    return run(state, SolverResult(
        outcome="feasible", assignments=assignments, optimality_proven=search.optimality_proven,
        validation=search.validation,
        score=SoftScore(total=score.weighted_total, components=ScoreComponents(
            s1=CountComponent(value=score.same_day_pairs, **settings["s1"].model_dump()),
            s2=ProportionComponent(value=score.average_unused_seat_proportion, **settings["s2"].model_dump()),
            s3=CountComponent(value=score.teacher_preference_violations, **settings["s3"].model_dump()),
        )),
    ), reason)


# None leaves the time limit unset. Zero gives the solver no time to search.
# Reject negative or nonfinite limits.
def _check_time_limit(time_limit_seconds: float | None) -> None:
    if time_limit_seconds is not None and (
        not isfinite(time_limit_seconds) or time_limit_seconds < 0
    ):
        raise ValueError("time_limit_seconds must be finite and nonnegative")


# Run CP-SAT and check any timetable it finds against the hard rules.
# Return the checked result, whether it is proven optimal, and whether time ran out.
def _search(
    case: SchedulingCase, model: cp_model.CpModel, variables: AssignmentVariables,
    time_limit_seconds: float | None,
) -> _SearchResult:
    solver = cp_model.CpSolver()
    if time_limit_seconds is not None:
        solver.parameters.max_time_in_seconds = time_limit_seconds
    status = solver.solve(model)
    # Mark a timeout only if the search is unfinished and reached its time limit.
    timed_out = (
        status in (cp_model.FEASIBLE, cp_model.UNKNOWN)
        and time_limit_seconds is not None
        and solver.wall_time >= time_limit_seconds
    )

    if status == cp_model.INFEASIBLE:
        return _SearchResult(FeasibilityResult("infeasible_proven", reason=RunReason(
            code="hard_constraints_infeasible",
            message="The hard constraints cannot all be satisfied.",
        )))
    if status == cp_model.UNKNOWN:
        return _SearchResult(FeasibilityResult("no_feasible_found", reason=RunReason(
            code="search_incomplete",
            message="The search ended before finding a timetable or proving infeasibility.",
        )), timed_out=timed_out)
    if status not in (cp_model.FEASIBLE, cp_model.OPTIMAL):
        return _SearchResult(FeasibilityResult("failed", reason=RunReason(
            code="cp_sat_model_error",
            message=model.validate() or f"CP-SAT returned {solver.status_name(status)}.",
        )))

    assignments = tuple(assignment for assignment, variable in variables if solver.boolean_value(variable))
    validation = validate_timetable(case, assignments)
    if validation.hard_violation_count:
        return _SearchResult(FeasibilityResult("failed", reason=RunReason(
            code="invalid_timetable",
            message=f"The solver candidate failed validation. {validation.violations[0].message}",
        )))
    return _SearchResult(
        FeasibilityResult("feasible", assignments=assignments), validation=validation,
        optimality_proven=status == cp_model.OPTIMAL, timed_out=timed_out,
    )


# Use the same error when the model's cost or the reported score is too large.
def _objective_range_error() -> RunReason:
    return RunReason(
        code="objective_out_of_range",
        message="The exact weighted objective exceeds the supported numeric range.",
    )
