"""Uploads that arrive in several requests.

Cloudflare and other proxies limit the size of one request, 100 MB on the free
plan. A large set of photos is sent in batches to a draft and then submitted.
"""

from __future__ import annotations

import asyncio
import shutil
import threading
import time
import uuid
from dataclasses import dataclass, field

from fastapi import HTTPException

from ..core.config import Settings
from .uploads import CheckedImage

MAX_DRAFTS = 8
LIFETIME_SECONDS = 2 * 60 * 60


@dataclass
class Draft:
    images: list[CheckedImage] = field(default_factory=list)
    total_bytes: int = 0
    touched: float = field(default_factory=time.monotonic)


class DraftStore:
    """Photos of unfinished uploads, kept in temporary files."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._drafts: dict[str, Draft] = {}
        self._lock = threading.Lock()

    def create(self) -> str:
        with self._lock:
            now = time.monotonic()
            for key, draft in list(self._drafts.items()):
                if now - draft.touched > LIFETIME_SECONDS:
                    self._close(self._drafts.pop(key))
            if len(self._drafts) >= MAX_DRAFTS:
                raise HTTPException(429, "Too many uploads are open. Try again later.")
            draft_id = str(uuid.uuid4())
            self._drafts[draft_id] = Draft()
            return draft_id

    def add(self, draft_id: str, images: list[CheckedImage]) -> int:
        """Keep a batch; return how many photos the draft has now."""
        import tempfile

        from starlette.datastructures import UploadFile

        kept, size = [], 0
        for image in images:
            # The request closes its own files when it ends.
            copy = tempfile.SpooledTemporaryFile(max_size=1024 * 1024)
            image.upload.file.seek(0)
            shutil.copyfileobj(image.upload.file, copy)
            size += copy.tell()
            kept.append(
                CheckedImage(UploadFile(copy, filename=image.upload.filename), image.extension)
            )
        with self._lock:
            draft = self._drafts.get(draft_id)
            problem = None
            if draft is None:
                problem = HTTPException(404, "This upload has expired. Start again.")
            elif len(draft.images) + len(kept) > self._settings.max_images:
                problem = HTTPException(
                    400, f"Too many photos. The limit is {self._settings.max_images}."
                )
            elif draft.total_bytes + size > self._settings.max_upload_bytes:
                problem = HTTPException(413, "These photos are too large together.")
            if problem or draft is None:
                self._close(Draft(kept))
                raise problem or RuntimeError
            draft.images += kept
            draft.total_bytes += size
            draft.touched = time.monotonic()
            return len(draft.images)

    def take(self, draft_id: str) -> Draft:
        with self._lock:
            draft = self._drafts.pop(draft_id, None)
        if draft is None:
            raise HTTPException(404, "This upload has expired. Start again.")
        return draft

    @staticmethod
    def _close(draft: Draft) -> None:
        for image in draft.images:
            image.upload.file.close()

    async def close(self, draft: Draft) -> None:
        await asyncio.to_thread(self._close, draft)
