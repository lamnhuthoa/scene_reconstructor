"""Start/stop a 3DGRUT viser GUI sidecar for an existing job checkpoint.

Upstream ``threedgrut`` hard-codes the viser port to 8080 (see
``threedgrut/utils/viser_gui_util.py``), so only one viser process can run at
a time per machine. This manager enforces that invariant, tracking a single
optional subprocess and tearing it down cleanly when a new session starts.
"""

from __future__ import annotations

import logging
import os
import socket
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

logger = logging.getLogger(__name__)


@dataclass
class ViserSession:
    job_id: str
    port: int
    pid: int
    started_at: float
    status: str  # "starting" | "running" | "exited" | "failed"
    error: Optional[str] = None


class ViserManager:
    """Owns at most one live viser subprocess at a time."""

    def __init__(self, outputs_dir: Path, port: int = 8080) -> None:
        self._outputs_dir = outputs_dir
        self.port = port
        self._lock = threading.Lock()
        self._proc: Optional[subprocess.Popen] = None
        self._session: Optional[ViserSession] = None
        self._monitor_thread: Optional[threading.Thread] = None
        self._current_log_path: Optional[Path] = None

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def status(self) -> Optional[dict]:
        with self._lock:
            if self._session is None:
                return None
            self._refresh_locked()
            s = self._session
            return {
                "job_id": s.job_id,
                "port": s.port,
                "pid": s.pid,
                "status": s.status,
                "started_at": s.started_at,
                "error": s.error,
                "listening": self._is_port_listening(s.port) if s.status in ("starting", "running") else False,
            }

    def start(
        self,
        job_id: str,
        command: list[str] | str,
        cwd: Path,
        env: dict[str, str],
        shell: bool,
    ) -> dict:
        """Spawn a new viser session. Tears down any existing one first."""
        with self._lock:
            self._stop_locked(reason="replaced by a new session")

            # Wait for port :8080 to actually release. ``taskkill /F /T`` is
            # synchronous on the parent pid but the kernel can hold the bound
            # socket in TIME_WAIT for several seconds. If we spawn the new
            # viser before the port is free it silently fails to bind --
            # ``_is_port_listening`` then sees the OLD viser (still tearing
            # down) and our health check incorrectly reports the new session
            # as live. Result: the iframe shows the previous job's scene.
            self._wait_for_port_free(timeout_s=10.0)

            logger.info("Starting viser GUI for job %s on port %d", job_id, self.port)
            log_file = self._log_path(job_id)
            self._current_log_path = log_file
            log_handle = open(log_file, "ab")

            try:
                proc = subprocess.Popen(
                    command,
                    cwd=str(cwd),
                    env=env,
                    shell=shell,
                    stdout=log_handle,
                    stderr=subprocess.STDOUT,
                    # On Windows create a new process group so we can kill the
                    # whole tree cleanly.
                    creationflags=(
                        subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
                    ),
                )
            except Exception as exc:
                log_handle.close()
                logger.exception("Failed to start viser subprocess")
                self._session = ViserSession(
                    job_id=job_id,
                    port=self.port,
                    pid=-1,
                    started_at=time.time(),
                    status="failed",
                    error=str(exc),
                )
                return self._public_payload()

            self._proc = proc
            self._session = ViserSession(
                job_id=job_id,
                port=self.port,
                pid=proc.pid,
                started_at=time.time(),
                status="starting",
            )

            # Monitor thread: flip status to "running" once the port is up,
            # and to "exited" / "failed" if the subprocess dies.
            self._monitor_thread = threading.Thread(
                target=self._monitor,
                args=(proc, log_handle, job_id),
                daemon=True,
            )
            self._monitor_thread.start()

            return self._public_payload()

    def stop(self, job_id: Optional[str] = None) -> bool:
        """Stop viser; with ``job_id`` only if it shows that job."""
        with self._lock:
            if job_id and (self._session is None or self._session.job_id != job_id):
                return False
            return self._stop_locked(reason="stop requested")

    def tail_log(self, lines: int = 200) -> str:
        """Return the last ``lines`` lines of the current viser log, or ''."""
        with self._lock:
            log_path = self._current_log_path
        if log_path is None or not log_path.exists():
            return ""
        try:
            # Read at most 256 KiB from the tail of the file - enough for a
            # couple hundred lines without paging in massive logs.
            size = log_path.stat().st_size
            read_bytes = min(size, 256 * 1024)
            with open(log_path, "rb") as fh:
                fh.seek(size - read_bytes)
                tail = fh.read().decode("utf-8", errors="replace")
        except OSError as exc:
            logger.warning("Failed to read viser log %s: %s", log_path, exc)
            return ""
        return "\n".join(tail.splitlines()[-lines:])

    # ------------------------------------------------------------------
    # Internals
    # ------------------------------------------------------------------

    def _stop_locked(self, reason: str) -> bool:
        proc = self._proc
        if proc is None:
            return False

        logger.info("Stopping viser subprocess %d (%s)", proc.pid, reason)
        try:
            if os.name == "nt":
                # CTRL_BREAK won't kill the whole tree reliably; taskkill does.
                subprocess.run(
                    ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                    check=False,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            else:
                proc.terminate()
        except Exception as exc:  # noqa: BLE001
            logger.warning("Failed to terminate viser subprocess: %s", exc)

        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=2)
        except Exception:  # noqa: BLE001
            pass

        self._proc = None
        if self._session is not None:
            self._session.status = "exited"
        return True

    def _refresh_locked(self) -> None:
        """Refresh session status based on current subprocess state."""
        proc = self._proc
        session = self._session
        if proc is None or session is None:
            return

        rc = proc.poll()
        if rc is not None and session.status not in ("exited", "failed"):
            session.status = "exited" if rc == 0 else "failed"
            if session.error is None and rc != 0:
                session.error = f"viser process exited with code {rc}"
            self._proc = None
        elif session.status == "starting" and self._is_port_listening(session.port):
            session.status = "running"

    def _monitor(
        self,
        proc: subprocess.Popen,
        log_handle,
        job_id: str,
    ) -> None:
        try:
            rc = proc.wait()
        finally:
            try:
                log_handle.close()
            except Exception:  # noqa: BLE001
                pass
        with self._lock:
            if self._session and self._session.job_id == job_id:
                self._session.status = "exited" if rc == 0 else "failed"
                if rc != 0 and self._session.error is None:
                    self._session.error = (
                        f"viser process for job {job_id} exited with code {rc}. "
                        "See server logs for details."
                    )
                self._proc = None
        logger.info("Viser subprocess for job %s exited with code %s", job_id, rc)

    def _is_port_listening(self, port: int) -> bool:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                return True
        except OSError:
            return False

    def _wait_for_port_free(self, timeout_s: float) -> bool:
        """Block until port ``self.port`` is no longer accepting connections.

        Returns True if the port freed within the timeout, False otherwise.
        Logs a warning either way -- we don't fail hard because the new
        spawn may still race a healthy bind even if the old one lingers.
        """
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            if not self._is_port_listening(self.port):
                return True
            time.sleep(0.25)
        logger.warning(
            "Port %d still listening after %.1fs; spawning new viser anyway. "
            "If you see the previous job's scene, click 'Reload iframe'.",
            self.port,
            timeout_s,
        )
        return False

    def _log_path(self, job_id: str) -> Path:
        self._outputs_dir.joinpath(job_id).mkdir(parents=True, exist_ok=True)
        return self._outputs_dir / job_id / "viser.log"

    def _public_payload(self) -> dict:
        s = self._session
        if s is None:
            return {}
        return {
            "job_id": s.job_id,
            "port": s.port,
            "pid": s.pid,
            "status": s.status,
            "started_at": s.started_at,
            "error": s.error,
            "listening": self._is_port_listening(s.port) if s.status in ("starting", "running") else False,
        }

