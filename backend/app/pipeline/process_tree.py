"""Start a program so that it can be stopped together with everything it started.

Engines are often a shell script, ``conda run`` or ``torchrun`` around the real
trainer. Stopping only the first program leaves the trainer on the graphics card.

Linux and macOS: the program gets a session of its own, and all programs of that
session and their children are found again when it has to stop. A mark in their
environment tells those that left the session and lost their parent. Windows: a job object, which every child belongs to by itself.
"""

from __future__ import annotations

import logging
import os
import signal
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import NamedTuple

logger = logging.getLogger(__name__)

MARK = "SCENE_RECONSTRUCTOR_RUN"
GRACE_SECONDS = 5.0


class _Entry(NamedTuple):
    parent: int
    group: int
    marked: bool


class ProgramTree:
    """One started program with everything it starts."""

    def __init__(self, command, *, env: dict[str, str], **options) -> None:
        self._stopping = threading.Lock()
        self._mark = uuid.uuid4().hex
        env = {**env, MARK: self._mark}
        if sys.platform == "win32":
            self._job = _WindowsJob()
            self.process = self._job.start(command, env=env, **options)
        else:
            self.process = subprocess.Popen(command, env=env, start_new_session=True, **options)

    def stop(self) -> None:
        """Ask all of them to end, and end those that are still there after some seconds.

        Also works when the first program is already gone. Returns when all have ended.
        """
        with self._stopping:  # a second caller waits until the first one is done
            if sys.platform == "win32":
                self._job.stop()
                self.process.wait()
            else:
                self._stop_session()

    def release(self) -> None:
        """Forget the program. What it left running on purpose goes on."""
        if sys.platform == "win32":
            with self._stopping:
                self._job.close()

    def _stop_session(self) -> None:
        seen: dict[int, int] = {}  # by their group, so that a number used again is not taken for it
        for number, patience in ((signal.SIGTERM, GRACE_SECONDS), (signal.SIGKILL, 2.0)):
            until = time.monotonic() + patience
            asked: set[int] = set()
            while alive := self._members(seen):
                seen.update(alive)
                # Also those that were started while the others were ending.
                for pid in alive.keys() - asked:
                    try:
                        os.kill(pid, number)
                    except OSError:
                        pass  # gone in the meantime
                asked |= alive.keys()
                if time.monotonic() > until:
                    break
                time.sleep(0.05)
            else:
                return
        logger.warning("These programs could not be stopped: %s", sorted(alive))

    def _members(self, seen: dict[int, int]) -> dict[int, int]:
        """The running programs of this tree, with their groups."""
        self.process.poll()  # or it stays in the list after it ended
        running = _running_programs(self._mark)
        children: dict[int, list[int]] = {}
        for pid, entry in running.items():
            children.setdefault(entry.parent, []).append(pid)
        first = self.process.pid
        waiting = [
            pid
            for pid, entry in running.items()
            if entry.group == first or entry.marked or seen.get(pid) == entry.group
        ]
        found: dict[int, int] = {}
        while waiting:
            pid = waiting.pop()
            if pid not in found and pid != os.getpid():
                found[pid] = running[pid].group
                waiting += children.get(pid, ())
        return found


def _running_programs(mark: str) -> dict[int, _Entry]:
    if not sys.platform.startswith("linux"):
        return _from_ps(mark)
    wanted = f"{MARK}={mark}".encode()
    found = {}
    for folder in Path("/proc").iterdir():
        if not folder.name.isdecimal():
            continue
        try:
            # The name is in brackets and can hold anything, also brackets.
            state, parent, group = (
                (folder / "stat").read_bytes().rpartition(b")")[2].split()[:3]
            )
        except (OSError, ValueError):
            continue  # ended just now
        if state in b"ZX":  # ended, and only waits for its parent to notice
            continue
        try:
            marked = wanted in (folder / "environ").read_bytes().split(b"\0")
        except OSError:
            marked = False  # of somebody else
        found[int(folder.name)] = _Entry(int(parent), int(group), marked)
    return found


def _from_ps(mark: str) -> dict[int, _Entry]:
    """For macOS, which has no /proc."""
    try:
        lines = subprocess.run(
            # -E adds the environment to the command, as far as the system lets us see it.
            ["ps", "-axEww", "-o", "pid=,ppid=,pgid=,stat=,command="],
            capture_output=True, text=True, errors="replace", timeout=10,
        ).stdout.splitlines()
    except (OSError, subprocess.SubprocessError):
        logger.exception("The running programs could not be listed")
        return {}
    found = {}
    for line in lines:
        try:
            pid, parent, group, state = line.split(None, 4)[:4]
            entry = _Entry(int(parent), int(group), f"{MARK}={mark}" in line)
        except ValueError:
            continue  # a command with a line break goes on in the next line
        if not state.startswith("Z"):
            found[int(pid)] = entry
    return found


if sys.platform == "win32":  # pragma: no cover - tested on Windows in CI
    import ctypes
    from ctypes import wintypes

    _CREATE_SUSPENDED = 0x4
    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    _kernel32.CreateJobObjectW.restype = wintypes.HANDLE
    _kernel32.CreateJobObjectW.argtypes = (wintypes.LPVOID, wintypes.LPCWSTR)
    _kernel32.AssignProcessToJobObject.argtypes = (wintypes.HANDLE, wintypes.HANDLE)
    _kernel32.TerminateJobObject.argtypes = (wintypes.HANDLE, wintypes.UINT)
    _kernel32.CloseHandle.argtypes = (wintypes.HANDLE,)
    _ntdll = ctypes.WinDLL("ntdll")
    _ntdll.NtResumeProcess.argtypes = (wintypes.HANDLE,)
    _ntdll.NtResumeProcess.restype = ctypes.c_long

    class _WindowsJob:
        """Every program started inside a job object belongs to it, whoever its parent is."""

        def __init__(self) -> None:
            self._handle = _kernel32.CreateJobObjectW(None, None)
            if not self._handle:
                raise ctypes.WinError(ctypes.get_last_error())

        def start(self, command, **options) -> subprocess.Popen:
            # It waits until it is in the job, or it could start others before that.
            process = subprocess.Popen(command, creationflags=_CREATE_SUSPENDED, **options)
            handle = int(process._handle)
            if not _kernel32.AssignProcessToJobObject(self._handle, handle):
                error = ctypes.WinError(ctypes.get_last_error())
            elif _ntdll.NtResumeProcess(handle) < 0:
                error = OSError("The program could not be started.")
            else:
                return process
            process.kill()
            process.wait()
            self.close()
            raise error

        def stop(self) -> None:
            if self._handle:
                _kernel32.TerminateJobObject(self._handle, 1)

        def close(self) -> None:
            if self._handle:
                _kernel32.CloseHandle(self._handle)
                self._handle = None
