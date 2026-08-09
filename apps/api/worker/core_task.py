"""Crash-isolated Actuate Core entry point.

GPU perception and TensorFlow exports deliberately run outside the FastAPI/RQ process. A
native abort can terminate this child, but the orchestrator remains alive to preserve partial
artifacts, record the failed stage, and make retry available.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path


def _json_default(value):
    if hasattr(value, "value"):
        return value.value
    if isinstance(value, Path):
        return str(value)
    raise TypeError(f"{type(value).__name__} is not JSON serializable")


def _write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(payload, indent=2, default=_json_default), encoding="utf-8"
    )
    temporary.replace(path)


def _install_core() -> None:
    core_root = Path(os.environ["ACTUATE_CORE_ROOT"]).resolve()
    source = str(core_root / "src")
    if source not in sys.path:
        sys.path.insert(0, source)


def _process(request: dict, result_path: Path, events_path: Path) -> None:
    _install_core()
    import actuate

    def report(stage: str, event: str, note: str) -> None:
        events_path.parent.mkdir(parents=True, exist_ok=True)
        with events_path.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps({"stage": stage, "event": event, "note": note}) + "\n")
            stream.flush()

    retarget = {}
    arm_model = request.get("arm_model")
    if arm_model and Path(arm_model).is_file():
        retarget["arm_model"] = arm_model

    run = actuate.process(
        source=request["source"],
        out=request["out"],
        rig=request["rig"],
        embodiment=request.get("embodiment"),
        task=request.get("task"),
        max_frames=request.get("max_frames"),
        consent=request.get("consent"),
        redact_pii=bool(request.get("redact_pii", True)),
        retarget=retarget,
        reporter=report,
        # Avoid an implicit billed VLM call when the user did not request auto-tasking.
        auto_task=os.getenv("ACTUATE_AUTO_TASK", "false").lower() == "true",
        # Rerun can abort the native child on small GPUs, so visualization stays opt-in.
        viz=bool(request.get("viz", False)),
    )
    canonical = Path(run.canonical_path).resolve()
    _write_json(
        result_path,
        {
            "ok": True,
            "canonical_path": str(canonical),
            "run_dir": str(canonical.parent),
            "summary": run.summary(),
            "certificate": run.certificate(),
        },
    )


def _export(request: dict, result_path: Path) -> None:
    _install_core()
    from actuate.schema import CanonicalEpisode

    canonical_path = Path(request["canonical_path"])
    episode = CanonicalEpisode.model_validate_json(canonical_path.read_text(encoding="utf-8"))
    destination = Path(request["destination"])
    video = Path(request["video"])
    embodiment = request.get("embodiment")
    if embodiment not in episode.action_robot:
        embodiment = None

    if request["format"] == "lerobot_v3":
        from actuate.package import export_lerobot_v3

        exported = export_lerobot_v3(
            episode,
            destination,
            overwrite=True,
            video=video,
            embodiment=embodiment,
            tier="all",
        )
        frames = exported.n_frames
    elif request["format"] == "rlds":
        from actuate.package.rlds_export import export_rlds

        exported = export_rlds(
            episode,
            destination,
            embodiment=embodiment,
            video=video,
            tier="all",
        )
        frames = exported.n_steps
    else:
        raise ValueError(f"unsupported export format: {request['format']}")
    _write_json(result_path, {"ok": True, "frames": frames})


def _preview(request: dict, result_path: Path) -> None:
    _install_core()
    from actuate.viz.preview import render_run_preview

    output = render_run_preview(Path(request["run_dir"]))
    _write_json(result_path, {"ok": True, "path": str(output) if output else None})


def _capabilities(result_path: Path) -> None:
    _install_core()
    from actuate.config import product_capabilities

    _write_json(result_path, {"ok": True, **product_capabilities()})


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("process", "export", "preview", "capabilities"))
    parser.add_argument("--request", type=Path, required=True)
    parser.add_argument("--result", type=Path, required=True)
    parser.add_argument("--events", type=Path)
    args = parser.parse_args()
    request = json.loads(args.request.read_text(encoding="utf-8"))
    try:
        if args.mode == "process":
            if args.events is None:
                parser.error("process mode requires --events")
            _process(request, args.result, args.events)
        elif args.mode == "export":
            _export(request, args.result)
        elif args.mode == "preview":
            _preview(request, args.result)
        else:
            _capabilities(args.result)
        return 0
    except BaseException as exc:
        _write_json(
            args.result,
            {"ok": False, "error": f"{type(exc).__name__}: {exc}"},
        )
        raise


if __name__ == "__main__":
    raise SystemExit(main())
