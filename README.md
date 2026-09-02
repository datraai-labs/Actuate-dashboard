# Actuate App

A full-stack web application for uploading robotics demonstration sessions, tracking pipeline runs, and reviewing processed episode data.

## Connected Windows launch

Keep this repository beside `datraai-pipeline`. The dashboard runs in its own Python
environment and executes Actuate Core in the pipeline's environment, so native perception
dependencies cannot crash the API process.

Run the one-time setup:

```powershell
.\setup-dashboard.cmd
```

Then launch the API, web app, and browser together:

```powershell
.\start-dashboard.cmd
```

Stop both local services with `.\stop-dashboard.cmd`. The launcher supplies
`ACTUATE_CORE_ROOT`, `ACTUATE_CORE_PYTHON`, local storage, and an ephemeral development API
key automatically. Uploaded footage is processed by the real Core SDK, not the old stub.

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

The connected Windows launcher generates a new local-only API key for each launch and
passes it to both services. When starting the services manually, set `ENABLE_DEV_AUTH=true`,
`DEV_API_KEY`, and the matching `NEXT_PUBLIC_API_KEY` explicitly.

---

## Environment Variables

Copy `.env.example` to `.env` in the project root, and `apps/api/.env` is pre-configured for local dev.

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./dev.db` | SQLite for dev, Postgres for prod |
| `ACTUATE_WORKER_MODE` | `thread` | Run locally; use `rq` only with Redis and a separate worker |
| `STORAGE_ROOT` | `./local_storage` | Where uploaded/processed files are stored |
| `ACTUATE_CORE_ROOT` | sibling checkout | Path to the `datraai-pipeline` repository |
| `ACTUATE_CORE_PYTHON` | Core virtual environment | Interpreter containing Core's native dependencies |
| `REDIS_URL` | `redis://localhost:6379/0` | Redis for RQ mode only |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed origins |

---

## Pipeline Integration

The dashboard is an orchestration client for the real `actuate.process(...)` SDK. Each Core
run executes in `ACTUATE_CORE_PYTHON` as an isolated child process. Stage events update the
dashboard database while canonical artifacts remain owned by Core. Optional LeRobot and
RLDS exports use separately configured interpreters and remain disabled until configured.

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
  ACTUATE_CORE_ROOT: /actuate
  ACTUATE_CORE_PYTHON: /actuate/.venv/bin/python
```

---

## Integration Report

The repositories stay separate and communicate through Core's public Python SDK. The API
does not import GPU frameworks itself: processing, preview rendering, and each exporter run
in child interpreters. Consent remains explicit and append-only before a run can start.
