"""Run Actuate Core for a dashboard job.

The dashboard is an orchestration client, not a second processing pipeline.  This
worker imports the public Actuate SDK and records its reporter callbacks in the
dashboard database.  No CLI command or frontend-triggered shell process is used.
"""
from __future__ import annotations

import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

STORAGE_ROOT = Path(os.getenv("STORAGE_ROOT", "./local_storage"))
ACTUATE_CORE_ROOT = Path(
    os.getenv(
        "ACTUATE_CORE_ROOT",
        Path(__file__).resolve().parents[4] / "Actuate-Pipeline",
    )
).expanduser().resolve()

PIPELINE_STAGES = [
    "ingest",
    "perceive",
    "canonical",
    "label_actions",
    "retarget",
    "certify",
    "language",
    "package",
    "viz",
]


def _seconds_between(start: datetime, end: datetime) -> float:
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    return (end - start).total_seconds()


def _install_actuate_core() -> None:
    """Make a sibling Actuate checkout importable in local development."""
    src = ACTUATE_CORE_ROOT / "src"
    if not src.exists():
        raise RuntimeError(
            f"Actuate Core was not found at {ACTUATE_CORE_ROOT}. "
            "Set ACTUATE_CORE_ROOT to the Actuate-Pipeline checkout."
        )
    value = str(src)
    if value not in sys.path:
        sys.path.insert(0, value)


def _finish_failed_stage(db, session_id: str, message: str) -> None:
    from models import PipelineRun

    run = (
        db.query(PipelineRun)
        .filter(
            PipelineRun.session_id == session_id,
            PipelineRun.status == "running",
        )
        .order_by(PipelineRun.started_at.desc())
        .first()
    )
    if run:
        run.status = "failed"
        run.completed_at = datetime.now(timezone.utc)
        run.error_message = message
        if run.started_at:
            run.duration_seconds = _seconds_between(run.started_at, run.completed_at)
        db.commit()


def _artifact_record(path: Path, storage_root: Path) -> dict:
    resolved = path.resolve()
    relative = resolved.relative_to(storage_root.resolve())
    return {
        "name": path.name,
        "path": relative.as_posix(),
        "size_bytes": path.stat().st_size,
        "url": f"/storage/{relative.as_posix()}",
    }


def run_pipeline_job(session_id: str) -> None:
    """Process one uploaded session through the shared Actuate Core SDK."""
    from database import SessionLocal
    from models import PipelineRun, Session as SessionModel

    db = SessionLocal()
    session = None
    try:
        session = db.query(SessionModel).filter(SessionModel.id == session_id).first()
        if not session:
            raise RuntimeError(f"Session {session_id} was not found")
        if not session.raw_video_path:
            raise RuntimeError("This session has no uploaded video")

        session.status = "running"
        db.query(PipelineRun).filter(PipelineRun.session_id == session_id).delete()
        for stage in PIPELINE_STAGES:
            db.add(PipelineRun(session_id=session_id, stage=stage, status="pending"))
        db.commit()

        runs = {
            row.stage: row
            for row in db.query(PipelineRun)
            .filter(PipelineRun.session_id == session_id)
            .all()
        }
        runs[PIPELINE_STAGES[0]].status = "running"
        runs[PIPELINE_STAGES[0]].started_at = datetime.now(timezone.utc)
        db.commit()

        def report(stage: str, event: str, note: str) -> None:
            run = runs.get(stage)
            if run is None:
                return
            now = datetime.now(timezone.utc)
            if event == "info":
                run.log_output = "\n".join(filter(None, [run.log_output, note]))
            elif event == "flag":
                if run.status == "pending":
                    run.status = "running"
                    run.started_at = now
                run.log_output = "\n".join(filter(None, [run.log_output, f"Warning: {note}"]))
            else:
                if run.started_at is None:
                    run.started_at = now
                run.status = "skipped" if event == "skipped" else "completed"
                run.completed_at = now
                run.duration_seconds = _seconds_between(run.started_at, now)
                run.log_output = "\n".join(filter(None, [run.log_output, note]))
                stage_index = PIPELINE_STAGES.index(stage)
                if stage_index + 1 < len(PIPELINE_STAGES):
                    next_run = runs[PIPELINE_STAGES[stage_index + 1]]
                    if next_run.status == "pending":
                        next_run.status = "running"
                        next_run.started_at = now
            db.commit()

        _install_actuate_core()
        import actuate

        config = session.config_json or {}
        processed_root = (STORAGE_ROOT / "processed" / session_id).resolve()
        processed_root.mkdir(parents=True, exist_ok=True)
        (processed_root / "job_result.json").unlink(missing_ok=True)
        attempt_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        attempt_root = processed_root / "attempts" / attempt_id
        source_dir = Path(session.raw_video_path).resolve().parent

        # Use the explicitly configured model first.  The checked-in local demo model
        # is a convenience for this workspace; other installs skip retargeting honestly
        # until a trained model is supplied.
        arm_model_value = os.getenv("ACTUATE_ARM_MODEL")
        arm_model = Path(arm_model_value).expanduser() if arm_model_value else (
            ACTUATE_CORE_ROOT / "out" / "local-auth" / "models"
            / f"{config.get('embodiment') or 'franka_panda'}_root_frame.pt"
        )
        retarget = {"arm_model": str(arm_model)} if arm_model.exists() else {}

        run = actuate.process(
            source=str(source_dir),
            out=attempt_root,
            rig=config.get("rig") or "head_mounted",
            embodiment=config.get("embodiment") or "franka_panda",
            task=config.get("task"),
            max_frames=int(os.getenv("ACTUATE_MAX_FRAMES", "45")),
            retarget=retarget,
            reporter=report,
            # process() makes a billed VLM call before stage 1 when no task is supplied.
            # Keep it opt-in so a dashboard run never silently bills the Anthropic account.
            auto_task=os.getenv("ACTUATE_AUTO_TASK", "false").lower() == "true",
            # viz OFF by default: the Rerun writer segfaults (exit 139) on small GPUs and
            # takes the API process down with it. Opt in per-session with config {"viz": true}.
            viz=bool(config.get("viz", False)),
        )
        run_dir = Path(run.canonical_path).resolve().parent

        artifact_errors: list[str] = []
        requested_outputs = set(config.get("outputs") or [])
        export_records: list[dict] = []
        for requested, sdk_format in (
            ("lerobot_v3", "lerobot_v3"),
            ("rlds", "rlds"),
        ):
            if requested not in requested_outputs:
                continue
            try:
                export_dir = run_dir / "exports" / requested
                result = run.export(sdk_format, path=export_dir)
                archive_base = run_dir / "exports" / requested
                archive_path = Path(
                    shutil.make_archive(str(archive_base), "zip", root_dir=export_dir)
                )
                export_records.append(
                    {
                        **_artifact_record(archive_path, STORAGE_ROOT),
                        "kind": "export",
                        "format": requested,
                        "frames": result.n_frames,
                    }
                )
            except Exception as exc:
                artifact_errors.append(f"{requested}: {type(exc).__name__}: {exc}")

        try:
            from actuate.viz.preview import render_run_preview

            render_run_preview(run_dir)
        except Exception as exc:
            artifact_errors.append(f"preview: {type(exc).__name__}: {exc}")

        job_result = {
            "run_dir": run_dir.relative_to(processed_root).as_posix(),
            "summary": run.summary(),
            "certificate": run.certificate(),
            "exports": export_records,
            "artifact_errors": artifact_errors,
        }
        (processed_root / "job_result.json").write_text(
            json.dumps(job_result, indent=2), encoding="utf-8"
        )

        session.status = "completed"
        db.commit()
    except Exception as exc:
        message = f"{type(exc).__name__}: {exc}"
        _finish_failed_stage(db, session_id, message)
        if session is None:
            session = db.query(SessionModel).filter(SessionModel.id == session_id).first()
        if session:
            session.status = "failed"
            db.commit()
        print(f"[worker] Pipeline failed for {session_id}: {message}")
    finally:
        db.close()
