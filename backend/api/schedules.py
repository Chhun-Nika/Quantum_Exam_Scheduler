from collections.abc import Awaitable, Callable
from typing import Annotated, Self

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.routing import APIRoute
from pydantic import Field, StrictBool, field_validator, model_validator
from starlette.types import Message

from backend.core.case import ContractModel, Objective, SchedulingCase
from backend.core.result import EligibilityReport, SolverMethod, SolverRun
from backend.solvers.scheduling import assess_eligibility, compare_methods

MAX_BODY_BYTES = 1_048_576
MAX_EXAMS = 100
MAX_ASSIGNMENT_COMBINATIONS = 50_000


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
    weight: Annotated[int, Field(strict=True, ge=1, le=10)]


class WebSchedulingCase(SchedulingCase):
    soft_objectives: dict[Objective, WebObjectiveSetting] = Field(default_factory=dict)

    @model_validator(mode="after")
    def check_size(self) -> Self:
        if len(self.exams) > MAX_EXAMS:
            raise ValueError(f"A scheduling case can include at most {MAX_EXAMS} exams.")
        if len(self.exams) * len(self.slots) * len(self.rooms) > MAX_ASSIGNMENT_COMBINATIONS:
            raise ValueError(
                f"A scheduling case can include at most {MAX_ASSIGNMENT_COMBINATIONS:,} raw assignments."
            )
        return self


class EligibilityRequest(ContractModel):
    case: WebSchedulingCase


class CompareRequest(EligibilityRequest):
    methods: Annotated[
        list[SolverMethod], Field(min_length=1, max_length=4, json_schema_extra={"uniqueItems": True})
    ]

    @field_validator("methods")
    @classmethod
    def check_methods(cls, methods: list[SolverMethod]) -> list[SolverMethod]:
        if len(set(methods)) != len(methods):
            raise ValueError("Requested methods must be unique.")
        return methods


class CompareResponse(ContractModel):
    runs: list[SolverRun]


router = APIRouter(
    prefix="/api/schedules",
    tags=["schedules"],
    route_class=BoundedScheduleRoute,
    responses={413: {"description": "Schedule request exceeds 1 MiB."}},
)


@router.post("/eligibility")
def check_eligibility(request: EligibilityRequest) -> EligibilityReport:
    """Report which methods can run on this case."""
    case = SchedulingCase.model_validate(request.case.model_dump())
    return assess_eligibility(case)


@router.post("/compare")
def compare(request: CompareRequest) -> CompareResponse:
    """Run the selected scheduling methods on the same case."""
    case = SchedulingCase.model_validate(request.case.model_dump())
    return CompareResponse(runs=compare_methods(case, request.methods))
