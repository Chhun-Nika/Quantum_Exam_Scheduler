"""Shared one-hot QUBO and Ising encoding for exam scheduling.

Coefficients use exact fractions; bits are ordered by exam, slot and room ID.
QUBO energy is offset + sum(Q[i,j] * x[i] * x[j]) for i <= j.
"""

from dataclasses import dataclass
from fractions import Fraction
from itertools import combinations
from typing import Sequence

from backend.core.case import SchedulingCase
from backend.core.result import ExamAssignment


class EmptyAssignmentDomain(ValueError):
    """A session cannot be assigned to any individually eligible slot and room."""

    def __init__(self, exam_id: str):
        self.exam_id = exam_id
        super().__init__(f"Exam {exam_id} has no eligible assignment")


@dataclass(frozen=True)
class DecodeResult:
    assignments: tuple[ExamAssignment, ...]
    missing_exam_ids: tuple[str, ...]
    duplicate_exam_ids: tuple[str, ...]

    @property
    def one_hot_valid(self) -> bool:
        return not self.missing_exam_ids and not self.duplicate_exam_ids


@dataclass(frozen=True)
class IsingModel:
    offset: Fraction
    linear: dict[int, Fraction]
    quadratic: dict[tuple[int, int], Fraction]

    def energy(self, spins: Sequence[int]) -> Fraction:
        if len(spins) != len(self.linear) or any(z not in (-1, 1) for z in spins):
            raise ValueError("Expected one spin (+1 or -1) per qubit")
        return (self.offset + sum(c * spins[i] for i, c in self.linear.items())
                + sum(c * spins[i] * spins[j] for (i, j), c in self.quadratic.items()))


@dataclass(frozen=True)
class OneHotEncoding:
    assignments: tuple[ExamAssignment, ...]
    exam_ids: tuple[str, ...]
    qubo: dict[tuple[int, int], Fraction]
    offset: Fraction
    hard_penalty: Fraction
    soft_upper_bound: Fraction

    @property
    def qubit_count(self) -> int:
        return len(self.assignments)

    def within_qubit_limit(self, limit: int) -> bool:
        if limit < 0:
            raise ValueError("qubit limit must be non-negative")
        return self.qubit_count <= limit

    def decode(self, bits: Sequence[int]) -> DecodeResult:
        if len(bits) != self.qubit_count or any(type(bit) not in (int, bool) or bit not in (0, 1) for bit in bits):
            raise ValueError("Expected one binary value per assignment, in mapping order")
        selected = tuple(a for bit, a in zip(bits, self.assignments) if bit)
        counts = {exam_id: sum(a.exam_id == exam_id for a in selected) for exam_id in self.exam_ids}
        return DecodeResult(selected, tuple(e for e, count in counts.items() if count == 0),
                            tuple(e for e, count in counts.items() if count > 1))

    def encode(self, assignments: Sequence[ExamAssignment]) -> tuple[int, ...]:
        keys = [(a.exam_id, a.slot_id, a.room_id) for a in assignments]
        allowed = {(a.exam_id, a.slot_id, a.room_id): i for i, a in enumerate(self.assignments)}
        if len(set(keys)) != len(keys) or any(key not in allowed for key in keys):
            raise ValueError("Assignments must be distinct and present in the mapping")
        bits = [0] * self.qubit_count
        for key in keys:
            bits[allowed[key]] = 1
        if not self.decode(bits).one_hot_valid:
            raise ValueError("Exactly one assignment per exam is required")
        return tuple(bits)

    def energy(self, bits: Sequence[int]) -> Fraction:
        self.decode(bits)  # Check shape and binary values, including invalid one-hot candidates.
        return self.offset + sum(c * bits[i] * bits[j] for (i, j), c in self.qubo.items())

    def to_ising(self) -> IsingModel:
        # x = (1 - z)/2, where computational |0> has z=+1.
        offset = self.offset
        linear = {i: Fraction(0) for i in range(self.qubit_count)}
        quadratic: dict[tuple[int, int], Fraction] = {}
        for (i, j), coefficient in self.qubo.items():
            if i == j:
                offset += coefficient / 2
                linear[i] -= coefficient / 2
            else:
                offset += coefficient / 4
                linear[i] -= coefficient / 4
                linear[j] -= coefficient / 4
                quadratic[i, j] = coefficient / 4
        return IsingModel(offset, linear, quadratic)


def build_one_hot_encoding(case: SchedulingCase) -> OneHotEncoding:
    """Build one shared encoding; raise EmptyAssignmentDomain if immediately infeasible."""
    exams = {e.id: e for e in case.exams}
    teachers = {t.id: t for t in case.teachers}
    rooms = {r.id: r for r in case.rooms}
    slots = {s.id: s for s in case.slots}

    def allows(options, identifier):
        return options is None or identifier in options

    assignments = []
    for exam in sorted(case.exams, key=lambda e: e.id):
        start = len(assignments)
        teacher = teachers[exam.teacher_id]
        for slot in sorted(case.slots, key=lambda s: s.id):
            for room in sorted(case.rooms, key=lambda r: r.id):
                if (room.capacity >= exam.headcount and allows(exam.allowed_room_ids, room.id)
                    and allows(exam.allowed_slot_ids, slot.id) and allows(teacher.available_slot_ids, slot.id)
                    and allows(room.available_slot_ids, slot.id)):
                    assignments.append(ExamAssignment(exam_id=exam.id, slot_id=slot.id, room_id=room.id))
        if len(assignments) == start:
            raise EmptyAssignmentDomain(exam.id)

    def weight(name):
        setting = case.soft_objectives.get(name)
        return Fraction(str(setting.weight)) if setting and setting.enabled else (Fraction(0) if setting else Fraction(1))

    w1, w2, w3 = (weight(name) for name in ("s1", "s2", "s3"))
    # Any valid schedule has S1 <= shared group pairs, S2 <= 1, S3 <= number of exams.
    bound = (w1 * sum(len(set(a.student_group_ids) & set(b.student_group_ids))
                      for a, b in combinations(case.exams, 2)) + w2 + w3 * len(case.exams))
    penalty = bound + 1
    qubo: dict[tuple[int, int], Fraction] = {}

    def add(i, j, value):
        key = (min(i, j), max(i, j))
        qubo[key] = qubo.get(key, Fraction(0)) + value

    by_exam = {exam_id: [] for exam_id in sorted(exams)}
    for i, a in enumerate(assignments):
        by_exam[a.exam_id].append(i)
        exam, room = exams[a.exam_id], rooms[a.room_id]
        preferred = teachers[exam.teacher_id].preferred_slot_ids
        add(i, i, -penalty + w2 * Fraction(room.capacity - exam.headcount, room.capacity * len(exams))
            + w3 * int(bool(preferred) and a.slot_id not in preferred))
    for indices in by_exam.values():
        for i, j in combinations(indices, 2):
            add(i, j, 2 * penalty)
    for (i, a), (j, b) in combinations(enumerate(assignments), 2):
        if a.exam_id == b.exam_id:
            continue
        ea, eb = exams[a.exam_id], exams[b.exam_id]
        sa, sb = slots[a.slot_id], slots[b.slot_id]
        shared_groups = len(set(ea.student_group_ids) & set(eb.student_group_ids))
        if sa.day == sb.day:
            add(i, j, w1 * shared_groups)
            if sa.start_time < sb.end_time and sb.start_time < sa.end_time:
                clashes = int(bool(shared_groups)) + int(ea.teacher_id == eb.teacher_id) + int(a.room_id == b.room_id)
                add(i, j, penalty * clashes)
    return OneHotEncoding(tuple(assignments), tuple(by_exam), {k: v for k, v in qubo.items() if v},
                          penalty * len(exams), penalty, bound)
