"""Run external programs for a job: stream their output, allow cancelling."""

from __future__ import annotations

import asyncio
import logging
import os
import re
import subprocess
import sys
import threading
import time
from collections import deque
from pathlib import Path
from typing import Callable, Optional, Sequence, Union

from ..core.logs import current_job_id
from ..domain.errors import JobCancelledError, PipelineError

logger = logging.getLogger(__name__)

_ANSI_RE = re.compile(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])")
_PROGRESS_LOG_SECONDS = 2.0

Command = Union[Sequence[str], str]
# Gets each clean line; returns True when the line needs no logging.
LineHandler = Callable[[str], bool]


def terminate(process: subprocess.Popen) -> None:
    try:
        process.terminate()
        process.wait(timeout=5)
    except Exception:  # noqa: BLE001 - already gone, or it ignores the signal
        process.kill()


class ProcessRunner:
    """Owns the running program of each job."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cancelled: set[str] = set()
        self._running: dict[str, subprocess.Popen] = {}
        self._closed = False

    def cancel(self, job_id: str) -> None:
        """Stop the job's program now and refuse to start another one."""
        with self._lock:
            self._cancelled.add(job_id)
            process = self._running.get(job_id)
        if process is not None and process.poll() is None:
            terminate(process)

    def close(self) -> None:
        """Stop every program, or they would keep the graphics card busy."""
        with self._lock:
            self._closed = True
            running = list(self._running.values())
        for process in running:
            if process.poll() is None:
                terminate(process)

    def forget(self, job_id: str) -> None:
        with self._lock:
            self._cancelled.discard(job_id)

    def check_cancelled(self) -> None:
        """Raise when the current job was cancelled. For work done in Python."""
        with self._lock:
            if self._closed:
                raise PipelineError("The server was stopped.")
            if current_job_id.get() in self._cancelled:
                raise JobCancelledError("Cancelled by user.")

    async def run(
        self,
        command: Command,
        step: str,
        *,
        cwd: Optional[Path] = None,
        env: Optional[dict[str, str]] = None,
        on_line: Optional[LineHandler] = None,
    ) -> None:
        """Run ``command`` to its end; raise if it fails.

        A list runs directly. A string runs through the shell, which Windows
        needs to load the compiler settings first; it is only ever built from
        paths and numbers this app chose.
        """
        logger.info(
            "Running %s: %s",
            step,
            command if isinstance(command, str) else " ".join(command),
        )
        last_lines: deque[str] = deque(maxlen=3)
        try:
            code = await asyncio.to_thread(
                self._stream, command, step, cwd, env, on_line, last_lines
            )
        except JobCancelledError:
            raise
        except Exception as exc:
            raise PipelineError(f"{step} failed: {exc}") from exc
        if code != 0:
            # The last lines nearly always name the cause.
            said = "\n".join(last_lines)
            if code in (-9, 137):  # the system stops the largest program
                raise PipelineError(f"{step} was stopped, most likely because memory ran out.")
            raise PipelineError(f"{step} failed with exit code {code}.\n{said}".strip())

    def _stream(self, command, step, cwd, env, on_line, last_lines) -> int:
        job_id = current_job_id.get()
        self.check_cancelled()
        # Engines are other people's programs and must not learn the access key.
        env = {k: v for k, v in (env or os.environ).items() if k != "API_TOKEN"}
        process = subprocess.Popen(
            command,
            cwd=cwd,
            env=env,
            shell=isinstance(command, str),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            bufsize=1,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        with self._lock:
            if job_id:
                self._running[job_id] = process
            closed = self._closed
        if closed:  # the server stopped while the program was starting
            terminate(process)

        step_logger = logging.getLogger(f"pipeline.{step.replace(' ', '_')}")
        # The real terminal keeps the raw output, with colours and live bars.
        terminal = sys.__stdout__
        if terminal is not None and hasattr(terminal, "reconfigure"):
            terminal.reconfigure(encoding="utf-8", errors="replace")
        last_progress = 0.0
        assert process.stdout is not None
        try:
            for raw in process.stdout:
                self.check_cancelled()
                lines = [
                    line
                    for part in raw.replace("\r", "\n").split("\n")
                    if (line := _ANSI_RE.sub("", part).strip())
                ]
                last_lines.extend(lines)
                handled = [on_line(line) for line in lines] if on_line else []
                if any(handled):
                    continue
                if terminal is not None:
                    try:
                        terminal.write(raw)
                        terminal.flush()
                    except (OSError, ValueError):
                        terminal = None  # closed: training goes on without it
                for line in lines:
                    if "━" in line or "it/s" in line:
                        if time.monotonic() - last_progress < _PROGRESS_LOG_SECONDS:
                            continue
                        last_progress = time.monotonic()
                    step_logger.info(line)
        except JobCancelledError:
            terminate(process)
            raise
        finally:
            code = process.wait()
            with self._lock:
                if job_id and self._running.get(job_id) is process:
                    del self._running[job_id]
        if code != 0:
            self.check_cancelled()
        return code
