"""In-memory ring buffer for recent log records, exposed to the frontend."""

from __future__ import annotations

import contextvars
import logging
import threading
from collections import deque
from typing import Deque, Optional


# Propagates the active job id into log records so the UI can filter logs per
# job. The `process_job` background task sets this at the top of the request.
current_job_id: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar(
    "current_job_id", default=None
)


class LogBuffer:
    """Thread-safe ring buffer of structured log entries."""

    def __init__(self, maxlen: int = 2000) -> None:
        self._records: Deque[dict] = deque(maxlen=maxlen)
        self._lock = threading.Lock()
        self._next_id = 0

    def append(self, entry: dict) -> None:
        with self._lock:
            entry = dict(entry)
            entry["id"] = self._next_id
            self._records.append(entry)
            self._next_id += 1

    def since(self, cursor: int, job_id: Optional[str] = None) -> list[dict]:
        with self._lock:
            records = [r for r in self._records if r["id"] > cursor]
        if job_id is not None:
            records = [r for r in records if r.get("job_id") == job_id]
        return records

    @property
    def next_id(self) -> int:
        with self._lock:
            return self._next_id


log_buffer = LogBuffer()


class JobContextFilter(logging.Filter):
    """Annotate every LogRecord with the current job id from the context var."""

    def filter(self, record: logging.LogRecord) -> bool:  # noqa: D401
        record.job_id = current_job_id.get()
        return True


class BufferHandler(logging.Handler):
    """Logging handler that pushes records into the shared ``LogBuffer``."""

    def __init__(self, buffer: LogBuffer) -> None:
        super().__init__()
        self.buffer = buffer

    def emit(self, record: logging.LogRecord) -> None:
        try:
            message = record.getMessage()
        except Exception:
            message = record.msg if isinstance(record.msg, str) else repr(record.msg)

        self.buffer.append(
            {
                "timestamp": record.created,
                "level": record.levelname,
                "logger": record.name,
                "message": message,
                "job_id": getattr(record, "job_id", None),
            }
        )


def install(root_logger: Optional[logging.Logger] = None) -> None:
    """Attach the buffer handler and context filter to the root logger."""
    root = root_logger or logging.getLogger()
    # Avoid double-installing if called more than once.
    if any(isinstance(h, BufferHandler) for h in root.handlers):
        return
    handler = BufferHandler(log_buffer)
    handler.setLevel(logging.INFO)
    handler.addFilter(JobContextFilter())
    root.addHandler(handler)
