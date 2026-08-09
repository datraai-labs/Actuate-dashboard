"""
Actuate API — FastAPI application entrypoint.
"""
import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

# Configuration is consumed by database.py and pipeline_runner.py at import time.
load_dotenv()

from database import init_db  # noqa: E402
from routers import episodes, overview, sessions, sources, workspaces  # noqa: E402

STORAGE_ROOT = os.getenv("STORAGE_ROOT", "./local_storage")
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
CORS_ORIGIN_REGEX = os.getenv(
    "CORS_ORIGIN_REGEX",
    r"^http://(localhost|127\.0\.0\.1)(:\d+)?$",
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialise DB tables and storage directories on startup."""
    os.makedirs(STORAGE_ROOT, exist_ok=True)
    os.makedirs(os.path.join(STORAGE_ROOT, "raw"), exist_ok=True)
    os.makedirs(os.path.join(STORAGE_ROOT, "processed"), exist_ok=True)
    init_db()
    yield


app = FastAPI(
    title="Actuate API",
    description="Job orchestration, session management, and data access layer for the Actuate robotics data pipeline.",
    version="0.1.0",
    lifespan=lifespan,
)

# ─── CORS ─────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Static file serving (processed videos / outputs) ─────────────────────────
os.makedirs(STORAGE_ROOT, exist_ok=True)
app.mount("/storage", StaticFiles(directory=STORAGE_ROOT), name="storage")

# ─── Routers ──────────────────────────────────────────────────────────────────
app.include_router(sessions.router, prefix="/sessions", tags=["Sessions"])
app.include_router(episodes.router, prefix="/episodes", tags=["Episodes"])
app.include_router(workspaces.router, prefix="/workspaces", tags=["Workspaces"])
app.include_router(overview.router, prefix="/overview", tags=["Overview"])
app.include_router(sources.router, prefix="/sources", tags=["Sources"])


@app.get("/health", tags=["Health"])
async def health():
    return {"status": "ok", "version": "0.1.0"}


@app.get("/capabilities", tags=["Health"])
def capabilities():
    """The pipeline registries plus honest product-readiness status."""
    from worker.pipeline_runner import get_product_capabilities

    return get_product_capabilities()
