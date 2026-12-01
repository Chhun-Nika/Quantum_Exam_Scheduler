from unittest import TestCase

from pydantic import ValidationError

from backend.api.schedules import QuantumNoiseRequest
from backend.core.case import SchedulingCase
from backend.solvers.quantum.noise import AerNoiseConfig
from backend.solvers.quantum.qaoa import QAOAConfig, solve_qaoa_paired
from backend.solvers.quantum.vqe import VQEConfig, solve_vqe_paired


def noise_case() -> SchedulingCase:
    return SchedulingCase.model_validate({
        "exams": [
            {"id": "A", "subject": "A", "student_group_ids": ["G"], "teacher_id": "T1", "headcount": 10},
            {"id": "B", "subject": "B", "student_group_ids": ["G"], "teacher_id": "T2", "headcount": 10},
        ],
        "student_groups": [{"id": "G", "student_count": 10}],
        "teachers": [{"id": "T1"}, {"id": "T2"}],
        "rooms": [{"id": "R", "capacity": 20}],
        "slots": [
            {"id": "S1", "day": "mon", "start_time": "09:00", "end_time": "10:00"},
            {"id": "S2", "day": "tue", "start_time": "09:00", "end_time": "10:00"},
        ],
    })


class NoiseSimulationTest(TestCase):
    noise = AerNoiseConfig(model="bit_flip", error_rate=0.02, readout_error=0.03)

    def assert_paired_metrics(self, pair, shots: int, seed: int):
        for run, noisy in ((pair.noiseless, False), (pair.noisy, True)):
            self.assertEqual(run.state, "completed")
            metrics = run.result.quantum
            self.assertEqual(metrics.measurement_shots, shots)
            self.assertEqual(metrics.sampling_seed, seed)
            self.assertIsNotNone(metrics.circuit_depth)
            self.assertGreaterEqual(metrics.feasible_shot_rate, 0)
            self.assertLessEqual(metrics.feasible_shot_rate, 1)
            self.assertEqual(metrics.noise_settings["enabled"], noisy)
            if noisy:
                self.assertEqual(metrics.noise_settings["readout_error"], 0.03)
                self.assertEqual(metrics.noise_settings["model"], "bit_flip")
            if run.result.outcome == "feasible":
                self.assertEqual(metrics.best_valid_score, run.result.score.total)

    def test_vqe_paired_ideal_and_noisy_runs_share_budget(self):
        config = VQEConfig(layers=1, max_evaluations=6, shots=32, seed=7)
        pair = solve_vqe_paired(noise_case(), config=config, noise=self.noise)
        self.assert_paired_metrics(pair, config.shots, config.seed)

    def test_qaoa_paired_ideal_and_noisy_runs_share_budget(self):
        config = QAOAConfig(repetitions=1, max_evaluations=6, shots=32, seed=7)
        pair = solve_qaoa_paired(noise_case(), config=config, noise=self.noise)
        self.assert_paired_metrics(pair, config.shots, config.seed)

    def test_error_rate_rejects_values_above_five_percent(self):
        with self.assertRaises(ValueError):
            AerNoiseConfig(model="phase_flip", error_rate=0.051)
        with self.assertRaises(ValidationError):
            QuantumNoiseRequest(model="bit_flip", error_rate=0.051)

    def test_api_noise_request_selects_exactly_one_supported_model(self):
        settings = QuantumNoiseRequest(model="phase_flip", error_rate=0.05, readout_error=0.01).to_config()
        self.assertEqual(settings.as_dict()["model"], "phase_flip")
        self.assertEqual(settings.as_dict()["error_rate"], 0.05)
        self.assertIsNone(QuantumNoiseRequest().to_config())

    def test_readout_is_selectable_as_a_standalone_noise_model(self):
        settings = QuantumNoiseRequest(model="readout", error_rate=0.03).to_config()
        self.assertEqual(settings.as_dict()["model"], "readout")
        self.assertEqual(settings.as_dict()["readout_error"], 0.03)
