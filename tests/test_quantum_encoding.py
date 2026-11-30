import json
from itertools import product
from pathlib import Path
from unittest import TestCase

import numpy as np

from backend.core.case import SchedulingCase
from backend.core.scoring import score_soft_constraints
from backend.core.validation import validate_timetable
from backend.solvers.quantum.encoding import EmptyAssignmentDomain, build_one_hot_encoding


def demo_case():
    path = Path(__file__).resolve().parent / "data" / "tiny-optimization-case.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    # Two time choices and one room per exam: four qubits, 16 bitstrings.
    data["slots"] = data["slots"][:2]
    data["teachers"][1]["preferred_slot_ids"] = ["MON_13"]
    data["rooms"] = data["rooms"][:1]
    return SchedulingCase.model_validate(data)


class QuantumEncodingTest(TestCase):
    def test_enumeration_matches_validator_score_and_ising(self):
        case = demo_case()
        encoding = build_one_hot_encoding(case)
        self.assertEqual(encoding.qubit_count, 4)
        self.assertTrue(encoding.within_qubit_limit(4))
        self.assertFalse(encoding.within_qubit_limit(3))
        self.assertEqual(encoding.original_variable_count, 4)
        self.assertEqual(encoding.auxiliary_variable_count, 0)
        valid_energies, invalid_energies = [], []
        for bits in product((0, 1), repeat=encoding.qubit_count):
            decoded = encoding.decode(bits)
            energy = encoding.energy(bits)
            hamiltonian, offset = encoding.to_ising()
            index = sum(bit << i for i, bit in enumerate(bits))
            self.assertAlmostEqual(energy, float(np.real(hamiltonian.to_matrix()[index, index])) + offset)
            valid = decoded.one_hot_valid and not validate_timetable(case, decoded.assignments).hard_violation_count
            if valid:
                score = score_soft_constraints(case.model_dump(), [a.model_dump() for a in decoded.assignments])
                self.assertAlmostEqual(float(energy), score.weighted_total)
                self.assertEqual(encoding.encode(decoded.assignments), bits)
                valid_energies.append(energy)
            else:
                invalid_energies.append(energy)
        self.assertTrue(valid_energies)
        self.assertGreater(min(invalid_energies), max(valid_energies))

    def test_missing_duplicate_and_invalid_bitstrings(self):
        encoding = build_one_hot_encoding(demo_case())
        self.assertEqual(encoding.decode((0, 0, 0, 0)).missing_exam_ids, ("ML", "QC"))
        result = encoding.decode((1, 1, 0, 0))
        self.assertEqual(result.duplicate_exam_ids, ("ML",))
        self.assertEqual(result.missing_exam_ids, ("QC",))
        with self.assertRaises(ValueError):
            encoding.decode((0, 2, 0, 0))
        with self.assertRaises(ValueError):
            encoding.encode(result.assignments)

    def test_filters_capacity_and_availability_and_reports_empty_domain(self):
        case = demo_case()
        case.rooms[0].available_slot_ids = ["MON_09"]
        encoding = build_one_hot_encoding(case)
        self.assertEqual(encoding.qubit_count, 2)
        case.rooms[0].capacity = 1
        with self.assertRaises(EmptyAssignmentDomain):
            build_one_hot_encoding(case)

    def test_weighted_scores_with_different_days_and_disabled_objective(self):
        path = Path(__file__).resolve().parent / "data" / "tiny-optimization-case.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        data["rooms"] = data["rooms"][:1]
        data["soft_objectives"] = {"s1": {"enabled": True, "weight": 2.5},
                                   "s2": {"enabled": False, "weight": 9},
                                   "s3": {"enabled": True, "weight": 0.3}}
        case = SchedulingCase.model_validate(data)
        encoding = build_one_hot_encoding(case)
        scored = []
        invalid = []
        for bits in product((0, 1), repeat=encoding.qubit_count):
            decoded = encoding.decode(bits)
            if decoded.one_hot_valid and not validate_timetable(case, decoded.assignments).hard_violation_count:
                score = score_soft_constraints(case.model_dump(), [a.model_dump() for a in decoded.assignments],
                                               weights={"s1": 2.5, "s2": 0, "s3": 0.3})
                self.assertAlmostEqual(float(encoding.energy(bits)), score.weighted_total)
                scored.append(encoding.energy(bits))
            else:
                invalid.append(encoding.energy(bits))
        self.assertGreater(len(set(scored)), 1)
        self.assertGreater(min(invalid), max(scored))
