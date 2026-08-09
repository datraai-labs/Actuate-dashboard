"""Validate product selections against the Core registry at the API boundary."""
from __future__ import annotations


def validate_session_config(config: dict) -> None:
    from worker.pipeline_runner import get_product_capabilities

    capabilities = get_product_capabilities()
    rig = config.get("rig") or "head_mounted"
    rig_record = next((item for item in capabilities["rigs"] if item["id"] == rig), None)
    if not rig_record or not rig_record["enabled"]:
        reason = rig_record["status"] if rig_record else "unknown rig"
        raise ValueError(f"rig {rig!r} is not selectable: {reason}")

    embodiment = config.get("embodiment")
    if embodiment:
        record = next(
            (item for item in capabilities["embodiments"] if item["id"] == embodiment), None
        )
        if not record or not record["enabled"]:
            raise ValueError(f"embodiment {embodiment!r} has no available kinematic model")

    exports = {item["id"]: item for item in capabilities["exports"]}
    for output in config.get("outputs") or []:
        record = exports.get(output)
        if not record or not record["enabled"]:
            reason = record["status"] if record else "unknown output"
            raise ValueError(f"output {output!r} is unavailable: {reason}")
