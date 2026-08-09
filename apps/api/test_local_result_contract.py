import json

from routers import sessions


def _write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value), encoding="utf-8")


def test_completed_result_exposes_browser_preview_and_retarget_verdict(tmp_path, monkeypatch):
    session_id = "run-test"
    monkeypatch.setattr(sessions, "STORAGE_ROOT", str(tmp_path))

    raw = tmp_path / "raw" / session_id / "raw.mp4"
    raw.parent.mkdir(parents=True)
    raw.write_bytes(b"source")

    run_dir = tmp_path / "processed" / session_id / "attempts" / "1" / "capture_out"
    run_dir.mkdir(parents=True)
    (run_dir / "preview.mp4").write_bytes(b"h264-preview")
    _write_json(run_dir / "canonical.json", {"action_robot": {"franka_panda": {}}})
    _write_json(run_dir / "run_manifest.json", {"result": {"quality": 5}})
    _write_json(
        run_dir / "checkpoint.json",
        {
            "retarget": {"status": "done", "note": "90% IK"},
            "_sim": {
                "eligible": True,
                "ik": 0.9,
                "joint_limit_violations": 0,
                "collision_frames": 0,
                "temporal_discontinuities": 0,
                "reasons": [],
            },
        },
    )
    _write_json(
        tmp_path / "processed" / session_id / "job_result.json",
        {
            "run_dir": "attempts/1/capture_out",
            "summary": {"quality": 5, "num_frames": 10},
            "certificate": {"quality": 5},
            "exports": [],
            "artifact_errors": [],
        },
    )

    result = sessions._local_result_payload(session_id)

    assert result["ready"] is True
    assert result["finished_video_url"].endswith("?v=12")
    assert result["source_video_url"].endswith("?v=6")
    assert result["retargeting"] == {
        "status": "done",
        "note": "90% IK",
        "eligible": True,
        "ik_convergence": 0.9,
        "joint_limit_violations": 0,
        "collision_frames": 0,
        "temporal_discontinuities": 0,
        "reasons": [],
        "embodiments": ["franka_panda"],
    }


def test_native_crash_without_pointer_still_exposes_canonical(tmp_path, monkeypatch):
    session_id = "crashed"
    monkeypatch.setattr(sessions, "STORAGE_ROOT", str(tmp_path))
    run_dir = tmp_path / "processed" / session_id / "attempts" / "1" / "clip_out"
    run_dir.mkdir(parents=True)
    _write_json(run_dir / "canonical.json", {"frames": [{"frame_idx": 0}]})
    _write_json(
        run_dir / "run_manifest.json",
        {
            "source": {"metadata": {"frame_count": 100}},
            "result": {"sampled_source_frames": [0]},
        },
    )

    result = sessions._local_result_payload(session_id)

    assert result["ready"] is True
    assert result["summary"]["status"] == "recovered_partial"
    assert result["summary"]["coverage"] == 0.01
    assert any(item["kind"] == "canonical" for item in result["artifacts"])
