"""
Stub pipeline simulator.

Simulates all 9 Actuate pipeline stages with realistic timings and writes
output JSON files that the real pipeline would produce. This lets the full
UI flow work before the actual Actuate pipeline is wired in.

When ACTUATE_PATH is set, pipeline_runner.py will shell out to the real
run_pipeline.py instead of calling this stub.
"""
import os
import json
import time
import random
import math
from pathlib import Path

# Simulated stage timings (seconds) — modelled on real Kaggle/local runs
STAGE_TIMINGS = {
    "01_ingest": (2.0, 5.0),
    "02_preprocess": (8.0, 15.0),
    "03_depth_estimation": (30.0, 60.0),
    "04_hand_pose": (20.0, 45.0),
    "05_object_detection": (15.0, 30.0),
    "06_phase_segmentation": (10.0, 20.0),
    "07_episode_extraction": (5.0, 10.0),
    "08_task_labeling": (8.0, 15.0),
    "09_quality_certificate": (3.0, 6.0),
}

TASK_LABELS = [
    "pick_and_place_cube",
    "pour_liquid_into_cup",
    "open_drawer",
    "stack_blocks",
    "wipe_surface",
]

OBJECT_CLASSES = ["cube", "cup", "drawer_handle", "block_stack", "sponge"]

LANGUAGE_INSTRUCTIONS = [
    "Pick up the red cube and place it in the bin.",
    "Pour the liquid from the bottle into the cup.",
    "Open the top drawer of the cabinet.",
    "Stack the three blocks from largest to smallest.",
    "Wipe the surface clean using the sponge.",
]


def simulate_stage(stage: str, speed_factor: float = 1.0) -> tuple[float, str]:
    """Simulate a pipeline stage. Returns (duration_seconds, log_output)."""
    lo, hi = STAGE_TIMINGS[stage]
    duration = random.uniform(lo, hi) / speed_factor

    # In the stub, we sleep for a fraction of real time (10x faster)
    sleep_time = min(duration / 10.0, 3.0)
    time.sleep(sleep_time)

    log = f"[{stage}] Completed in {duration:.1f}s (simulated)"
    return duration, log


def generate_stub_outputs(session_id: str, processed_dir: Path, num_episodes: int = 3):
    """Generate realistic stub output JSON files for all episodes."""
    for i in range(num_episodes):
        ep_id = f"ep_{i+1:03d}"
        ep_dir = processed_dir / ep_id
        ep_dir.mkdir(parents=True, exist_ok=True)

        task_idx = random.randint(0, len(TASK_LABELS) - 1)
        eis = round(random.uniform(0.55, 0.98), 3)
        task_conf = round(random.uniform(0.72, 0.97), 3)

        # quality_certificate.json
        certificate = {
            "episode_id": ep_id,
            "session_id": session_id,
            "task_label": TASK_LABELS[task_idx],
            "task_confidence": task_conf,
            "eis_score": eis,
            "retargeting_eligible": "eligible" if eis >= 0.7 else "needs_review",
            "recommended_use": "imitation_learning" if eis >= 0.8 else "demonstration",
            "needs_human_review": task_conf < 0.80,
            "task_classification_disagreement": random.random() < 0.15,
            "object_class": OBJECT_CLASSES[task_idx],
            "confidence_tree": {
                "label": TASK_LABELS[task_idx],
                "confidence": task_conf,
                "children": [
                    {"label": "manipulation_detected", "confidence": round(random.uniform(0.8, 0.99), 3)},
                    {"label": "object_contact", "confidence": round(random.uniform(0.75, 0.99), 3)},
                    {"label": "goal_reached", "confidence": round(random.uniform(0.6, 0.95), 3)},
                ],
            },
        }
        (ep_dir / "quality_certificate.json").write_text(json.dumps(certificate, indent=2))

        # language_grounding.json
        language = {
            "episode_id": ep_id,
            "language_instruction": LANGUAGE_INSTRUCTIONS[task_idx],
            "grounding_confidence": round(random.uniform(0.75, 0.97), 3),
        }
        (ep_dir / "language_grounding.json").write_text(json.dumps(language, indent=2))

        # phase_segmentation.json
        duration = random.uniform(8.0, 20.0)
        phases = _generate_phases(duration)
        (ep_dir / "phase_segmentation.json").write_text(json.dumps({"phases": phases}, indent=2))

        # hand_pose.json — stub skeleton data
        hand_pose = _generate_hand_pose(duration)
        (ep_dir / "hand_pose.json").write_text(json.dumps(hand_pose, indent=2))

        # object_tracks.json
        obj_tracks = _generate_object_tracks(duration, OBJECT_CLASSES[task_idx])
        (ep_dir / "object_tracks.json").write_text(json.dumps(obj_tracks, indent=2))

    return num_episodes


def _generate_phases(total_duration: float) -> list:
    """Generate a realistic phase timeline."""
    phase_names = ["reach", "grasp", "manipulate", "release"]
    phases = []
    t = 0.0
    for i, phase in enumerate(phase_names):
        remaining = total_duration - t
        if i == len(phase_names) - 1:
            dur = remaining
        else:
            dur = random.uniform(0.8, remaining * 0.5)
        phases.append({
            "phase": phase,
            "startTime": round(t, 3),
            "endTime": round(t + dur, 3),
            "primitives": [f"{phase}_primitive_{j+1}" for j in range(random.randint(1, 3))],
        })
        t += dur
    return phases


def _generate_hand_pose(duration: float) -> list:
    """Generate stub hand pose frames at 30fps."""
    fps = 30
    frames = []
    for frame_idx in range(int(duration * fps)):
        t = frame_idx / fps
        # 21 MediaPipe-style hand keypoints, with sinusoidal motion
        keypoints = [
            {
                "x": round(0.5 + 0.1 * math.sin(t * 2 + j), 4),
                "y": round(0.5 + 0.1 * math.cos(t * 2 + j), 4),
                "z": round(0.0 + 0.05 * math.sin(t + j), 4),
                "visibility": round(random.uniform(0.85, 1.0), 3),
            }
            for j in range(21)
        ]
        frames.append({"timestamp": round(t, 4), "right": keypoints})
    return frames


def _generate_object_tracks(duration: float, obj_class: str) -> list:
    """Generate a stub object track."""
    fps = 10
    frames = []
    for frame_idx in range(int(duration * fps)):
        t = frame_idx / fps
        frames.append({
            "timestamp": round(t, 4),
            "bbox": [
                round(0.35 + 0.02 * math.sin(t), 4),
                round(0.40 + 0.02 * math.cos(t), 4),
                0.12,
                0.10,
            ],
        })
    return [{"id": "obj_001", "className": obj_class, "confidence": 0.94, "frames": frames}]
