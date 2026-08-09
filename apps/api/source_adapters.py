"""Remote source adapters that normalize one selected object into a local raw session.

Credentials are request-scoped. Durable sessions store only the source URI and normalized
bytes; Hugging Face tokens, STS credentials, and external IDs are never written.
"""
from __future__ import annotations

import os
import re
import shutil
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse


VIDEO_SUFFIXES = {".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"}


@dataclass(frozen=True)
class RawSession:
    video_path: Path
    source_uri: str
    detected_format: str


def _safe_suffix(name: str) -> str:
    suffix = Path(name).suffix.lower()
    if suffix not in VIDEO_SUFFIXES:
        raise ValueError(
            f"{name!r} is not a supported video object. Select an episode video; "
            "native canonical/LeRobot re-certification is not enabled yet."
        )
    return suffix


class SourceAdapter(ABC):
    @abstractmethod
    def normalize(self, uri: str, destination: Path) -> RawSession:
        """Stream or copy the selected source into the shared raw-session contract."""


class HFDatasetAdapter(SourceAdapter):
    def __init__(self, *, token: str | None = None):
        self.token = token or os.getenv("HF_TOKEN")

    @staticmethod
    def parse(uri: str) -> tuple[str, str]:
        body = uri.removeprefix("hf://").strip("/")
        parts = body.split("/")
        if len(parts) < 3:
            raise ValueError("Hugging Face URI must be hf://owner/repo/path/to/video.mp4")
        return "/".join(parts[:2]), "/".join(parts[2:])

    def normalize(self, uri: str, destination: Path) -> RawSession:
        from huggingface_hub import HfApi, hf_hub_download

        repo_id, filename = self.parse(uri)
        suffix = _safe_suffix(filename)
        destination.mkdir(parents=True, exist_ok=True)
        cached = Path(hf_hub_download(
            repo_id=repo_id,
            filename=filename,
            repo_type="dataset",
            token=self.token,
        ))
        target = destination / f"raw{suffix}"
        shutil.copy2(cached, target)
        files = HfApi(token=self.token).list_repo_files(repo_id, repo_type="dataset")
        detected = "lerobot" if "meta/info.json" in files else "raw_video"
        return RawSession(target, uri, detected)


def _assumed_s3_client(role_arn: str, external_id: str | None, region: str):
    import boto3

    request = {
        "RoleArn": role_arn,
        "RoleSessionName": "actuate-customer-import",
        "DurationSeconds": 3600,
    }
    if external_id:
        request["ExternalId"] = external_id
    response = boto3.client("sts", region_name=region).assume_role(**request)
    credentials = response["Credentials"]
    return boto3.client(
        "s3",
        region_name=region,
        aws_access_key_id=credentials["AccessKeyId"],
        aws_secret_access_key=credentials["SecretAccessKey"],
        aws_session_token=credentials["SessionToken"],
    )


class S3Adapter(SourceAdapter):
    def __init__(self, *, role_arn: str, external_id: str | None, region: str):
        self.client = _assumed_s3_client(role_arn, external_id, region)

    @staticmethod
    def parse(uri: str) -> tuple[str, str]:
        parsed = urlparse(uri)
        if parsed.scheme != "s3" or not parsed.netloc or not parsed.path.strip("/"):
            raise ValueError("S3 URI must be s3://bucket/path/to/video.mp4")
        return parsed.netloc, parsed.path.lstrip("/")

    def normalize(self, uri: str, destination: Path) -> RawSession:
        bucket, key = self.parse(uri)
        suffix = _safe_suffix(key)
        destination.mkdir(parents=True, exist_ok=True)
        target = destination / f"raw{suffix}"
        with target.open("wb") as stream:
            self.client.download_fileobj(bucket, key, stream)
        return RawSession(target, uri, "raw_video")


def sanitize_run_name(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._ -]+", "_", value).strip()
    return cleaned[:500] or "Imported episode"
