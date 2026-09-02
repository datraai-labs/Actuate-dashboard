"""Crash-resilient dashboard orchestration for Actuate Core.

The API process never imports CUDA/PyTorch/TensorFlow. Processing, preview rendering, and
each exporter run in separate child interpreters so native library conflicts cannot strand the
session at 100%. The canonical result pointer is persisted before optional exports start.
"""
from __future__ import annotations

import contextlib
import json
import os
import shutil
import subprocess
import sys
import time
import uuid
from urllib.parse import unquote, urlparse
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
    "ingest", "perceive", "canonical", "label_actions", "retarget",
    "certify", "language", "package", "viz",
]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _seconds_between(start: datetime, end: datetime) -> float:
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    return (end - start).total_seconds()


def _atomic_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, indent=2), encoding="utf-8")
    temporary.replace(path)


def _read_json(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        return {}


def _python_for(format_name: str | None = None) -> str:
    if format_name == "lerobot_v3" and os.getenv("ACTUATE_LEROBOT_PYTHON"):
        return os.environ["ACTUATE_LEROBOT_PYTHON"]
    if format_name == "rlds" and os.getenv("ACTUATE_RLDS_PYTHON"):
        return os.environ["ACTUATE_RLDS_PYTHON"]
    configured = os.getenv("ACTUATE_CORE_PYTHON")
    candidates = (
        ACTUATE_CORE_ROOT / ".venv" / "Scripts" / "python.exe",
        ACTUATE_CORE_ROOT / ".venv" / "bin" / "python",
    )
    discovered = next((str(candidate) for candidate in candidates if candidate.is_file()), None)
    return configured or discovered or sys.executable


def _child_env() -> dict[str, str]:
    env = dict(os.environ)
    api_root = str(Path(__file__).resolve().parents[1])
    core_src = str(ACTUATE_CORE_ROOT / "src")
    env["ACTUATE_CORE_ROOT"] = str(ACTUATE_CORE_ROOT)
    env["PYTHONPATH"] = os.pathsep.join(
        filter(None, [api_root, core_src, env.get("PYTHONPATH")])
    )
    return env


@contextlib.contextmanager
def _gpu_admission_lock():
    """Serialize GPU jobs across API/RQ processes unless explicitly disabled."""
    lock_path = STORAGE_ROOT.resolve() / ".actuate-gpu.lock"
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    stream = lock_path.open("a+")
    try:
        if os.name == "posix":
            import fcntl

            fcntl.flock(stream.fileno(), fcntl.LOCK_EX)
        yield
    finally:
        if os.name == "posix":
            import fcntl

            fcntl.flock(stream.fileno(), fcntl.LOCK_UN)
        stream.close()


def _artifact_record(path: Path, storage_root: Path) -> dict:
    relative = path.resolve().relative_to(storage_root.resolve())
    return {
        "name": path.name,
        "path": relative.as_posix(),
        "size_bytes": path.stat().st_size,
        "url": f"/storage/{relative.as_posix()}",
    }


def _set_stage_failed(db, session_id: str, message: str) -> None:
    from models import PipelineRun

    run = (
        db.query(PipelineRun)
        .filter(PipelineRun.session_id == session_id, PipelineRun.status == "running")
        .order_by(PipelineRun.started_at.desc())
        .first()
    )
    if run:
        run.status = "failed"
        run.completed_at = _now()
        run.error_message = message
        if run.started_at:
            run.duration_seconds = _seconds_between(run.started_at, run.completed_at)
        db.commit()


def _subjects_granted(db, session_id: str) -> bool:
    from models import ConsentEvent

    rows = (
        db.query(ConsentEvent)
        .filter(ConsentEvent.session_id == session_id)
        .order_by(ConsentEvent.created_at.asc(), ConsentEvent.id.asc())
        .all()
    )
    latest = {row.subject_label: row.status for row in rows}
    return bool(latest) and set(latest.values()) == {"granted"}


def _run_child(
    mode: str,
    request: dict,
    work_dir: Path,
    *,
    format_name: str | None = None,
    on_event=None,
    on_heartbeat=None,
) -> tuple[int, dict, Path]:
    token = f"{mode}-{format_name or 'core'}"
    request_path = work_dir / f"{token}-request.json"
    result_path = work_dir / f"{token}-result.json"
    events_path = work_dir / "events.jsonl"
    log_path = work_dir / f"{token}.log"
    _atomic_json(request_path, request)
    result_path.unlink(missing_ok=True)
    if mode == "process":
        events_path.unlink(missing_ok=True)

    command = [
        _python_for(format_name), "-m", "worker.core_task", mode,
        "--request", str(request_path), "--result", str(result_path),
    ]
    if mode == "process":
        command.extend(["--events", str(events_path)])

    offset = 0
    with log_path.open("wb") as log:
        process = subprocess.Popen(
            command,
            cwd=Path(__file__).resolve().parents[1],
            stdout=log,
            stderr=subprocess.STDOUT,
            env=_child_env(),
        )
        while process.poll() is None:
            if on_heartbeat:
                on_heartbeat()
            if on_event and events_path.exists():
                with events_path.open("r", encoding="utf-8") as events:
                    events.seek(offset)
                    for line in events:
                        try:
                            on_event(json.loads(line))
                        except (ValueError, TypeError):
                            continue
                    offset = events.tell()
            time.sleep(0.5)
        return_code = process.returncode
    if on_event and events_path.exists():
        with events_path.open("r", encoding="utf-8") as events:
            events.seek(offset)
            for line in events:
                try:
                    on_event(json.loads(line))
                except (ValueError, TypeError):
                    continue
    return return_code, _read_json(result_path), log_path


def _discover_partial(attempt_root: Path) -> Path | None:
    candidates = sorted(attempt_root.rglob("canonical.json"), key=lambda p: p.stat().st_mtime)
    return candidates[-1].resolve() if candidates else None


def _canonical_video(canonical: dict, fallback: Path) -> Path:
    """Use the exact image stream the privacy-certified canonical references."""
    frames = canonical.get("frames") or []
    images = frames[0].get("images") if frames else None
    uri = next(iter(images.values())).get("uri") if images else None
    if isinstance(uri, str) and uri.startswith("file://"):
        parsed = urlparse(uri)
        file_path = unquote(parsed.path)
        if os.name == "nt" and len(file_path) >= 3 and file_path[0] == "/" and file_path[2] == ":":
            file_path = file_path[1:]
        elif parsed.netloc:
            file_path = f"//{parsed.netloc}{file_path}"
        candidate = Path(file_path).resolve()
    elif isinstance(uri, str) and "://" not in uri:
        candidate = Path(uri).expanduser().resolve()
    else:
        candidate = fallback.resolve()
    if not candidate.is_file():
        raise RuntimeError(f"Canonical video reference does not exist: {candidate}")
    if canonical.get("pii_status") == "passed" and "redacted" not in candidate.name.lower():
        raise RuntimeError(
            "PII status is passed but the canonical image stream is not the redacted file"
        )
    return candidate


def _persist_episode(db, session_id: str, canonical: dict, embodiment: str) -> None:
    """Project the canonical certificate into the dashboard's queryable review catalog."""
    from models import Episode

    meta = canonical.get("episode_meta") or {}
    quality = meta.get("quality")
    eligibility = (canonical.get("retarget_eligibility") or {}).get(embodiment)
    verdict = "eligible" if eligibility is True else "ineligible" if eligibility is False else "needs_review"
    notes = canonical.get("derivation_notes") or {}
    disagreement = any("disagree" in str(value).lower() for value in notes.values())
    phases = [
        {
            "phase": interval.get("action_label", "unknown"),
            "startTime": interval.get("start_time", 0.0),
            "endTime": interval.get("end_time", 0.0),
            "primitives": [interval.get("actor")] if interval.get("actor") else [],
        }
        for interval in canonical.get("action_intervals") or []
    ]
    paraphrases = canonical.get("task_paraphrases") or []
    db.add(Episode(
        id=str(uuid.uuid4()),
        session_id=session_id,
        episode_id_str=canonical.get("episode_id") or f"{session_id[:8]}_ep00",
        task_label=canonical.get("task"),
        task_confidence=None,
        eis_score=(quality / 5.0) if isinstance(quality, (int, float)) else None,
        retargeting_eligible=verdict,
        recommended_use=canonical.get("tier"),
        language_instruction=(paraphrases[0] if paraphrases else canonical.get("task")),
        object_class=None,
        needs_human_review=bool(disagreement or verdict == "needs_review"),
        task_classification_disagreement=disagreement,
        confidence_tree_json=None,
        phases_json=phases,
    ))
    db.commit()


def get_product_capabilities() -> dict:
    """Read the pipeline registries in the lightweight Core environment."""
    work_dir = STORAGE_ROOT.resolve() / "system" / f"capabilities-{time.time_ns()}"
    work_dir.mkdir(parents=True, exist_ok=True)
    code, payload, _ = _run_child("capabilities", {}, work_dir)
    if code != 0 or not payload.get("ok"):
        raise RuntimeError(payload.get("error") or "Could not read Actuate capabilities")
    payload["exports"] = [
        {"id": "canonical", "enabled": True, "status": "Native canonical artifact."},
        {
            "id": "lerobot_v3",
            "enabled": bool(os.getenv("ACTUATE_LEROBOT_PYTHON")),
            "status": (
                "Isolated LeRobot worker configured; trust gates still apply."
                if os.getenv("ACTUATE_LEROBOT_PYTHON")
                else "Unavailable until an isolated ACTUATE_LEROBOT_PYTHON is configured."
            ),
        },
        {
            "id": "rlds",
            "enabled": bool(os.getenv("ACTUATE_RLDS_PYTHON")),
            "status": (
                "Isolated TensorFlow worker configured."
                if os.getenv("ACTUATE_RLDS_PYTHON")
                else "Unavailable until an isolated ACTUATE_RLDS_PYTHON is configured."
            ),
        },
    ]
    return payload


def run_pipeline_job(session_id: str) -> None:
    from database import SessionLocal
    from models import PipelineRun, Session as SessionModel

    db = SessionLocal()
    session = None
    processed_root = (STORAGE_ROOT / "processed" / session_id).resolve()
    processed_root.mkdir(parents=True, exist_ok=True)
    attempt_id = _now().strftime("%Y%m%dT%H%M%S%fZ")
    attempt_root = processed_root / "attempts" / attempt_id
    attempt_root.mkdir(parents=True, exist_ok=True)
    job_result_path = processed_root / "job_result.json"

    try:
        session = db.query(SessionModel).filter(SessionModel.id == session_id).first()
        if session is None:
            raise RuntimeError(f"Session {session_id} was not found")
        if not session.raw_video_path:
            raise RuntimeError("This session has no uploaded video")
        if session.consent_status != "granted" or not _subjects_granted(db, session_id):
            raise RuntimeError("Every recorded subject needs an explicit current consent grant")

        session.status = "running"
        session.heartbeat_at = _now()
        session.last_error = None
        session.attempt_count = (session.attempt_count or 0) + 1
        db.query(PipelineRun).filter(PipelineRun.session_id == session_id).delete()
        for stage in PIPELINE_STAGES:
            db.add(PipelineRun(session_id=session_id, stage=stage, status="pending"))
        db.commit()
        runs = {
            row.stage: row for row in db.query(PipelineRun)
            .filter(PipelineRun.session_id == session_id).all()
        }
        runs["ingest"].status = "running"
        runs["ingest"].started_at = _now()
        db.commit()

        def heartbeat() -> None:
            session.heartbeat_at = _now()
            db.commit()

        def report(payload: dict) -> None:
            stage = payload.get("stage")
            event = payload.get("event")
            note = str(payload.get("note") or "")
            run = runs.get(stage)
            if run is None:
                return
            now = _now()
            if event == "info":
                run.log_output = "\n".join(filter(None, [run.log_output, note]))
            elif event == "flag":
                if run.status == "pending":
                    run.status = "running"
                    run.started_at = now
                run.log_output = "\n".join(filter(None, [run.log_output, f"Warning: {note}"]))
            elif event == "failed":
                run.status = "failed"
                run.error_message = note
                run.completed_at = now
            else:
                if run.started_at is None:
                    run.started_at = now
                run.status = "skipped" if event == "skipped" else "completed"
                run.completed_at = now
                run.duration_seconds = _seconds_between(run.started_at, now)
                run.log_output = "\n".join(filter(None, [run.log_output, note]))
                index = PIPELINE_STAGES.index(stage)
                if index + 1 < len(PIPELINE_STAGES):
                    next_run = runs[PIPELINE_STAGES[index + 1]]
                    if next_run.status == "pending":
                        next_run.status = "running"
                        next_run.started_at = now
            session.heartbeat_at = now
            db.commit()

        config = session.config_json or {}
        source_dir = Path(session.raw_video_path).resolve().parent
        arm_value = os.getenv("ACTUATE_ARM_MODEL")
        arm_model = Path(arm_value).expanduser() if arm_value else (
            ACTUATE_CORE_ROOT / "out" / "local-auth" / "models"
            / f"{config.get('embodiment') or 'franka_panda'}_root_frame.pt"
        )
        process_request = {
            "source": str(source_dir),
            "out": str(attempt_root),
            "rig": config.get("rig") or "head_mounted",
            "embodiment": config.get("embodiment") or "franka_panda",
            "task": config.get("task"),
            # None means every frame. Sampling is only possible through an explicit,
            # persisted setting and is surfaced in result coverage.
            "max_frames": config.get("max_frames"),
            "consent": session.consent_status,
            "redact_pii": bool(config.get("redact_pii", True)),
            "viz": bool(config.get("viz", False)),
            "arm_model": str(arm_model) if arm_model.is_file() else None,
        }

        with _gpu_admission_lock():
            code, core_result, core_log = _run_child(
                "process", process_request, attempt_root,
                on_event=report, on_heartbeat=heartbeat,
            )

        canonical_path = (
            Path(core_result["canonical_path"]).resolve()
            if core_result.get("ok") and core_result.get("canonical_path")
            else _discover_partial(attempt_root)
        )
        if canonical_path is None:
            error = core_result.get("error") or f"Actuate Core child exited with code {code}"
            raise RuntimeError(error)
        run_dir = canonical_path.parent
        run_dir.relative_to(processed_root)
        canonical = _read_json(canonical_path)
        _persist_episode(
            db,
            session_id,
            canonical,
            config.get("embodiment") or "franka_panda",
        )
        summary = core_result.get("summary") or {
            "status": "partial",
            "num_frames": len(canonical.get("frames") or []),
        }
        job_result = {
            "run_dir": run_dir.relative_to(processed_root).as_posix(),
            "summary": summary,
            "certificate": core_result.get("certificate") or {},
            "exports": [],
            "artifact_errors": [],
            "processing_exit_code": code,
            "processing_log": core_log.relative_to(processed_root).as_posix(),
        }
        # This pointer is the dashboard's artifact contract. Persist it before preview or
        # TensorFlow/LeRobot initialization so real canonical output survives those failures.
        _atomic_json(job_result_path, job_result)

        if code != 0 or not core_result.get("ok"):
            raise RuntimeError(
                core_result.get("error") or f"Actuate Core child exited with code {code}"
            )

        requested_outputs = set(config.get("outputs") or [])
        video = _canonical_video(canonical, Path(session.raw_video_path))
        for requested in ("lerobot_v3", "rlds"):
            if requested not in requested_outputs:
                continue
            required_interpreter = {
                "lerobot_v3": "ACTUATE_LEROBOT_PYTHON",
                "rlds": "ACTUATE_RLDS_PYTHON",
            }[requested]
            if not os.getenv(required_interpreter):
                job_result["artifact_errors"].append(
                    f"{requested}: isolated worker is not configured ({required_interpreter})"
                )
                _atomic_json(job_result_path, job_result)
                continue
            db.refresh(session)
            if session.consent_status != "granted" or not _subjects_granted(db, session_id):
                job_result["artifact_errors"].append(
                    f"{requested}: per-subject consent is not currently granted; export refused"
                )
                _atomic_json(job_result_path, job_result)
                continue
            export_dir = run_dir / "exports" / requested
            code, exported, _ = _run_child(
                "export",
                {
                    "format": requested,
                    "canonical_path": str(canonical_path),
                    "destination": str(export_dir),
                    "video": str(video),
                    "embodiment": config.get("embodiment") or "franka_panda",
                },
                attempt_root,
                format_name=requested,
                on_heartbeat=heartbeat,
            )
            if code == 0 and exported.get("ok"):
                archive = Path(shutil.make_archive(str(export_dir), "zip", root_dir=export_dir))
                job_result["exports"].append({
                    **_artifact_record(archive, STORAGE_ROOT),
                    "kind": "export",
                    "format": requested,
                    "frames": exported.get("frames"),
                })
            else:
                job_result["artifact_errors"].append(
                    f"{requested}: {exported.get('error') or f'child exited with code {code}'}"
                )
            _atomic_json(job_result_path, job_result)

        code, preview, _ = _run_child(
            "preview", {"run_dir": str(run_dir)}, attempt_root, on_heartbeat=heartbeat
        )
        if code != 0 or not preview.get("ok"):
            job_result["artifact_errors"].append(
                f"preview: {preview.get('error') or f'child exited with code {code}'}"
            )
        _atomic_json(job_result_path, job_result)
        session.status = "completed"
        session.heartbeat_at = _now()
        db.commit()
    except BaseException as exc:
        message = f"{type(exc).__name__}: {exc}"
        _set_stage_failed(db, session_id, message)
        if session is None:
            session = db.query(SessionModel).filter(SessionModel.id == session_id).first()
        if session:
            session.status = "failed"
            session.last_error = message
            session.heartbeat_at = _now()
            db.commit()
        print(f"[worker] Pipeline failed for {session_id}: {message}")
    finally:
        db.close()
