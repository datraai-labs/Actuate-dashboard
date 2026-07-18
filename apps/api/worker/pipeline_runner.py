"""
Pipeline runner worker function.

This is the function enqueued by RQ (or run in a thread for SYNC_WORKER mode).

Integration strategy: Option B (subprocess) + Option A stub:
  - If ACTUATE_PATH env var is set: shells out to python run_pipeline.py (Option B)
  - Otherwise: runs the built-in stub pipeline simulator (lets UI work immediately)

When Option A (importable API) is ready, add:
    from actuate.pipeline import run_stage, PIPELINE_STEPS
and replace the subprocess call.
"""
import os
import sys
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

STORAGE_ROOT = os.getenv("STORAGE_ROOT", "./local_storage")
ACTUATE_PATH = os.getenv("ACTUATE_PATH", None)  # path to run_pipeline.py

PIPELINE_STAGES = [
    "01_ingest", "02_preprocess", "03_depth_estimation",
    "04_hand_pose", "05_object_detection", "06_phase_segmentation",
    "07_episode_extraction", "08_task_labeling", "09_quality_certificate",
]


def run_pipeline_job(session_id: str):
    """
    Main job function — runs in a worker thread or RQ worker process.
    Updates pipeline_runs rows after each stage, then parses output into episodes.
    """
    # Import here to avoid circular imports when run in subprocess context
    from database import SessionLocal
    from models import Session as SessionModel, PipelineRun, Episode

    db = SessionLocal()
    try:
        session = db.query(SessionModel).filter(SessionModel.id == session_id).first()
        if not session:
            print(f"[worker] Session {session_id} not found")
            return

        session.status = "running"
        db.commit()

        processed_dir = Path(STORAGE_ROOT) / "processed" / session_id
        processed_dir.mkdir(parents=True, exist_ok=True)

        if ACTUATE_PATH:
            _run_real_pipeline(session_id, session, db, processed_dir)
        else:
            _run_stub_pipeline(session_id, session, db, processed_dir)

        # Parse output files into episodes table
        _ingest_episodes(session_id, db, processed_dir)

        session.status = "completed"
        db.commit()
        print(f"[worker] Session {session_id} pipeline completed successfully")

    except Exception as e:
        print(f"[worker] Pipeline failed for session {session_id}: {e}")
        session = db.query(SessionModel).filter(SessionModel.id == session_id).first()
        if session:
            session.status = "failed"
            db.commit()
        raise
    finally:
        db.close()


def _run_stub_pipeline(session_id: str, session, db, processed_dir: Path):
    """Run the built-in stub pipeline simulator."""
    from worker.stub_pipeline import simulate_stage, generate_stub_outputs
    from models import PipelineRun

    for stage in PIPELINE_STAGES:
        # Create a 'running' row
        run = PipelineRun(
            session_id=session_id,
            stage=stage,
            status="running",
            started_at=datetime.now(timezone.utc),
        )
        db.add(run)
        db.commit()
        db.refresh(run)

        try:
            duration, log = simulate_stage(stage)
            run.status = "completed"
            run.completed_at = datetime.now(timezone.utc)
            run.duration_seconds = duration
            run.log_output = log
            db.commit()
            print(f"[worker] {stage} [OK] {duration:.1f}s")
        except Exception as e:
            run.status = "failed"
            run.error_message = str(e)
            run.completed_at = datetime.now(timezone.utc)
            db.commit()
            raise

    # Generate all output JSON files
    generate_stub_outputs(session_id, processed_dir, num_episodes=3)


def _run_real_pipeline(session_id: str, session, db, processed_dir: Path):
    """
    Option B: Shell out to run_pipeline.py.
    Parses pipeline.log for stage completion lines.
    """
    from models import PipelineRun

    raw_video = session.raw_video_path or ""
    raw_imu = session.raw_imu_path or ""
    config = session.config_json or {}

    cmd = [
        sys.executable, ACTUATE_PATH,
        "--session", session_id,
        "--video", raw_video,
        "--output", str(processed_dir),
        "--imu-source", config.get("imu_source", "internal"),
        "--depth-mode", config.get("depth_mode", "monocular_estimate"),
    ]

    # Create 'running' rows for all stages upfront
    pending_runs = {}
    for stage in PIPELINE_STAGES:
        run = PipelineRun(session_id=session_id, stage=stage, status="pending")
        db.add(run)
        pending_runs[stage] = run
    db.commit()

    process = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )

    current_stage = None
    stage_start = None
    log_lines: list[str] = []

    for line in process.stdout:
        line = line.rstrip()
        log_lines.append(line)
        print(f"[pipeline] {line}")

        # Parse stage start: "Running stage: 01_ingest"
        if "Running stage:" in line:
            stage_name = line.split("Running stage:")[-1].strip()
            if stage_name in pending_runs:
                current_stage = stage_name
                stage_start = datetime.now(timezone.utc)
                run = pending_runs[stage_name]
                run.status = "running"
                run.started_at = stage_start
                db.commit()

        # Parse stage completion: "01_ingest ✓ 242.3s" or "Completed: 01_ingest"
        for stage in PIPELINE_STAGES:
            if stage in line and ("✓" in line or "Completed" in line or "completed" in line):
                if stage in pending_runs:
                    run = pending_runs[stage]
                    now = datetime.now(timezone.utc)
                    run.status = "completed"
                    run.completed_at = now
                    if run.started_at:
                        run.duration_seconds = (now - run.started_at).total_seconds()
                    run.log_output = "\n".join(log_lines[-20:])
                    db.commit()

    process.wait()
    if process.returncode != 0:
        raise RuntimeError(f"run_pipeline.py exited with code {process.returncode}")


def _ingest_episodes(session_id: str, db, processed_dir: Path):
    """
    Parse output JSON files from the processed directory into the episodes table.
    Looks for: processed/{session_id}/{ep_id}/quality_certificate.json
               processed/{session_id}/{ep_id}/language_grounding.json
               processed/{session_id}/{ep_id}/phase_segmentation.json
    """
    from models import Episode

    # Remove old episodes for this session before reinserting
    db.query(Episode).filter(Episode.session_id == session_id).delete()
    db.commit()

    ep_dirs = sorted(processed_dir.iterdir()) if processed_dir.exists() else []

    for ep_dir in ep_dirs:
        if not ep_dir.is_dir():
            continue

        cert_path = ep_dir / "quality_certificate.json"
        lang_path = ep_dir / "language_grounding.json"
        phase_path = ep_dir / "phase_segmentation.json"

        if not cert_path.exists():
            continue

        cert = json.loads(cert_path.read_text())
        lang = json.loads(lang_path.read_text()) if lang_path.exists() else {}
        phases = json.loads(phase_path.read_text()).get("phases", []) if phase_path.exists() else []

        episode = Episode(
            session_id=session_id,
            episode_id_str=cert.get("episode_id", ep_dir.name),
            task_label=cert.get("task_label"),
            task_confidence=cert.get("task_confidence"),
            eis_score=cert.get("eis_score"),
            retargeting_eligible=cert.get("retargeting_eligible", "needs_review"),
            recommended_use=cert.get("recommended_use"),
            language_instruction=lang.get("language_instruction"),
            object_class=cert.get("object_class"),
            needs_human_review=cert.get("needs_human_review", False),
            task_classification_disagreement=cert.get("task_classification_disagreement", False),
            confidence_tree_json=cert.get("confidence_tree"),
            phases_json=phases,
        )
        db.add(episode)

    db.commit()
    print(f"[worker] Ingested {len(ep_dirs)} episode(s) for session {session_id}")
