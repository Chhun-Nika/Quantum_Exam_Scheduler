from collections.abc import Awaitable, Callable
from os import getenv
from typing import Annotated, Literal, Self

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.routing import APIRoute
from pydantic import Field, StrictBool, field_validator, model_validator
from starlette.types import Message

from backend.core.case import ContractModel, Objective, SchedulingCase
from backend.core.result import (
    ComparisonJob,
    EligibilityReport,
    SolverMethod,
    SolverRun,
)
from backend.solvers.comparison_queue import ComparisonJobService
from backend.solvers.quantum.noise import AerNoiseConfig, MAX_ERROR_RATE
from backend.solvers.scheduling import assess_eligibility

MAX_BODY_BYTES = 1_048_576
MAX_SUBJECTS = 4
MAX_STUDENT_GROUPS = 4
MAX_EXAMS = 4
MAX_TEACHERS = 4
MAX_ROOMS = 2
MAX_DAYS = 2
MAX_SLOTS_PER_DAY = 2
MAX_TOTAL_SLOTS = 4
MAX_GROUPS_PER_EXAM = 4
MAX_STUDENTS_PER_GROUP = 200
MAX_ROOM_CAPACITY = 200


class BoundedScheduleRoute(APIRoute):
    """Limit the request before FastAPI buffers the complete body."""

    def get_route_handler(self) -> Callable[[Request], Awaitable[Response]]:
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            received = 0

            async def bounded_receive() -> Message:
                nonlocal received
                message = await request.receive()
                if message["type"] == "http.request":
                    received += len(message.get("body", b""))
                    if received > MAX_BODY_BYTES:
                        raise HTTPException(status_code=413, detail="Schedule requests are limited to 1 MiB.")
                return message

            return await handler(Request(request.scope, bounded_receive))

        return handle


class WebObjectiveSetting(ContractModel):
    enabled: StrictBool
    weight: Annotated[int, Field(strict=True, ge=0, le=10)]

    @model_validator(mode="after")
    def check_disabled_weight(self) -> Self:
        if self.enabled != (self.weight > 0):
            raise ValueError("A weight of 0 disables the objective; enabled weights must be from 1 to 10.")
        return self


class WebSchedulingCase(SchedulingCase):
    soft_objectives: dict[Objective, WebObjectiveSetting] = Field(default_factory=dict)

    @model_validator(mode="after")
    def check_size(self) -> Self:
        subjects = {exam.subject for exam in self.exams}
        days = {slot.day for slot in self.slots}
        slots_per_day = {day: sum(slot.day == day for slot in self.slots) for day in days}

        limits = (
            (len(subjects), MAX_SUBJECTS, "subjects"),
            (len(self.student_groups), MAX_STUDENT_GROUPS, "student groups"),
            (len(self.exams), MAX_EXAMS, "examination sessions"),
            (len(self.teachers), MAX_TEACHERS, "teachers"),
            (len(self.rooms), MAX_ROOMS, "classrooms"),
            (len(days), MAX_DAYS, "examination days"),
            (len(self.slots), MAX_TOTAL_SLOTS, "total timeslots"),
        )
        for actual, maximum, label in limits:
            if actual > maximum:
                raise ValueError(f"A V1 scheduling case can include at most {maximum} {label}.")

        if any(count > MAX_SLOTS_PER_DAY for count in slots_per_day.values()):
            raise ValueError(f"Each examination day can include at most {MAX_SLOTS_PER_DAY} timeslots.")
        if any(len(exam.student_group_ids) > MAX_GROUPS_PER_EXAM for exam in self.exams):
            raise ValueError(f"Each examination session can include at most {MAX_GROUPS_PER_EXAM} student groups.")
        if any(group.student_count > MAX_STUDENTS_PER_GROUP for group in self.student_groups):
            raise ValueError(f"Each student group can include at most {MAX_STUDENTS_PER_GROUP} students.")
        if any(room.capacity > MAX_ROOM_CAPACITY for room in self.rooms):
            raise ValueError(f"Each classroom can have at most {MAX_ROOM_CAPACITY} seats.")
        return self


class EligibilityRequest(ContractModel):
    case: WebSchedulingCase


class QuantumNoiseRequest(ContractModel):
    """One optional gate-noise model shared by selected quantum solvers."""

    model: Literal["ideal", "depolarizing", "bit_flip", "phase_flip", "readout"] = "ideal"
    error_rate: Annotated[float, Field(ge=0, le=MAX_ERROR_RATE)] = 0.0
    readout_error: Annotated[float, Field(ge=0, le=MAX_ERROR_RATE)] = 0.0

    @model_validator(mode="after")
    def check_ideal_settings(self) -> Self:
        if self.model == "ideal" and (self.error_rate or self.readout_error):
            raise ValueError("Ideal simulation must use zero error rates.")
        if self.model == "readout" and self.readout_error:
            raise ValueError("Readout simulation uses error_rate; do not also set readout_error.")
        return self

    def to_config(self) -> AerNoiseConfig | None:
        if self.model == "ideal":
            return None
        return AerNoiseConfig(model=self.model, error_rate=self.error_rate, readout_error=self.readout_error)


class CompareRequest(EligibilityRequest):
    methods: Annotated[
        list[SolverMethod], Field(min_length=1, max_length=4, json_schema_extra={"uniqueItems": True})
    ]
    quantum_noise: QuantumNoiseRequest = Field(default_factory=QuantumNoiseRequest)

    @field_validator("methods")
    @classmethod
    def check_methods(cls, methods: list[SolverMethod]) -> list[SolverMethod]:
        if len(set(methods)) != len(methods):
            raise ValueError("Requested methods must be unique.")
        return methods


router = APIRouter(
    prefix="/api/schedules",
    tags=["schedules"],
    route_class=BoundedScheduleRoute,
    responses={413: {"description": "Schedule request exceeds 1 MiB."}},
)
def _make_comparison_job_service():
    """Use Redis for shared API/worker jobs when configured; keep local mode simple."""
    redis_url = getenv("REDIS_URL")
    if redis_url:
        from backend.solvers.redis_comparison_queue import RedisComparisonJobService

        return RedisComparisonJobService(redis_url)
    return ComparisonJobService()


comparison_jobs = _make_comparison_job_service()


@router.post("/eligibility")
def check_eligibility(request: EligibilityRequest) -> EligibilityReport:
    """Report which methods can run on this case."""
    case = SchedulingCase.model_validate(request.case.model_dump())
    return assess_eligibility(case)


@router.post("/compare", status_code=202)
def compare(request: CompareRequest) -> ComparisonJob:
    """Validate and queue selected methods for sequential execution."""
    case = SchedulingCase.model_validate(request.case.model_dump())
    # Starting here also supports test transports that do not run app lifespan.
    comparison_jobs.start()
    return comparison_jobs.submit(case, request.methods, noise=request.quantum_noise.to_config())


@router.get("/compare/{job_id}")
def get_comparison(job_id: str) -> ComparisonJob:
    """Return the latest immutable snapshot of a comparison job."""
    job = comparison_jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Comparison job not found.")
    return job
