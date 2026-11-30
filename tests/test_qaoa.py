from unittest import TestCase

from backend.core.validation import validate_timetable
from backend.solvers.quantum.qaoa import QAOAConfig, solve_qaoa
from tests.test_quantum_encoding import demo_case


class QAOATest(TestCase):
    def test_qiskit_qaoa_samples_and_decodes_a_valid_timetable(self):
        case = demo_case()
        config = QAOAConfig(shots=128, max_evaluations=12, seed=12)
        first = solve_qaoa(case, config=config)
        second = solve_qaoa(case, config=config)
        self.assertEqual(first.state, "completed")
        self.assertIn(first.result.outcome, {"feasible", "no_feasible_found"})
        metrics = first.result.quantum
        self.assertEqual(metrics.simulator, "qiskit_statevector_sampler")
        self.assertEqual(metrics.circuit_settings["algorithm"], "qaoa")
        self.assertEqual(metrics.circuit_settings["bit_order"], "mapping_index_0_first")
        self.assertEqual(sum(metrics.measurement_counts.values()), config.shots)
        self.assertEqual(metrics.measurement_counts, second.result.quantum.measurement_counts)
        if first.result.outcome == "feasible":
            self.assertEqual(validate_timetable(case, first.result.assignments).hard_violation_count, 0)
            self.assertFalse(first.result.optimality_proven)

    def test_qubit_limit_and_empty_domain(self):
        case = demo_case()
        self.assertEqual(solve_qaoa(case, config=QAOAConfig(qubit_limit=3)).state, "skipped")
        case.rooms[0].capacity = 1
        self.assertEqual(solve_qaoa(case).result.outcome, "infeasible_proven")
