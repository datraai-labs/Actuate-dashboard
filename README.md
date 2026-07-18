# Actuate App

A full-stack web application for uploading robotics demonstration sessions, tracking pipeline runs, and reviewing processed episode data.

```
actuate-app/
├── apps/
│   ├── web/          — Next.js 15 + TypeScript + Tailwind frontend
│   └── api/          — FastAPI Python backend
├── packages/
│   └── shared-types/ — TypeScript types shared between web and API
└── docker/           — Containerization (Dockerfile + docker-compose)
```

---

## Quick Start (Local Dev — No Docker Required)

### 1. Backend API

```bash
cd apps/api

# Create and activate a virtual environment
python -m venv .venv
.venv\Scripts\activate         # Windows
# source .venv/bin/activate    # macOS/Linux

# Install dependencies
pip install -r requirements.txt

# Start the API server
uvicorn main:app --reload --port 8000
```

The API starts at **http://localhost:8000**. On first start it:
- Creates `dev.db` (SQLite) with all tables
- Creates `local_storage/` directories for uploaded files
- Auto-provisions a "Default Workspace" on first API key request

**API Docs**: http://localhost:8000/docs (Swagger UI)

### 2. Frontend Web App

```bash
cd apps/web
npm install    # already done if you ran npm install from root
npm run dev
```

The web app starts at **http://localhost:3000**.

### 3. Both at once (from monorepo root)

```bash
npm install   # installs turbo
npm run dev   # starts web + api in parallel
```

> Note: `npm run dev` from root uses turbo and starts `uvicorn` (API) + `next dev` (web) together. The API must be started first if running separately.

---

## Development API Key

During local development, **no key creation is needed**. The API accepts:

```
X-API-Key: dev_actuate_key_000
```

This is already configured in `apps/web/.env.local` as `NEXT_PUBLIC_DEV_API_KEY`.

---

## Environment Variables

Copy `.env.example` to `.env` in the project root, and `apps/api/.env` is pre-configured for local dev.

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./dev.db` | SQLite for dev, Postgres for prod |
| `SYNC_WORKER` | `true` | Run pipeline jobs inline (no Redis needed) |
| `STORAGE_ROOT` | `./local_storage` | Where uploaded/processed files are stored |
| `ACTUATE_PATH` | _(unset)_ | Path to `run_pipeline.py` — enables Option B integration |
| `REDIS_URL` | `redis://localhost:6379/0` | Redis for RQ (only needed if `SYNC_WORKER=false`) |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed origins |

---

## Pipeline Integration

### Current: Stub Mode (default)

When `ACTUATE_PATH` is not set, the worker runs a **built-in stub pipeline** that:
- Simulates all 9 stages with realistic timings (accelerated 10×)
- Generates realistic output JSON files (`quality_certificate.json`, `language_grounding.json`, `hand_pose.json`, etc.)
- Populates the database with real episode data

This lets the full UI flow work immediately before the Actuate pipeline is wired in.

### Option B: Real Pipeline (subprocess)

Set `ACTUATE_PATH` to the path of the Actuate pipeline's `run_pipeline.py`:

```bash
# In apps/api/.env
ACTUATE_PATH=C:/path/to/actuate/run_pipeline.py
```

The worker shells out to `python run_pipeline.py --session {id} --video {path} --output {dir}` and parses stdout for stage completion markers.

### Option A: Importable Python API (upgrade path)

When the Actuate pipeline exposes an importable API:

```python
from actuate.pipeline import run_stage, PIPELINE_STEPS
```

Replace the subprocess call in `apps/api/worker/pipeline_runner.py`'s `_run_real_pipeline()` function. The DB write logic stays identical.

---

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/sessions` | Create session + upload files (multipart) |
| `GET` | `/sessions` | List sessions (filterable: status, consent, EIS, task) |
| `GET` | `/sessions/:id` | Session detail |
| `GET` | `/sessions/:id/status` | Stage-by-stage progress (poll every 2–3s) |
| `POST` | `/sessions/:id/run` | Trigger pipeline run |
| `GET` | `/sessions/:id/episodes` | List episodes |
| `PATCH` | `/sessions/:id/consent` | Set consent_status (pending/granted/revoked) |
| `GET` | `/episodes/:id` | Episode detail |
| `GET` | `/episodes/:id/video` | Stream redacted video |
| `GET` | `/episodes/:id/overlays` | hand_pose.json + object_tracks.json + depth_data.json |
| `GET` | `/workspaces/:id/settings` | Workspace info + API keys + members |
| `POST` | `/workspaces/:id/api-keys` | Create API key |
| `DELETE` | `/workspaces/:id/api-keys/:kid` | Delete API key |

---

## Frontend Pages

| Route | Description |
|---|---|
| `/sessions` | Filterable session list table |
| `/sessions/new` | Upload + pipeline config form |
| `/sessions/[id]` | **Centerpiece**: video + overlays + phase timeline + episode certificate + pipeline status |
| `/datasets` | Stub — deferred per product decision |
| `/settings/workspaces` | Workspace settings |
| `/settings/api-keys` | API key management |
| `/settings/members` | Member management (stub) |

---

## Production Deployment (Docker)

```bash
# From repo root
docker compose -f docker/docker-compose.yml up
```

Starts: Postgres, Redis, FastAPI (port 8000), Pipeline Worker, Next.js (port 3000).

To mount the Actuate pipeline:

```yaml
# In docker/docker-compose.yml worker service:
volumes:
  - /path/to/actuate:/actuate
environment:
  ACTUATE_PATH: /actuate/run_pipeline.py
```

---

## Integration Report

**Option chosen: B (subprocess) + stub mode first-pass.**

**Rationale**: The Actuate pipeline repo was empty at scaffold time. Option B is wired in `pipeline_runner.py` behind the `ACTUATE_PATH` env var, but the default path runs the stub simulator so the entire UI flow is testable immediately. Option A (importable Python API) is the correct upgrade — it requires only replacing `_run_real_pipeline()` in the worker with direct function calls once `actuate.pipeline` is exposable.

**What would make Option A easier**: Actuate's `run_pipeline.py` should expose its stage sequence as `run_stage(stage_name, session_dir, config)` returning a structured result dict, separate from the `if __name__ == "__main__"` CLI entry point. That's a ~30-line additive change, not a rewrite.

**Honesty flag**: The consent gap identified in pipeline build reports is now fixed — `PATCH /sessions/:id/consent` is a real API endpoint wired to a real UI toggle in every session view. Nothing sets consent to `granted` automatically; it requires explicit user action, which is correct.
