"""Redis-backed job snapshots shared between the API and solver worker."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from uuid import uuid4

from redis import Redis

from backend.core.case import SchedulingCase
from backend.core.result import ComparisonJob, SolverMethod, SolverRun
from backend.solvers.quantum.noise import AerNoiseConfig
from backend.solvers.scheduling import assess_eligibility

JOB_PREFIX = "qsched:comparison:job:"
QUEUE_KEY = "qsched:comparison:queue"
PROCESSING_KEY = "qsched:comparison:processing"
JOB_TTL_SECONDS = 7 * 24 * 60 * 60


class RedisComparisonJobService:
    """Store jobs durably and enqueue solver work for a separate process."""

    def __init__(self, redis_url: str) -> None:
        self._redis: Redis = Redis.from_url(redis_url, decode_responses=True)

    def start(self) -> None:
        """Confirm Redis is reachable; solver execution is owned by the worker service."""
        self._redis.ping()

    def stop(self) -> None:
        """Close the API process's Redis client connection."""
        self._redis.close()

    def submit(
        self,
        case: SchedulingCase,
        methods: list[SolverMethod],
        *,
        noise: AerNoiseConfig | None = None,
    ) -> ComparisonJob:
        """Save a queued job and publish its payload in one Redis transaction."""
        eligibility = assess_eligibility(case)
        now = _now()
        runs = [
            SolverRun(
                run_id=str(uuid4()),
                method=method,
                state="queued" if eligibility.methods[method].eligible else "skipped",
                elapsed_ms=None,
                result=None,
                reason=eligibility.methods[method].reason,
            )
            for method in methods
        ]
        has_work = any(run.state == "queued" for run in runs)
        job = ComparisonJob(
            job_id=str(uuid4()),
            state="queued" if has_work else "completed",
            created_at=now,
            updated_at=now,
            runs=runs,
        )

        pipeline = self._redis.pipeline(transaction=True)
        pipeline.set(_job_key(job.job_id), _serialize_job(job), ex=JOB_TTL_SECONDS)
        if has_work:
            payload = json.dumps(
                {
                    "job_id": job.job_id,
                    "case": case.model_dump(mode="json"),
                    "noise": noise.__dict__ if noise else None,
                },
                separators=(",", ":"),
            )
            pipeline.lpush(QUEUE_KEY, payload)
        pipeline.execute()
        return job

    def get(self, job_id: str) -> ComparisonJob | None:
        """Return the latest job state, or None if the ID is unknown or expired."""
        payload = self._redis.get(_job_key(job_id))
        return ComparisonJob.model_validate_json(payload) if payload else None


def _job_key(job_id: str) -> str:
    return f"{JOB_PREFIX}{job_id}"


def _serialize_job(job: ComparisonJob) -> str:
    return json.dumps(job.model_dump(mode="json"), separators=(",", ":"))


def _now() -> datetime:
    return datetime.now(timezone.utc)
