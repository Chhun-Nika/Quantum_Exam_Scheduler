import asyncio
import json
from pathlib import Path
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

from httpx import ASGITransport, AsyncClient

from backend.api.schedules import MAX_BODY_BYTES, comparison_jobs
from backend.core.case import SchedulingCase
from backend.core.result import EligibilityReport, SolverRun
from backend.main import app
from backend.solvers.classical.brute_force import solve_brute_force
from backend.solvers.classical.cp_sat import solve_cp_sat
from backend.solvers.scheduling import assess_eligibility

REFERENCES = Path(__file__).resolve().parents[1] / "data" / "reference_cases"


def load_case(name: str = "feasible-case.json") -> dict:
    case = json.loads((REFERENCES / name).read_text(encoding="utf-8"))
    case.pop("id")
    return case


class ScheduleApiTest(IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.client = await self.enterAsyncContext(
            AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver")
        )

    async def eligibility(self, case: dict) -> EligibilityReport:
        response = await self.client.post("/api/schedules/eligibility", json={"case": case})
        self.assertEqual(response.status_code, 200, response.text)
        return EligibilityReport.model_validate(response.json())

    async def compare(self, case: dict, methods: list[str]):
        submitted = await self.client.post(
            "/api/schedules/compare", json={"case": case, "methods": methods}
        )
        self.assertEqual(submitted.status_code, 202, submitted.text)
        job_id = submitted.json()["job_id"]
        finished = await asyncio.to_thread(comparison_jobs.wait, job_id, 10)
        self.assertIsNotNone(finished, "Comparison job did not finish before the test timeout")
        response = await self.client.get(f"/api/schedules/compare/{job_id}")
        self.assertEqual(response.status_code, 200, response.text)
        return response

    async def test_eligibility_counts_local_choices_and_reports_all_methods(self) -> None:
        case = load_case()
        report = await self.eligibility(case)
        self.assertEqual((report.logical_qubits, report.quantum_qubit_budget), (2, 16))
        self.assertTrue(report.methods["cp_sat"].eligible)
        self.assertTrue(report.methods["exact_search"].eligible)
        for method in ("qaoa", "vqe"):
            self.assertTrue(report.methods[method].eligible)

        case["teachers"][0]["available_slot_ids"] = ["MON_09"]
        report = await self.eligibility(case)
        self.assertEqual(report.logical_qubits, 1)
        self.assertTrue(report.methods["cp_sat"].eligible)

    async def test_eligibility_keeps_candidate_and_qubit_limits_separate(self) -> None:
        case = load_case()
        exam = case["exams"][0]
        case["rooms"] = [dict(room, capacity=40, available_slot_ids=None) for room in case["rooms"]]
        case["slots"] += [
            {"id": "TUE_09", "day": "tue", "start_time": "09:00", "end_time": "11:00"},
            {"id": "TUE_11", "day": "tue", "start_time": "11:00", "end_time": "13:00"},
        ]
        case["exams"] = [
            dict(exam, id=f"E{i}", allowed_room_ids=None, allowed_slot_ids=None) for i in range(2)
        ]
        report = await self.eligibility(case)
        self.assertEqual(report.logical_qubits, 16)
        self.assertTrue(report.methods["qaoa"].eligible)

        case["exams"].append(dict(exam, id="E2", allowed_room_ids=None, allowed_slot_ids=None))
        report = await self.eligibility(case)
        self.assertEqual(report.logical_qubits, 24)
        self.assertTrue(report.methods["exact_search"].eligible)
        for method in ("qaoa", "vqe"):
            self.assertEqual(report.methods[method].reason.code, "quantum_qubit_budget_exceeded")

        case["teachers"][0]["available_slot_ids"] = ["MON_09"]
        case["rooms"][0]["available_slot_ids"] = ["MON_09"]
        case["rooms"][1]["available_slot_ids"] = []
        case["exams"] = [
            dict(exam, id=f"E{i}", allowed_room_ids=None, allowed_slot_ids=None) for i in range(9)
        ]
        # The web API correctly limits V1 to four sessions. Exercise the shared
        # solver eligibility service directly for this larger synthetic case.
        report = assess_eligibility(SchedulingCase.model_validate(case))
        self.assertEqual(report.logical_qubits, 9)
        self.assertTrue(report.methods["qaoa"].eligible)
        exact = solve_brute_force(SchedulingCase.model_validate(case))
        self.assertEqual(exact.state, "skipped")
        self.assertEqual(exact.search_statistics.total_candidates, 8**9)
        self.assertEqual(report.methods["exact_search"].reason.code, exact.reason.code)

    async def test_invalid_case_returns_422_from_eligibility(self) -> None:
        case = load_case()
        case["exams"][0]["allowed_room_ids"] = ["UNKNOWN"]
        response = await self.client.post("/api/schedules/eligibility", json={"case": case})
        self.assertEqual(response.status_code, 422, response.text)

    async def test_cp_sat_proves_reference_optimum_without_a_deadline(self) -> None:
        with patch("backend.solvers.scheduling.solve_cp_sat", wraps=solve_cp_sat) as solver:
            response = await self.compare(load_case(), ["cp_sat"])
        self.assertEqual(response.status_code, 200, response.text)
        solver.assert_called_once()
        self.assertEqual(len(solver.call_args.args), 1)
        self.assertEqual(solver.call_args.kwargs, {})
        (payload,) = response.json()["runs"]
        run = SolverRun.model_validate(payload)
        self.assertEqual((run.method, run.state), ("cp_sat", "completed"))
        self.assertGreaterEqual(run.elapsed_ms, 0)
        expected = json.loads((REFERENCES / "feasible-expected-result.json").read_text(encoding="utf-8"))
        self.assertEqual(run.result.model_dump(exclude_none=True), expected)

    async def test_compare_returns_a_job_that_can_be_polled(self) -> None:
        response = await self.client.post(
            "/api/schedules/compare", json={"case": load_case(), "methods": ["cp_sat"]}
        )
        self.assertEqual(response.status_code, 202, response.text)
        submitted = response.json()
        self.assertEqual(submitted["state"], "queued")
        self.assertEqual(submitted["runs"][0]["state"], "queued")

        finished = await asyncio.to_thread(comparison_jobs.wait, submitted["job_id"], 10)
        self.assertEqual(finished.state, "completed")
        polled = await self.client.get(f"/api/schedules/compare/{submitted['job_id']}")
        self.assertEqual(polled.status_code, 200, polled.text)
        self.assertEqual(polled.json()["runs"][0]["state"], "completed")

    async def test_unknown_comparison_job_returns_404(self) -> None:
        response = await self.client.get("/api/schedules/compare/missing")
        self.assertEqual(response.status_code, 404, response.text)
        self.assertEqual(response.json()["detail"], "Comparison job not found.")

    async def test_valid_capacity_conflict_returns_proven_infeasibility(self) -> None:
        response = await self.compare(load_case("infeasible-capacity-case.json"), ["cp_sat"])
        self.assertEqual(response.status_code, 200, response.text)
        (payload,) = response.json()["runs"]
        run = SolverRun.model_validate(payload)
        self.assertEqual((run.state, run.result.outcome), ("completed", "infeasible_proven"))
        self.assertIsNone(run.result.assignments)
        self.assertIsNone(run.result.score)

    async def test_bad_priorities_and_unknown_preferred_slots_stop_dispatch(self) -> None:
        invalid_cases = []
        for weight in (11, 3.5):
            case = load_case()
            case["soft_objectives"]["s3"]["weight"] = weight
            invalid_cases.append(case)
        case = load_case()
        case["soft_objectives"]["s3"] = {"enabled": True, "weight": 0}
        invalid_cases.append(case)
        case = load_case()
        case["teachers"][0]["preferred_slot_ids"] = ["UNKNOWN"]
        invalid_cases.append(case)
        for field, value in (("teacher_id", "UNKNOWN"), ("allowed_room_ids", ["UNKNOWN"])):
            case = load_case()
            case["exams"][0][field] = value
            invalid_cases.append(case)
        case = load_case()
        case["teachers"][0]["preferred_slot_ids"] = ["MON_09", "MON_09"]
        invalid_cases.append(case)
        with patch("backend.solvers.scheduling.solve_cp_sat") as solver:
            for case in invalid_cases:
                response = await self.client.post(
                    "/api/schedules/compare", json={"case": case, "methods": ["cp_sat"]}
                )
                self.assertEqual(response.status_code, 422, response.text)
        solver.assert_not_called()

    async def test_zero_weight_disables_a_soft_objective(self) -> None:
        case = load_case()
        case["soft_objectives"]["s3"] = {"enabled": False, "weight": 0}
        response = await self.compare(case, ["cp_sat"])
        self.assertEqual(response.status_code, 200, response.text)
        run = SolverRun.model_validate(response.json()["runs"][0])
        self.assertEqual(run.result.score.components.s3.weight, 0)
        self.assertFalse(run.result.score.components.s3.enabled)

    async def test_comparison_uses_shared_s3_priorities_for_both_solvers(self) -> None:
        scenarios = (
            (["MON_09"], True, 1, 10),
            (["MON_09", "MON_11"], True, 0, 0),
            ([], True, 0, 0),
            (None, True, 0, 0),
            (["MON_09"], False, 1, 0),
        )
        for preferred_slots, enabled, raw, total in scenarios:
            with self.subTest(preferred_slots=preferred_slots, enabled=enabled):
                case = load_case()
                case["teachers"][0]["preferred_slot_ids"] = preferred_slots
                case["soft_objectives"] = {
                    "s1": {"enabled": False, "weight": 0},
                    "s2": {"enabled": False, "weight": 0},
                    "s3": {"enabled": enabled, "weight": 10 if enabled else 0},
                }
                response = await self.compare(case, ["cp_sat", "exact_search"])
                self.assertEqual(response.status_code, 200, response.text)
                for payload in response.json()["runs"]:
                    run = SolverRun.model_validate(payload)
                    self.assertTrue(run.result.optimality_proven)
                    self.assertEqual(run.result.score.components.s3.model_dump(), {
                        "value": raw, "enabled": enabled, "weight": 10 if enabled else 0,
                    })
                    self.assertEqual(run.result.score.total, total)

    async def test_omitted_teacher_preferences_are_accepted(self) -> None:
        case = load_case()
        case["teachers"][0].pop("preferred_slot_ids")
        response = await self.compare(case, ["cp_sat", "exact_search"])
        self.assertEqual(response.status_code, 200, response.text)
        for payload in response.json()["runs"]:
            run = SolverRun.model_validate(payload)
            self.assertEqual(run.result.score.components.s3.value, 0)

    async def test_comparison_runs_classical_methods_and_preserves_requested_order(self) -> None:
        case = load_case()
        methods = ["qaoa", "exact_search", "cp_sat", "vqe"]
        report = await self.eligibility(case)
        with patch("backend.solvers.scheduling.solve_brute_force", wraps=solve_brute_force) as exact:
            with patch("backend.solvers.scheduling.solve_cp_sat", wraps=solve_cp_sat) as cp_sat:
                response = await self.compare(case, methods)

        self.assertEqual(response.status_code, 200, response.text)
        exact.assert_called_once_with(SchedulingCase.model_validate(case))
        cp_sat.assert_called_once_with(SchedulingCase.model_validate(case))
        runs = [SolverRun.model_validate(item) for item in response.json()["runs"]]
        self.assertEqual([run.method for run in runs], methods)
        self.assertEqual(len({run.run_id for run in runs}), len(methods))
        for run in (runs[0], runs[3]):
            self.assertEqual(run.state, "completed")
            self.assertGreaterEqual(run.elapsed_ms, 0)
            self.assertIn(run.result.outcome, {"feasible", "no_feasible_found"})
            self.assertFalse(run.result.optimality_proven) if run.result.outcome == "feasible" else None
        for run in runs[1:3]:
            self.assertEqual(run.state, "completed")
            self.assertTrue(run.result.optimality_proven)
            self.assertEqual(run.result.validation.hard_violation_count, 0)
            self.assertAlmostEqual(run.result.score.total, 2.225)
            self.assertGreaterEqual(run.elapsed_ms, 0)
        stats = runs[1].search_statistics
        self.assertTrue(stats.search_completed)
        self.assertEqual(stats.checked_candidates, stats.total_candidates)

    async def test_comparison_can_serialize_a_timed_out_incumbent(self) -> None:
        payload = load_case()
        run = solve_cp_sat(SchedulingCase.model_validate(payload)).model_dump()
        run["state"] = "timed_out"
        run["reason"] = {"code": "time_limit", "message": "The search reached its time limit."}
        run["result"]["optimality_proven"] = False
        with patch("backend.solvers.scheduling.solve_cp_sat", return_value=SolverRun.model_validate(run)):
            response = await self.compare(payload, ["cp_sat"])

        self.assertEqual(response.status_code, 200, response.text)
        (wire_run,) = response.json()["runs"]
        self.assertEqual(wire_run["state"], "timed_out")
        self.assertFalse(wire_run["result"]["optimality_proven"])
        self.assertEqual(wire_run["result"]["validation"]["hard_violation_count"], 0)
        self.assertEqual(wire_run["result"]["score"]["total"], 2.225)

    async def test_solver_failure_preserves_other_results(self) -> None:
        with patch("backend.solvers.scheduling.solve_cp_sat", side_effect=RuntimeError("private detail")):
            with self.assertLogs("backend.solvers.scheduling", level="ERROR"):
                response = await self.compare(load_case(), ["cp_sat", "exact_search"])

        self.assertEqual(response.status_code, 200, response.text)
        failed, exact = (SolverRun.model_validate(item) for item in response.json()["runs"])
        self.assertEqual((failed.state, failed.reason.code), ("failed", "solver_failed"))
        self.assertIsNone(failed.result)
        self.assertNotIn("private detail", failed.reason.message)
        self.assertTrue(exact.result.optimality_proven)
        self.assertAlmostEqual(exact.result.score.total, 2.225)

    async def test_comparison_rechecks_candidate_and_qubit_limits(self) -> None:
        case = load_case()
        exam = case["exams"][0]
        case["rooms"] = [dict(room, capacity=40, available_slot_ids=None) for room in case["rooms"]]
        case["slots"] += [
            {"id": "TUE_09", "day": "tue", "start_time": "09:00", "end_time": "11:00"},
            {"id": "TUE_11", "day": "tue", "start_time": "11:00", "end_time": "13:00"},
        ]
        case["exams"] = [
            dict(exam, id=f"E{i}", allowed_room_ids=None, allowed_slot_ids=None) for i in range(3)
        ]
        report = await self.eligibility(case)
        methods = ["qaoa", "vqe"]
        response = await self.compare(case, methods)

        self.assertEqual(response.status_code, 200, response.text)
        runs = [SolverRun.model_validate(item) for item in response.json()["runs"]]
        self.assertEqual([run.state for run in runs], ["skipped", "skipped"])
        self.assertEqual([run.reason for run in runs], [report.methods[method].reason for method in methods])

    async def test_invalid_method_lists_stop_dispatch(self) -> None:
        with patch.object(comparison_jobs, "submit") as submit:
            for methods in ([], ["cp_sat", "cp_sat"], ["unknown"], ["cp_sat"] * 5):
                response = await self.client.post(
                    "/api/schedules/compare", json={"case": load_case(), "methods": methods}
                )
                self.assertEqual(response.status_code, 422, response.text)
        submit.assert_not_called()

    async def test_case_size_limits_reject_before_solver_dispatch(self) -> None:
        case = load_case()
        exam = case["exams"][0]
        many_exams = {**case, "exams": [dict(exam, id=f"E{i}") for i in range(5)]}
        many_rooms = {**case, "rooms": [*case["rooms"], {"id": "R3", "capacity": 40}]}
        with patch.object(comparison_jobs, "submit") as submit:
            for invalid, expected in ((many_exams, "4 examination sessions"), (many_rooms, "2 classrooms")):
                response = await self.client.post(
                    "/api/schedules/compare", json={"case": invalid, "methods": ["cp_sat"]}
                )
                self.assertEqual(response.status_code, 422, response.text)
                self.assertIn(expected, response.json()["detail"][0]["msg"])
        submit.assert_not_called()

    async def test_all_v1_resource_limits_return_clear_errors(self) -> None:
        case = load_case()
        exam = case["exams"][0]
        cases = []

        many_subjects = {**case, "exams": [dict(exam, id=f"E{i}", subject=f"S{i}") for i in range(5)]}
        cases.append((many_subjects, "at most 4 subjects"))
        many_groups = {**case, "student_groups": [
            *case["student_groups"],
            *({"id": f"GX{i}", "student_count": 10} for i in range(3)),
        ]}
        cases.append((many_groups, "at most 4 student groups"))
        many_teachers = {**case, "teachers": [
            *case["teachers"],
            *({"id": f"TX{i}"} for i in range(4)),
        ]}
        cases.append((many_teachers, "at most 4 teachers"))
        three_days = {**case, "slots": [
            *case["slots"],
            {"id": "TUE_09", "day": "tue", "start_time": "09:00", "end_time": "11:00"},
            {"id": "WED_09", "day": "wed", "start_time": "09:00", "end_time": "11:00"},
        ]}
        cases.append((three_days, "at most 2 examination days"))
        three_slots = {**case, "slots": [
            *case["slots"],
            {"id": "MON_13", "day": "mon", "start_time": "13:00", "end_time": "15:00"},
        ]}
        cases.append((three_slots, "at most 2 timeslots"))
        too_many_students = {**case, "student_groups": [
            {**case["student_groups"][0], "student_count": 201}, *case["student_groups"][1:],
        ]}
        cases.append((too_many_students, "at most 200 students"))
        too_large_room = {**case, "rooms": [
            {**case["rooms"][0], "capacity": 201}, *case["rooms"][1:],
        ]}
        cases.append((too_large_room, "at most 200 seats"))

        with patch.object(comparison_jobs, "submit") as submit:
            for invalid, expected in cases:
                with self.subTest(expected=expected):
                    response = await self.client.post(
                        "/api/schedules/compare", json={"case": invalid, "methods": ["cp_sat"]}
                    )
                    self.assertEqual(response.status_code, 422, response.text)
                    self.assertIn(expected, response.json()["detail"][0]["msg"])
        submit.assert_not_called()

    async def test_oversize_chunked_body_is_rejected(self) -> None:
        async def chunks():
            yield b" " * MAX_BODY_BYTES
            yield b"x"

        response = await self.client.post("/api/schedules/compare", content=chunks())
        self.assertEqual(response.status_code, 413, response.text)
