import json
from pathlib import Path
from threading import Event, Lock
from unittest import TestCase

from backend.core.case import SchedulingCase
from backend.core.result import SolverRun
from backend.solvers.comparison_queue import ComparisonJobService
from backend.solvers.quantum.noise import AerNoiseConfig

REFERENCE = Path(__file__).resolve().parents[1] / "data" / "reference_cases" / "feasible-case.json"


def load_case() -> SchedulingCase:
    payload = json.loads(REFERENCE.read_text(encoding="utf-8"))
    payload.pop("id")
    return SchedulingCase.model_validate(payload)


def completed_run(method: str) -> SolverRun:
    return SolverRun.model_validate({
        "run_id": f"returned-{method}",
        "method": method,
        "state": "completed",
        "elapsed_ms": 1,
        "result": {"outcome": "no_feasible_found"},
    })


class ComparisonJobServiceTest(TestCase):
    def test_noise_configuration_is_forwarded_to_the_queued_quantum_run(self) -> None:
        received = []

        def runner(case, methods, *, noise=None):
            received.append(noise)
            return [completed_run(methods[0])]

        noise = AerNoiseConfig(model="depolarizing", error_rate=0.01)
        service = ComparisonJobService(runner=runner)
        service.start()
        try:
            submitted = service.submit(load_case(), ["vqe"], noise=noise)
            finished = service.wait(submitted.job_id, timeout=2)
        finally:
            service.stop(timeout=2)

        self.assertEqual(finished.state, "completed")
        self.assertEqual(received, [noise])

    def test_running_snapshot_is_visible_while_solver_is_blocked(self) -> None:
        started = Event()
        release = Event()

        def runner(case, methods):
            started.set()
            release.wait(2)
            return [completed_run(methods[0])]

        service = ComparisonJobService(runner=runner)
        service.start()
        submitted = service.submit(load_case(), ["cp_sat"])
        try:
            self.assertTrue(started.wait(2))
            running = service.get(submitted.job_id)
            self.assertEqual((running.state, running.runs[0].state), ("running", "running"))
            self.assertIsNone(running.runs[0].elapsed_ms)
        finally:
            release.set()
            finished = service.wait(submitted.job_id, timeout=2)
            service.stop(timeout=2)

        self.assertEqual((finished.state, finished.runs[0].state), ("completed", "completed"))

    def test_worker_runs_methods_sequentially_in_request_order(self) -> None:
        calls = []
        lock = Lock()

        def runner(case, methods):
            with lock:
                calls.extend(methods)
            return [completed_run(methods[0])]

        service = ComparisonJobService(runner=runner)
        service.start()
        try:
            submitted = service.submit(load_case(), ["cp_sat", "exact_search", "qaoa"])
            finished = service.wait(submitted.job_id, timeout=2)
        finally:
            service.stop(timeout=2)

        self.assertIsNotNone(finished)
        self.assertEqual(calls, ["cp_sat", "exact_search", "qaoa"])
        self.assertEqual(finished.state, "completed")
        self.assertEqual([run.state for run in finished.runs], ["completed"] * 3)
        self.assertEqual(
            [run.run_id for run in finished.runs],
            [run.run_id for run in submitted.runs],
        )

    def test_solver_failure_does_not_stop_the_next_method(self) -> None:
        calls = []

        def runner(case, methods):
            calls.extend(methods)
            if methods[0] == "cp_sat":
                raise RuntimeError("private detail")
            return [completed_run(methods[0])]

        service = ComparisonJobService(runner=runner)
        service.start()
        try:
            with self.assertLogs("backend.solvers.comparison_queue", level="ERROR"):
                submitted = service.submit(load_case(), ["cp_sat", "exact_search"])
                finished = service.wait(submitted.job_id, timeout=2)
        finally:
            service.stop(timeout=2)

        self.assertEqual(calls, ["cp_sat", "exact_search"])
        self.assertEqual(finished.state, "completed")
        self.assertEqual([run.state for run in finished.runs], ["failed", "completed"])
        self.assertEqual(finished.runs[0].reason.code, "solver_failed")
        self.assertNotIn("private detail", finished.runs[0].reason.message)

    def test_get_returns_a_copy_and_unknown_jobs_return_none(self) -> None:
        service = ComparisonJobService(runner=lambda case, methods: [completed_run(methods[0])])
        submitted = service.submit(load_case(), ["cp_sat"])
        snapshot = service.get(submitted.job_id)
        snapshot.runs.clear()

        self.assertEqual(len(service.get(submitted.job_id).runs), 1)
        self.assertIsNone(service.get("missing"))

    def test_start_and_stop_are_idempotent(self) -> None:
        service = ComparisonJobService()
        service.start()
        service.start()
        service.stop(timeout=2)
        service.stop(timeout=2)

    def test_jobs_run_fifo_and_shutdown_drains_jobs_before_stopping(self) -> None:
        calls = []

        def runner(case, methods):
            calls.append(case.exams[0].id)
            return [completed_run(methods[0])]

        first_case = load_case()
        second_case = load_case()
        second_case.exams[0].id = "SECOND_JOB"
        service = ComparisonJobService(runner=runner)
        first = service.submit(first_case, ["cp_sat"])
        second = service.submit(second_case, ["cp_sat"])

        service.start()
        service.stop(timeout=2)

        self.assertEqual(calls, ["E1", "SECOND_JOB"])
        self.assertEqual(service.get(first.job_id).state, "completed")
        self.assertEqual(service.get(second.job_id).state, "completed")

    def test_all_ineligible_methods_complete_without_worker_execution(self) -> None:
        case = load_case().model_dump()
        case["slots"] += [
            {"id": "TUE_09", "day": "tue", "start_time": "09:00", "end_time": "11:00"},
            {"id": "TUE_11", "day": "tue", "start_time": "11:00", "end_time": "13:00"},
        ]
        case["rooms"] = [dict(room, capacity=40, available_slot_ids=None) for room in case["rooms"]]
        case["exams"] = [
            dict(case["exams"][0], id=f"E{i}", allowed_room_ids=None, allowed_slot_ids=None)
            for i in range(3)
        ]
        runner_called = False

        def runner(case, methods):
            nonlocal runner_called
            runner_called = True
            return [completed_run(methods[0])]

        service = ComparisonJobService(runner=runner)
        job = service.submit(SchedulingCase.model_validate(case), ["qaoa", "vqe"])

        self.assertEqual(job.state, "completed")
        self.assertEqual([run.state for run in job.runs], ["skipped", "skipped"])
        self.assertIsNotNone(service.wait(job.job_id, timeout=0))
        self.assertFalse(runner_called)

    def test_internal_job_failure_terminalizes_remaining_runs(self) -> None:
        class BrokenService(ComparisonJobService):
            def _execute(self, case, queued_run):
                raise RuntimeError("internal detail")

        service = BrokenService()
        service.start()
        try:
            with self.assertLogs("backend.solvers.comparison_queue", level="ERROR") as logs:
                submitted = service.submit(load_case(), ["cp_sat", "exact_search"])
                failed = service.wait(submitted.job_id, timeout=2)
        finally:
            service.stop(timeout=2)

        self.assertEqual(failed.state, "failed")
        self.assertEqual([run.state for run in failed.runs], ["failed", "failed"])
        self.assertEqual(failed.reason.code, "comparison_worker_failed")
        self.assertNotIn("internal detail", failed.reason.message)
        self.assertTrue(any("internal detail" in message for message in logs.output))

    def test_wait_returns_none_for_unknown_or_unfinished_job(self) -> None:
        service = ComparisonJobService(runner=lambda case, methods: [completed_run(methods[0])])
        job = service.submit(load_case(), ["cp_sat"])

        self.assertIsNone(service.wait("missing", timeout=0))
        self.assertIsNone(service.wait(job.job_id, timeout=0))
