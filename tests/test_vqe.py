from itertools import product
from unittest import TestCase

import numpy as np
from qiskit.quantum_info import Statevector

from backend.core.validation import validate_timetable
from backend.solvers.quantum.encoding import build_one_hot_encoding
from backend.solvers.quantum.vqe import VQEConfig, build_vqe_circuit, solve_vqe
from tests.test_quantum_encoding import demo_case


class VQETest(TestCase):
    def test_qiskit_hamiltonian_uses_shared_ising_and_bit_order(self):
        encoding = build_one_hot_encoding(demo_case())
        hamiltonian, offset = encoding.to_ising()
        for bits in product((0, 1), repeat=encoding.qubit_count):
            index = sum(bit << i for i, bit in enumerate(bits))
            self.assertAlmostEqual(float(np.real(hamiltonian.to_matrix()[index, index])) + offset,
                                   float(encoding.energy(bits)))
        state = Statevector.from_instruction(build_vqe_circuit(4, 1, [0] * 8))
        self.assertAlmostEqual(float(np.real(state.expectation_value(hamiltonian))) + offset,
                               float(encoding.energy((0, 0, 0, 0))))

    def test_sampling_is_reproducible_and_returns_valid_timetable(self):
        case = demo_case()
        config = VQEConfig(shots=1024, max_evaluations=60, seed=12)
        first = solve_vqe(case, config=config)
        second = solve_vqe(case, config=config)
        self.assertEqual(first.result.outcome, "feasible")
        self.assertFalse(first.result.optimality_proven)
        self.assertEqual(validate_timetable(case, first.result.assignments).hard_violation_count, 0)
        metrics = first.result.quantum
        self.assertEqual(metrics.measurement_counts, second.result.quantum.measurement_counts)
        self.assertEqual(sum(metrics.measurement_counts.values()), config.shots)
        self.assertEqual(metrics.optimizer_settings["method"], "COBYLA")
        self.assertEqual(metrics.circuit_settings["bit_order"], "mapping_index_0_first")
        self.assertEqual(metrics.sampling_seed, 12)

    def test_no_feasible_sample_is_not_proof_of_infeasibility(self):
        case = demo_case()
        # Both exams must use the same slot and share a group, so no sample is feasible.
        for exam in case.exams:
            exam.allowed_slot_ids = ["MON_09"]
        result = solve_vqe(case, config=VQEConfig(shots=32, max_evaluations=10)).result
        self.assertEqual(result.outcome, "no_feasible_found")
        self.assertEqual(sum(result.quantum.measurement_counts.values()), 32)

    def test_qubit_limit_and_empty_domain(self):
        case = demo_case()
        self.assertEqual(solve_vqe(case, config=VQEConfig(qubit_limit=3)).state, "skipped")
        case.rooms[0].capacity = 1
        self.assertEqual(solve_vqe(case).result.outcome, "infeasible_proven")
