"""Run external programs for a job: stream their output, allow cancelling."""

from __future__ import annotations

import asyncio
import logging
import os
import queue
import re
import subprocess
import sys
import threading
import time
from collections import deque
from pathlib import Path
from typing import IO, Callable, Optional, Sequence, Union

from ..core.logs import current_job_id
from ..domain.errors import JobCancelledError, PipelineError, ProgramFailedError
from .process_tree import ProgramTree

logger = logging.getLogger(__name__)

_ANSI_RE = re.compile(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])")
_PROGRESS_LOG_SECONDS = 2.0

Command = Union[Sequence[str], str]
# Gets each clean line; returns True when the line needs no logging.
LineHandler = Callable[[str], bool]


# A program that failed can leave others behind that keep its output open.
_LEFTOVER_SECONDS = 2.0


class _Output:
    """The lines of a program, read on the side.

    Reading waits until something is written, and a silent program would keep
    the job from noticing that it was cancelled.
    """

    def __init__(self, stream: IO[str]) -> None:
        self._lines: queue.Queue[Optional[str]] = queue.Queue(maxsize=10_000)
        self._unwanted = threading.Event()
        threading.Thread(target=self._read, args=(stream,), daemon=True).start()

    def _read(self, stream: IO[str]) -> None:
        try:
            with stream:
                for line in stream:
                    self._put(line)
        except (OSError, ValueError):
            logger.exception("The output of a program could not be read")
        finally:
            self._put(None)

    def _put(self, line: Optional[str]) -> None:
        while not self._unwanted.is_set():
            try:
                return self._lines.put(line, timeout=1)
            except queue.Full:
                continue

    def next(self, timeout: float) -> Optional[str]:
        """The next line, or ``None`` at the end. ``queue.Empty`` when there is none yet."""
        return self._lines.get(timeout=timeout)

    def close(self) -> None:
        self._unwanted.set()


class ProcessRunner:
    """Owns the running program of each job."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cancelled: set[str] = set()
        self._running: dict[str, ProgramTree] = {}
        self._closed = False

    def cancel(self, job_id: str) -> None:
        """Stop the job's program now, with all it started, and refuse to start another one."""
        with self._lock:
            self._cancelled.add(job_id)
            program = self._running.get(job_id)
        if program is not None:
            program.stop()

    def close(self) -> None:
        """Stop every program, or they would keep the graphics card busy."""
        with self._lock:
            self._closed = True
            running = list(self._running.values())
        # All at once, because each of them may take some seconds.
        stopping = [threading.Thread(target=program.stop) for program in running]
        for thread in stopping:
            thread.start()
        for thread in stopping:
            thread.join()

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
            raise ProgramFailedError(step, code, said)

    def _stream(self, command, step, cwd, env, on_line, last_lines) -> int:
        job_id = current_job_id.get()
        self.check_cancelled()
        # Engines are other people's programs and must not learn the access key.
        env = {k: v for k, v in (env or os.environ).items() if k != "API_TOKEN"}
        program = ProgramTree(
            command,
            env=env,
            cwd=cwd,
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
                self._running[job_id] = program

        step_logger = logging.getLogger(f"pipeline.{step.replace(' ', '_')}")
        # The real terminal keeps the raw output, with colours and live bars.
        terminal = sys.__stdout__
        if terminal is not None and hasattr(terminal, "reconfigure"):
            terminal.reconfigure(encoding="utf-8", errors="replace")
        last_progress = 0.0
        process = program.process
        assert process.stdout is not None
        output = _Output(process.stdout)
        failed_at = None
        try:
            while True:
                self.check_cancelled()
                try:
                    raw = output.next(0.25)
                except queue.Empty:
                    if process.poll():  # it failed, but something it started still runs
                        failed_at = failed_at or time.monotonic()
                        if time.monotonic() - failed_at > _LEFTOVER_SECONDS:
                            break
                    continue
                if raw is None:
                    break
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
            while (code := process.poll()) is None:  # it closed its output and goes on
                self.check_cancelled()
                time.sleep(0.05)
            # A script that has ended well says nothing about the trainer it left running.
            self.check_cancelled()
            if code != 0:
                program.stop()
            return code
        except BaseException:
            program.stop()
            raise
        finally:
            output.close()
            program.release()
            with self._lock:
                if job_id and self._running.get(job_id) is program:
                    del self._running[job_id]
