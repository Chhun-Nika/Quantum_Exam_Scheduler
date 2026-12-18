# Examination Scheduler

Local project setup for the Python/FastAPI backend and the React/TypeScript frontend. The example page reads the shared demo case from FastAPI.

## Run locally

Use Python 3.12 or newer, uv, and Node.js 20.19+ or 22.12+ from a supported release line.

From this directory, start the backend:

```bash
uv sync --locked --extra test
uv run --no-sync python -m uvicorn backend.main:app --reload
```

In a second terminal, start the frontend:

```bash
cd frontend
npm ci
npm run dev
```

Open the frontend URL printed by Vite, normally [localhost:5173](http://localhost:5173). The page should list three exams, two rooms, and two slots. FastAPI's interactive documentation is available at [localhost:8000/docs](http://localhost:8000/docs).

## Verify setup

From the project directory after installing the dependencies:

```bash
uv run --no-sync python -m unittest discover -s tests
npm --prefix frontend run build
```

FastAPI provides `GET /api/health`, `GET /api/cases/example`, `POST /api/schedules/eligibility`, and `POST /api/schedules/compare`. For comparison, send the shared case and a `methods` array such as `["cp_sat", "exact_search"]`. Each method has its own run in the response. The [project documentation](docs/README.md) covers solver integration and the comparison experiments.

## Run comparisons with a separate worker

Without `REDIS_URL`, local development keeps using the in-process queue. When `REDIS_URL` is set, the API stores each comparison snapshot and queue item in Redis, and a separate worker runs the selected methods sequentially. Both processes must use the same Redis URL.

For Render:

1. Create a **Key Value** service in the same region as the API and worker. For queue data, select `noeviction`; enable persistence if job state should survive a Key Value restart. Render's free Key Value plan does not provide persistence.
2. Add `REDIS_URL` to the existing API service using the Key Value **internal connection URL**.
3. Create a **Background Worker** from this repository and the same branch as the API. Use the same build command as the API and set the start command to `uv run --no-sync python -m backend.worker`.
4. Set the worker's `REDIS_URL` to the same internal connection URL. Keep one worker instance so interrupted-job recovery has a single queue consumer.
5. Set `CORS_ORIGINS` on the API service to the exact deployed frontend origin, for example `https://qsched.vercel.app` (no trailing slash).

The API remains the public HTTP service. The worker has no public URL. Render Key Value provides Redis-compatible shared storage for the API and worker, and job snapshots expire after seven days.

## Run the classical solvers directly

From the project directory, pass the same case file to each runner:

```bash
uv run --no-sync python -m experiments.run_cp_sat data/optimization-demo.json
uv run --no-sync python -m experiments.run_brute_force data/optimization-demo.json
```

Each runner prints a JSON solver result with the timetable, score, proof status, and runtime. CP-SAT runs without a deadline by default. Use `--timeout SECONDS` to set an explicit search limit for an experiment.

## AI Acknowledgement

The students acknowledge the use of ChatGPT (GPT-5) to explain research concepts, mathematical formulations, and algorithm logic, as well as improve report grammar, sentence structure, and clarity. The prompts used include “What is the ansatz layer?”, “What is optimal run and valid run?”, does CP-SAT give the optimal or feasible? can u give an example of the difference between feasible and optimal to clarify my previous understanding? and “What is the difference between using the default value of soft constraint and resize?” The outputs were used to improve theoretical understanding and support report preparation.

For the code, AI assisted with code generation, debugging, troubleshooting, automated testing and frontend coding. The students independently determined the algorithm selection, problem formulation, scheduling constraints, and implementation design based on the reviewed literature. The students reviewed the generated code to understand its functionality and underlying logic.

For the experiments, the students independently defined the objectives, methodology, scenarios, and evaluation metrics. AI provided technical assistance in experiment execution, result collection, and visualization. The interpretation of results, comparative analysis, and final conclusions were independently conducted by the students.

While the students acknowledge the usage of AI, the students maintain that they, **Ms, Chhun Nika,and Ms, Kon Sotheara**, are responsible for the research direction, technical decisions, experimental findings, and final content of this work, in accordance with CADT policies. Each student is responsible for understanding and independently demonstrating their technical contributions.
