from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from backend.api.cases import router as cases_router
from backend.api.schedules import comparison_jobs, router as schedules_router


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
    """Run one comparison worker for the lifetime of this API process."""
    comparison_jobs.start()
    try:
        yield
    finally:
        comparison_jobs.stop()


app = FastAPI(title="Examination Scheduler", lifespan=lifespan)
app.include_router(cases_router)
app.include_router(schedules_router)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
