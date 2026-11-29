from collections import defaultdict

from ortools.sat.python import cp_model

from backend.core.case import SchedulingCase, TimeSlot
from backend.core.result import ExamAssignment, RunReason

DAY_INDEX = {
    day: index for index, day in enumerate(
        ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    )
}
MINUTES_PER_DAY = 24 * 60


type AssignmentVariables = list[tuple[ExamAssignment, cp_model.IntVar]]


# Turn eligible exam, slot, and room choices into yes/no variables.
# Return the model and its choices, or give a reason if an exam has no choices.
def build_feasibility_model(
    case: SchedulingCase,
) -> tuple[cp_model.CpModel, AssignmentVariables, RunReason | None]:
    model = cp_model.CpModel()
    variables: AssignmentVariables = []
    resource_intervals: dict[tuple[str, str], list[cp_model.IntervalVar]] = defaultdict(list)
    teachers = {teacher.id: teacher for teacher in case.teachers}
    timings = {slot.id: _slot_timing(slot) for slot in case.slots}

    for exam in case.exams:
        eligible_rooms = [room for room in case.rooms if _allows(exam.allowed_room_ids, room.id)]
        rooms_that_fit = [room for room in eligible_rooms if room.capacity >= exam.headcount]
        teacher = teachers[exam.teacher_id]
        exam_variables: list[cp_model.IntVar] = []

        for slot in case.slots:
            if not _allows(exam.allowed_slot_ids, slot.id) or not _allows(teacher.available_slot_ids, slot.id):
                continue
            start, duration = timings[slot.id]
            slot_variables: list[cp_model.IntVar] = []
            for room in rooms_that_fit:
                if not _allows(room.available_slot_ids, slot.id):
                    continue
                name = f"{exam.id}/{slot.id}/{room.id}"
                selected = model.new_bool_var(f"assign/{name}")
                slot_variables.append(selected)
                variables.append((ExamAssignment(exam_id=exam.id, slot_id=slot.id, room_id=room.id), selected))
                resource_intervals["room", room.id].append(
                    model.new_optional_fixed_size_interval_var(start, duration, selected, f"room/{name}")
                )

            if slot_variables:
                exam_variables.extend(slot_variables)
                # Picking any room books this slot for the exam's teacher and groups.
                slot_selected = model.new_bool_var(f"slot/{exam.id}/{slot.id}")
                model.add(slot_selected == sum(slot_variables))
                interval = model.new_optional_fixed_size_interval_var(
                    start, duration, slot_selected, f"exam/{exam.id}/{slot.id}"
                )
                resource_intervals["teacher", teacher.id].append(interval)
                for group_id in exam.student_group_ids:
                    resource_intervals["group", group_id].append(interval)

        if not exam_variables:
            if eligible_rooms and not rooms_that_fit:
                reason = RunReason(
                    code="no_eligible_room_with_sufficient_capacity",
                    message=f"No eligible room seats all {exam.headcount} students for exam {exam.id}.",
                )
            else:
                reason = RunReason(
                    code="no_eligible_assignment",
                    message=f"Exam {exam.id} has no eligible room and slot combination.",
                )
            return model, variables, reason
        # Each exam must use exactly one of its eligible choices.
        model.add_exactly_one(exam_variables)

    # A room, teacher, or group can use only one active interval at a time.
    for intervals in resource_intervals.values():
        if len(intervals) > 1:
            model.add_no_overlap(intervals)
    return model, variables, None


# An unset list allows every option. An empty list allows none.
def _allows(allowed_ids: list[str] | None, resource_id: str) -> bool:
    return allowed_ids is None or resource_id in allowed_ids


# Return the start minute in the week and the duration. This keeps the same
# clock time on different days separate when checking for clashes.
def _slot_timing(slot: TimeSlot) -> tuple[int, int]:
    start_hour, start_minute = map(int, slot.start_time.split(":"))
    end_hour, end_minute = map(int, slot.end_time.split(":"))
    start = start_hour * 60 + start_minute
    end = end_hour * 60 + end_minute
    return DAY_INDEX[slot.day] * MINUTES_PER_DAY + start, end - start
