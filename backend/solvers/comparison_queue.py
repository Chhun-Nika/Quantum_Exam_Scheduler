import logging
import queue
import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from uuid import uuid4

from backend.core.case import SchedulingCase
from backend.core.result import ComparisonJob, RunReason, SolverMethod, SolverRun
from backend.solvers.quantum.noise import AerNoiseConfig
from backend.solvers.scheduling import assess_eligibility, compare_methods

ComparisonRunner = Callable[[SchedulingCase, list[SolverMethod]], list[SolverRun]]
logger = logging.getLogger(__name__)
_STOP = object()


@dataclass
class _JobRecord:
    case: SchedulingCase
    job: ComparisonJob
    noise: AerNoiseConfig | None = None
    finished: threading.Event = field(default_factory=threading.Event)


class ComparisonJobService:
    """Queue comparison jobs and execute their solver runs one at a time.

    The service stores job snapshots in memory and uses one coordinator thread.
    Solver behavior stays in the existing comparison runner; this class only
    manages job order, lifecycle states, and thread-safe access to snapshots.
    """

    def __init__(self, runner: ComparisonRunner = compare_methods) -> None:
        self._runner = runner
        self._jobs: dict[str, _JobRecord] = {}
        self._queue: queue.Queue[str | object] = queue.Queue()
        self._lock = threading.RLock()
        self._worker: threading.Thread | None = None

    def start(self) -> None:
        """Start the single background coordinator when it is not running."""
        with self._lock:
            if self._worker is not None and self._worker.is_alive():
                return
            self._worker = threading.Thread(
                target=self._work,
                name="comparison-job-worker",
                daemon=True,
            )
            self._worker.start()

    def stop(self, timeout: float | None = None) -> None:
        """Finish already queued work and stop the coordinator thread."""
        with self._lock:
            worker = self._worker
            if worker is None or not worker.is_alive():
                self._worker = None
                return
            self._queue.put(_STOP)
        worker.join(timeout)
        if worker.is_alive():
            raise TimeoutError("The comparison worker did not stop before the timeout.")
        with self._lock:
            self._worker = None

    def submit(
        self,
        case: SchedulingCase,
        methods: list[SolverMethod],
        *,
        noise: AerNoiseConfig | None = None,
    ) -> ComparisonJob:
        """Create, store, and enqueue one comparison in requested method order."""
        eligibility = assess_eligibility(case)
        now = _now()
        runs = []
        for method in methods:
            availability = eligibility.methods[method]
            runs.append(SolverRun(
                run_id=str(uuid4()),
                method=method,
                state="queued" if availability.eligible else "skipped",
                elapsed_ms=None,
                result=None,
                reason=availability.reason,
            ))

        has_work = any(run.state == "queued" for run in runs)
        job = ComparisonJob(
            job_id=str(uuid4()),
            state="queued" if has_work else "completed",
            created_at=now,
            updated_at=now,
            runs=runs,
        )
        record = _JobRecord(case=case.model_copy(deep=True), job=job, noise=noise)
        if not has_work:
            record.finished.set()
        with self._lock:
            self._jobs[job.job_id] = record
        if has_work:
            self._queue.put(job.job_id)
        return job.model_copy(deep=True)

    def get(self, job_id: str) -> ComparisonJob | None:
        """Return an isolated snapshot, or None when the job ID is unknown."""
        with self._lock:
            record = self._jobs.get(job_id)
            return record.job.model_copy(deep=True) if record else None

    def wait(self, job_id: str, timeout: float | None = None) -> ComparisonJob | None:
        """Wait for a known job to finish and return its latest snapshot."""
        with self._lock:
            record = self._jobs.get(job_id)
        if record is None or not record.finished.wait(timeout):
            return None
        return self.get(job_id)

    def _work(self) -> None:
        while True:
            item = self._queue.get()
            try:
                if item is _STOP:
                    return
                self._run_job(str(item))
            finally:
                self._queue.task_done()

    def _run_job(self, job_id: str) -> None:
        with self._lock:
            record = self._jobs.get(job_id)
            if record is None:
                return
            self._update_job(record, state="running")

        try:
            for index, queued_run in enumerate(record.job.runs):
                if queued_run.state != "queued":
                    continue
                self._replace_run(record, index, queued_run.model_copy(update={"state": "running"}))
                if record.noise is None:
                    terminal_run = self._execute(record.case, queued_run)
                else:
                    terminal_run = self._execute(record.case, queued_run, noise=record.noise)
                self._replace_run(record, index, terminal_run)
            self._update_job(record, state="completed")
        except Exception:
            logger.exception("Comparison job %s failed", job_id)
            reason = RunReason(code="comparison_worker_failed", message="The comparison worker could not finish this job.")
            self._finish_unstarted_runs(record, reason)
            self._update_job(record, state="failed", reason=reason)
        finally:
            record.finished.set()

    def _execute(
        self,
        case: SchedulingCase,
        queued_run: SolverRun,
        *,
        noise: AerNoiseConfig | None = None,
    ) -> SolverRun:
        try:
            if noise is None:
                (run,) = self._runner(case, [queued_run.method])
            else:
                (run,) = self._runner(case, [queued_run.method], noise=noise)
        except Exception:
            logger.exception("Queued scheduling method %s failed", queued_run.method)
            return SolverRun(
                run_id=queued_run.run_id,
                method=queued_run.method,
                state="failed",
                elapsed_ms=0,
                result=None,
                reason=RunReason(code="solver_failed", message="The solver could not complete this run."),
            )
        return run.model_copy(update={"run_id": queued_run.run_id})

    def _replace_run(self, record: _JobRecord, index: int, run: SolverRun) -> None:
        with self._lock:
            runs = list(record.job.runs)
            runs[index] = run
            self._update_job(record, runs=runs)

    def _finish_unstarted_runs(self, record: _JobRecord, reason: RunReason) -> None:
        with self._lock:
            runs = [
                SolverRun(
                    run_id=run.run_id,
                    method=run.method,
                    state="failed",
                    elapsed_ms=0,
                    result=None,
                    reason=reason,
                ) if run.state in {"queued", "running"} else run
                for run in record.job.runs
            ]
            self._update_job(record, runs=runs)

    def _update_job(self, record: _JobRecord, **updates: object) -> None:
        with self._lock:
            payload = record.job.model_dump()
            payload.update(updates)
            payload["updated_at"] = _now()
            record.job = ComparisonJob.model_validate(payload)


def _now() -> datetime:
    return datetime.now(timezone.utc)
