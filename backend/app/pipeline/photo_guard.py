"""Refuse sexual pictures before they are stored.

A small classifier looks at each photo on this computer; no photo is sent
anywhere. It is trained to be strict and also refuses very revealing clothing.
No such check is perfect, so ``API_TOKEN`` stays the main protection. It does not
recognise violence or other upsetting content.
"""

from __future__ import annotations

import hashlib
import logging
import os
import threading
import urllib.request
from pathlib import Path
from typing import BinaryIO, Optional

import numpy as np
from PIL import Image

from ..domain.errors import PipelineError

logger = logging.getLogger(__name__)

# AdamCodd/vit-base-nsfw-detector, Apache-2.0. The revision and hash are fixed, so
# nobody can exchange the file.
MODEL_URL = (
    "https://huggingface.co/AdamCodd/vit-base-nsfw-detector/resolve/"
    "8587de998f441aac03fdd57a85d2e4cb808c7d64/onnx/model_quantized.onnx"
)
MODEL_SHA256 = "432763a6899ebc418c55f784b98f90565e5fc694c778d2ffcb0294b12f6a7404"
MODEL_BYTES = 88_500_985
SIDE = 384
THRESHOLD = 0.5


class GuardUnavailableError(PipelineError):
    """The check cannot run, so photos cannot be accepted."""


def cache_folder() -> Path:
    if folder := os.environ.get("PHOTO_GUARD_FOLDER", "").strip():
        return Path(folder)  # the Docker image brings the model along
    base = os.environ.get("XDG_CACHE_HOME", "").strip()
    return (Path(base) if base else Path.home() / ".cache") / "scene-reconstructor"


class PhotoGuard:
    def __init__(self, folder: Optional[Path] = None) -> None:
        self._folder = folder or cache_folder()
        self._session = None
        self._lock = threading.Lock()

    def prepare(self) -> None:
        """Load the model, downloading it the first time."""
        with self._lock:
            if self._session is not None:
                return
            try:
                import onnxruntime

                self._session = onnxruntime.InferenceSession(
                    str(self._model_file()), providers=["CPUExecutionProvider"]
                )
            except Exception as exc:  # noqa: BLE001 - whatever it is, do not let photos in
                logger.error("The photo check could not start: %s", exc)
                raise GuardUnavailableError("The photo check could not start.") from exc

    def _model_file(self) -> Path:
        target = self._folder / f"photo-guard-{MODEL_SHA256[:12]}.onnx"
        if target.exists() and target.stat().st_size == MODEL_BYTES:
            return target
        logger.info("Downloading the photo check (89 MB)")
        target.parent.mkdir(parents=True, exist_ok=True)
        temp, digest, size = target.with_suffix(".part"), hashlib.sha256(), 0
        try:
            with urllib.request.urlopen(MODEL_URL, timeout=60) as source, open(temp, "wb") as out:
                while chunk := source.read(1 << 20):
                    size += len(chunk)
                    if size > MODEL_BYTES:
                        break
                    digest.update(chunk)
                    out.write(chunk)
            if digest.hexdigest() != MODEL_SHA256:
                raise ValueError("The downloaded file is not the expected one.")
            temp.replace(target)
        finally:
            temp.unlink(missing_ok=True)
        return target

    def refuses(self, photo: BinaryIO) -> bool:
        """Whether the photo looks sexual."""
        self.prepare()
        photo.seek(0)
        with Image.open(photo) as image:
            image.draft("RGB", (SIDE * 2, SIDE * 2))  # decode large JPEG files faster
            small = image.convert("RGB").resize((SIDE, SIDE), Image.Resampling.BILINEAR)
        pixels = np.asarray(small, np.float32).transpose(2, 0, 1)[None] / 127.5 - 1
        assert self._session is not None
        fine, sexual = self._session.run(None, {"pixel_values": pixels})[0][0]
        return bool(1 / (1 + np.exp(fine - sexual)) >= THRESHOLD)
