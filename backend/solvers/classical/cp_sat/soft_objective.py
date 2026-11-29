from collections import defaultdict
from fractions import Fraction
from itertools import combinations
from math import gcd, lcm

from ortools.sat.python import cp_model

from backend.core.case import Objective, ObjectiveSetting, SchedulingCase
from backend.core.scoring import DEFAULT_WEIGHTS

from .hard_constraints import DAY_INDEX, AssignmentVariables


def add_soft_objective(
    model: cp_model.CpModel,
    case: SchedulingCase,
    variables: AssignmentVariables,
    weights: dict[Objective, float],
) -> None:
    """Add the exact weighted S1–S3 objective to the model."""
    # Read decimal text so a weight such as 0.2 becomes the exact fraction 1/5.
    exact_weights = {name: Fraction(str(weight)) for name, weight in weights.items()}
    terms = _objective_terms(model, case, variables, exact_weights)
    if not terms:
        return

    coefficients = _integer_coefficients([cost for _, cost in terms])
    model.minimize(cp_model.LinearExpr.weighted_sum([variable for variable, _ in terms], coefficients))
    if "overflow" in model.validate().lower():
        raise OverflowError("Integer objective exceeds the supported range")


# Use the case's S1–S3 settings and fill in missing ones with the scorer's defaults.
def objective_settings(case: SchedulingCase) -> dict[Objective, ObjectiveSetting]:
    names: tuple[Objective, ...] = ("s1", "s2", "s3")
    return {
        name: case.soft_objectives.get(name) or ObjectiveSetting(enabled=True, weight=DEFAULT_WEIGHTS[name])
        for name in names
    }


# Return the costs CP-SAT will add up. S2 and S3 depend on each assignment.
# S1 counts each group shared by two exams on the same day.
def _objective_terms(
    model: cp_model.CpModel, case: SchedulingCase, variables: AssignmentVariables,
    weights: dict[Objective, Fraction],
) -> list[tuple[cp_model.IntVar, Fraction]]:
    exams = {exam.id: exam for exam in case.exams}
    capacities = {room.id: room.capacity for room in case.rooms}
    preferences = {teacher.id: set(teacher.preferred_slot_ids or []) for teacher in case.teachers}
    days = {slot.id: slot.day for slot in case.slots}
    day_choices: dict[tuple[str, str], list[cp_model.IntVar]] = defaultdict(list)
    terms: list[tuple[cp_model.IntVar, Fraction]] = []

    for assignment, variable in variables:
        exam = exams[assignment.exam_id]
        capacity = capacities[assignment.room_id]
        preferred = preferences[exam.teacher_id]
        # Divide by the number of exams to get this assignment's share of the average.
        unused_seats = Fraction(capacity - exam.headcount, capacity * len(exams))
        preference_violation = bool(preferred) and assignment.slot_id not in preferred
        cost = weights["s2"] * unused_seats + weights["s3"] * preference_violation
        if cost:
            terms.append((variable, cost))
        if weights["s1"]:
            day_choices[exam.id, days[assignment.slot_id]].append(variable)

    if not weights["s1"]:
        return terms

    for left, right in combinations(case.exams, 2):
        shared_groups = len(set(left.student_group_ids).intersection(right.student_group_ids))
        if not shared_groups:
            continue
        for day in DAY_INDEX:
            left_choices = day_choices.get((left.id, day))
            right_choices = day_choices.get((right.id, day))
            if not left_choices or not right_choices:
                continue
            # same_day is 1 exactly when both exams are assigned to this day.
            left_on_day, right_on_day = sum(left_choices), sum(right_choices)
            same_day = model.new_bool_var(f"same_day/{left.id}/{right.id}/{day}")
            model.add(same_day <= left_on_day)
            model.add(same_day <= right_on_day)
            model.add(same_day >= left_on_day + right_on_day - 1)
            terms.append((same_day, weights["s1"] * shared_groups))

    return terms


# Turn fractions into whole numbers without rounding. Multiplying every cost
# by the same positive factor keeps the same best timetable.
def _integer_coefficients(costs: list[Fraction]) -> list[int]:
    if not costs:
        return []
    scale = lcm(*(cost.denominator for cost in costs))
    coefficients = [cost.numerator * (scale // cost.denominator) for cost in costs]
    divisor = gcd(*coefficients)
    coefficients = [coefficient // divisor for coefficient in coefficients]
    # Check the largest total the model could represent if every term were active.
    if sum(coefficients) > cp_model.INT_MAX:
        raise OverflowError("Integer objective exceeds the supported range")
    return coefficients
