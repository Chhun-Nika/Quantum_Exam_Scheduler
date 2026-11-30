"""Shared Qiskit Optimization model for one-hot examination scheduling.

Decision variables are created in deterministic exam/slot/room order. Qiskit
converts exactly-one linear constraints to QUBO; conflict penalties remain
quadratic terms so conversion does not create avoidable slack variables.
"""

from dataclasses import dataclass
from itertools import combinations
from typing import Sequence

from qiskit.quantum_info import SparsePauliOp
from qiskit_optimization import QuadraticProgram
from qiskit_optimization.converters import QuadraticProgramToQubo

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
class OneHotEncoding:
    """The shared scheduling model and its Qiskit-generated QUBO/Ising forms."""

    assignments: tuple[ExamAssignment, ...]
    exam_ids: tuple[str, ...]
    problem: QuadraticProgram
    converter: QuadraticProgramToQubo
    qubo: QuadraticProgram
    hamiltonian: SparsePauliOp
    ising_offset: float
    hard_penalty: float
    soft_upper_bound: float

    @property
    def original_variable_count(self) -> int:
        return len(self.assignments)

    @property
    def auxiliary_variable_count(self) -> int:
        return self.qubo.get_num_vars() - self.original_variable_count

    @property
    def qubit_count(self) -> int:
        return self.hamiltonian.num_qubits

    @property
    def variable_names(self) -> tuple[str, ...]:
        return tuple(variable.name for variable in self.qubo.variables)

    def within_qubit_limit(self, limit: int) -> bool:
        if limit < 0:
            raise ValueError("qubit limit must be non-negative")
        return self.qubit_count <= limit

    def decode(self, bits: Sequence[int]) -> DecodeResult:
        if (len(bits) != self.qubit_count
                or any(type(bit) not in (int, bool) or bit not in (0, 1) for bit in bits)):
            raise ValueError("Expected one binary value per QUBO variable, in QUBO variable order")
        # Interpret through Qiskit so future conversion-added auxiliary bits are
        # removed using the same converter that produced the QUBO.
        original_bits = self.converter.interpret(list(bits))
        selected = tuple(a for bit, a in zip(original_bits, self.assignments) if round(float(bit)))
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

    def energy(self, bits: Sequence[int]) -> float:
        self.decode(bits)
        return float(self.qubo.objective.evaluate(list(bits)))

    def to_ising(self) -> tuple[SparsePauliOp, float]:
        """Return Qiskit's Hamiltonian and its separate constant offset."""
        return self.hamiltonian, self.ising_offset


def _weight(case: SchedulingCase, name: str) -> float:
    setting = case.soft_objectives.get(name)
    if setting is None:
        return 1.0
    return float(setting.weight) if setting.enabled else 0.0


def build_one_hot_encoding(case: SchedulingCase) -> OneHotEncoding:
    """Build the common Qiskit Optimization model or report an empty domain."""
    exams = {exam.id: exam for exam in case.exams}
    teachers = {teacher.id: teacher for teacher in case.teachers}
    rooms = {room.id: room for room in case.rooms}
    slots = {slot.id: slot for slot in case.slots}

    def allows(options, identifier):
        return options is None or identifier in options

    assignments: list[ExamAssignment] = []
    by_exam: dict[str, list[int]] = {}
    for exam in sorted(case.exams, key=lambda item: item.id):
        indices: list[int] = []
        teacher = teachers[exam.teacher_id]
        for slot in sorted(case.slots, key=lambda item: item.id):
            for room in sorted(case.rooms, key=lambda item: item.id):
                if (room.capacity >= exam.headcount and allows(exam.allowed_room_ids, room.id)
                        and allows(exam.allowed_slot_ids, slot.id)
                        and allows(teacher.available_slot_ids, slot.id)
                        and allows(room.available_slot_ids, slot.id)):
                    indices.append(len(assignments))
                    assignments.append(ExamAssignment(exam_id=exam.id, slot_id=slot.id, room_id=room.id))
        if not indices:
            raise EmptyAssignmentDomain(exam.id)
        by_exam[exam.id] = indices

    w1, w2, w3 = (_weight(case, name) for name in ("s1", "s2", "s3"))
    soft_upper_bound = (
        w1 * sum(len(set(left.student_group_ids) & set(right.student_group_ids))
                 for left, right in combinations(case.exams, 2))
        + w2 + w3 * len(case.exams)
    )
    hard_penalty = soft_upper_bound + 1.0
    problem = QuadraticProgram("exam_schedule")
    names = [f"x_{index}" for index in range(len(assignments))]
    for name in names:
        problem.binary_var(name)
    for exam_id, indices in by_exam.items():
        problem.linear_constraint({names[index]: 1.0 for index in indices}, "==", 1.0, f"exactly_one_{exam_id}")

    linear: dict[str, float] = {}
    quadratic: dict[tuple[str, str], float] = {}

    def add_linear(index: int, value: float) -> None:
        linear[names[index]] = linear.get(names[index], 0.0) + value

    def add_quadratic(left: int, right: int, value: float) -> None:
        key = (names[min(left, right)], names[max(left, right)])
        quadratic[key] = quadratic.get(key, 0.0) + value

    for index, assignment in enumerate(assignments):
        exam, room = exams[assignment.exam_id], rooms[assignment.room_id]
        preferred = teachers[exam.teacher_id].preferred_slot_ids
        add_linear(index, w2 * (room.capacity - exam.headcount) / (room.capacity * len(exams)))
        add_linear(index, w3 * int(bool(preferred) and assignment.slot_id not in preferred))

    for (left_index, left), (right_index, right) in combinations(enumerate(assignments), 2):
        if left.exam_id == right.exam_id:
            continue
        left_exam, right_exam = exams[left.exam_id], exams[right.exam_id]
        left_slot, right_slot = slots[left.slot_id], slots[right.slot_id]
        shared_groups = len(set(left_exam.student_group_ids) & set(right_exam.student_group_ids))
        if left_slot.day == right_slot.day:
            add_quadratic(left_index, right_index, w1 * shared_groups)
            if left_slot.start_time < right_slot.end_time and right_slot.start_time < left_slot.end_time:
                clashes = int(bool(shared_groups)) + int(left_exam.teacher_id == right_exam.teacher_id) + int(left.room_id == right.room_id)
                if clashes:
                    add_quadratic(left_index, right_index, hard_penalty * clashes)

    problem.minimize(linear=linear, quadratic={key: value for key, value in quadratic.items() if value})
    converter = QuadraticProgramToQubo(penalty=hard_penalty)
    qubo = converter.convert(problem)
    hamiltonian, offset = qubo.to_ising()
    return OneHotEncoding(tuple(assignments), tuple(sorted(by_exam)), problem, converter, qubo,
                          hamiltonian, float(offset), hard_penalty, soft_upper_bound)
