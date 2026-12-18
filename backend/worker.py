"""Redis queue consumer for solver comparison jobs.

Run as a separate service with ``python -m backend.worker`` and the same
``REDIS_URL`` as the FastAPI service.
"""

from __future__ import annotations

import json
import logging
import os
import signal
from typing import Any

from redis import Redis

from backend.core.case import SchedulingCase
from backend.core.result import ComparisonJob, RunReason, SolverRun
from backend.solvers.quantum.noise import AerNoiseConfig
from backend.solvers.redis_comparison_queue import (
    JOB_TTL_SECONDS,
    PROCESSING_KEY,
    QUEUE_KEY,
    _job_key,
    _now,
    _serialize_job,
)
from backend.solvers.scheduling import compare_methods

logger = logging.getLogger("qsched.worker")
_running = True


def _stop_requested(*_: object) -> None:
    global _running
    _running = False


def _save(redis: Redis, job: ComparisonJob) -> None:
    redis.set(_job_key(job.job_id), _serialize_job(job), ex=JOB_TTL_SECONDS)


def _update(redis: Redis, job: ComparisonJob, **changes: Any) -> ComparisonJob:
    values = job.model_dump(mode="python")
    values.update(changes)
    values["updated_at"] = _now()
    updated = ComparisonJob.model_validate(values)
    _save(redis, updated)
    return updated


def _process(redis: Redis, payload: str) -> None:
    data = json.loads(payload)
    job_id = data["job_id"]
    snapshot = redis.get(_job_key(job_id))
    if snapshot is None:
        logger.warning("Ignoring queue item whose job snapshot expired: %s", job_id)
        return

    job = ComparisonJob.model_validate_json(snapshot)
    case = SchedulingCase.model_validate(data["case"])
    noise_values = data.get("noise")
    noise = AerNoiseConfig(**noise_values) if noise_values else None
    job = _update(redis, job, state="running")

    try:
        for index, pending_run in enumerate(job.runs):
            if pending_run.state != "queued":
                continue

            runs = list(job.runs)
            runs[index] = pending_run.model_copy(update={"state": "running"})
            job = _update(redis, job, runs=runs)
            try:
                kwargs = {"noise": noise} if noise is not None else {}
                (result_run,) = compare_methods(case, [pending_run.method], **kwargs)
                finished_run = result_run.model_copy(update={"run_id": pending_run.run_id})
            except Exception:
                logger.exception("Solver %s failed for job %s", pending_run.method, job_id)
                finished_run = SolverRun(
                    run_id=pending_run.run_id,
                    method=pending_run.method,
                    state="failed",
                    elapsed_ms=0,
                    result=None,
                    reason=RunReason(
                        code="solver_failed",
                        message="The solver could not complete this run.",
                    ),
                )
            runs = list(job.runs)
            runs[index] = finished_run
            job = _update(redis, job, runs=runs)

        _update(redis, job, state="completed")
    except Exception:
        logger.exception("Worker could not finish comparison job %s", job_id)
        reason = RunReason(
            code="comparison_worker_failed",
            message="The comparison worker could not finish this job.",
        )
        failed_runs = [
            SolverRun(
                run_id=run.run_id,
                method=run.method,
                state="failed",
                elapsed_ms=0,
                result=None,
                reason=reason,
            ) if run.state in {"queued", "running"} else run
            for run in job.runs
        ]
        _update(redis, job, state="failed", runs=failed_runs, reason=reason)


def _recover_processing(redis: Redis) -> None:
    """Requeue jobs interrupted by a worker restart and reset their active run."""
    for payload in redis.lrange(PROCESSING_KEY, 0, -1):
        try:
            job_id = json.loads(payload)["job_id"]
            snapshot = redis.get(_job_key(job_id))
            if snapshot:
                job = ComparisonJob.model_validate_json(snapshot)
                runs = [
                    run.model_copy(update={"state": "queued"}) if run.state == "running" else run
                    for run in job.runs
                ]
                if any(run.state == "queued" for run in runs):
                    _update(redis, job, state="queued", runs=runs)
        except Exception:
            logger.exception("Could not reset an interrupted job during recovery")
        redis.lrem(PROCESSING_KEY, 1, payload)
        redis.lpush(QUEUE_KEY, payload)


def _mark_failed(redis: Redis, payload: str) -> None:
    """Mark queued or active runs failed if their queue payload cannot be processed."""
    try:
        job_id = json.loads(payload)["job_id"]
        snapshot = redis.get(_job_key(job_id))
        if not snapshot:
            return
        job = ComparisonJob.model_validate_json(snapshot)
        reason = RunReason(
            code="comparison_worker_failed",
            message="The comparison worker could not finish this job.",
        )
        runs = [
            SolverRun(
                run_id=run.run_id,
                method=run.method,
                state="failed",
                elapsed_ms=0,
                result=None,
                reason=reason,
            ) if run.state in {"queued", "running"} else run
            for run in job.runs
        ]
        _update(redis, job, state="failed", runs=runs, reason=reason)
    except Exception:
        logger.exception("Unable to record the failed queue item")


def run_worker() -> None:
    """Consume one comparison at a time and persist each solver's status."""
    redis_url = os.getenv("REDIS_URL")
    if not redis_url:
        raise RuntimeError("REDIS_URL must be set to start the comparison worker.")
    redis = Redis.from_url(redis_url, decode_responses=True)
    redis.ping()
    _recover_processing(redis)

    signal.signal(signal.SIGTERM, _stop_requested)
    signal.signal(signal.SIGINT, _stop_requested)
    logger.info("Comparison worker started")
    try:
        while _running:
            payload = redis.brpoplpush(QUEUE_KEY, PROCESSING_KEY, timeout=2)
            if payload is None:
                continue
            try:
                _process(redis, payload)
            except Exception:
                logger.exception("Could not process a comparison queue item")
                _mark_failed(redis, payload)
            finally:
                redis.lrem(PROCESSING_KEY, 1, payload)
    finally:
        redis.close()
        logger.info("Comparison worker stopped")


if __name__ == "__main__":
    logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
    run_worker()
