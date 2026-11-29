from fastapi import FastAPI

from backend.api.cases import router as cases_router
from backend.api.schedules import router as schedules_router

app = FastAPI(title="Examination Scheduler")
app.include_router(cases_router)
app.include_router(schedules_router)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
