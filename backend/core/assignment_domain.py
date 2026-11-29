"""Assignment choices that satisfy the local hard constraints."""

from collections.abc import Iterator, Sequence

from backend.core.case import ExamSession, Room, Teacher, TimeSlot


def allows(allowed_ids: list[str] | None, resource_id: str) -> bool:
    """An unset list allows every option. An empty list allows none."""
    return allowed_ids is None or resource_id in allowed_ids


def fitting_rooms(exam: ExamSession, rooms: Sequence[Room]) -> list[Room]:
    return [
        room for room in rooms
        if allows(exam.allowed_room_ids, room.id) and room.capacity >= exam.headcount
    ]


def eligible_slot_rooms(
    exam: ExamSession,
    teacher: Teacher,
    slots: Sequence[TimeSlot],
    rooms_that_fit: Sequence[Room],
) -> Iterator[tuple[TimeSlot, list[Room]]]:
    for slot in slots:
        if not allows(exam.allowed_slot_ids, slot.id) or not allows(teacher.available_slot_ids, slot.id):
            continue
        available = [room for room in rooms_that_fit if allows(room.available_slot_ids, slot.id)]
        if available:
            yield slot, available
