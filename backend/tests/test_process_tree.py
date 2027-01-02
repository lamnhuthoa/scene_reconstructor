"""Cancelling must reach the real trainer behind a script. Also runs on Windows and macOS in CI."""

import asyncio
import signal
import sys
import threading
import time

import pytest

from app.core.logs import current_job_id
from app.domain.errors import JobCancelledError, PipelineError, ProgramFailedError
from app.main import _close_on_signal
from app.pipeline import process_tree
from app.pipeline.process import ProcessRunner

# It never prints. A program that does would end by itself, because nobody reads it any more.
WORKER = """
import os, signal, sys, time
if "stubborn" in sys.argv:
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
for _ in range(600):
    if not os.path.exists(sys.argv[0]):
        break  # the test is over
    with open(sys.argv[1], "a") as beats:
        beats.write(".")
    time.sleep(0.1)
"""
WRAPPER = """
import subprocess, sys
how, *command = sys.argv[1:]
options = {"start_new_session": True} if "session" in how else {}
if "quiet" in how:
    options |= {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
child = subprocess.Popen([sys.executable, *command], **options)
if "wait" in how:
    child.wait()
import os, time
while not os.path.exists(command[1]):
    time.sleep(0.01)
sys.exit(3 if "fail" in how else 0)
"""


@pytest.fixture
def wrapped(tmp_path):
    """The command of a wrapper around a worker that lives for a minute."""
    (tmp_path / "worker.py").write_text(WORKER)
    (tmp_path / "wrapper.py").write_text(WRAPPER)
    beats = tmp_path / "beats"

    def command(how, *words):
        return [sys.executable, str(tmp_path / "wrapper.py"), how, str(tmp_path / "worker.py"), str(beats), *words]

    command.beats = beats
    yield command
    (tmp_path / "worker.py").unlink()


def lives(beats) -> bool:
    before = beats.stat().st_size
    time.sleep(0.5)
    return beats.stat().st_size > before


def stop_when_it_works(beats, stop, *args):
    def wait():
        until = time.monotonic() + 20
        while not beats.exists() and time.monotonic() < until:
            time.sleep(0.02)
        time.sleep(0.2)
        stop(*args)

    threading.Thread(target=wait).start()


HOWS = ["wait", "leave"] if sys.platform == "win32" else ["wait", "leave", "wait session", "leave session"]


@pytest.mark.parametrize("how", HOWS)
@pytest.mark.parametrize("end", ["cancel", "close"])
def test_stops_what_a_wrapper_started(wrapped, how, end):
    """Also when the wrapper is gone already, or started it in a session of its own."""
    runner = ProcessRunner()
    current_job_id.set("job")
    stop, args, error = (
        (runner.cancel, ["job"], JobCancelledError) if end == "cancel" else (runner.close, [], PipelineError)
    )
    stop_when_it_works(wrapped.beats, stop, *args)
    started = time.monotonic()
    with pytest.raises(error):
        asyncio.run(runner.run(wrapped(how), "training"))
    assert time.monotonic() - started < 20
    assert not lives(wrapped.beats)
    assert not runner._running


@pytest.mark.skipif(sys.platform == "win32", reason="Windows programs are not asked first")
def test_ends_what_does_not_listen(wrapped, monkeypatch):
    monkeypatch.setattr(process_tree, "GRACE_SECONDS", 0.5)
    runner = ProcessRunner()
    current_job_id.set("job")
    stop_when_it_works(wrapped.beats, runner.cancel, "job")
    with pytest.raises(JobCancelledError):
        asyncio.run(runner.run(wrapped("wait session", "stubborn"), "training"))
    assert not lives(wrapped.beats)


def test_stops_what_a_shell_started(wrapped):
    runner = ProcessRunner()
    current_job_id.set("job")
    stop_when_it_works(wrapped.beats, runner.cancel, "job")
    command = " ".join(f'"{part}"' for part in wrapped("wait"))
    # With a second command the shell stays, instead of becoming the program.
    with pytest.raises(JobCancelledError):
        asyncio.run(runner.run(f"{command} && echo done", "training"))
    assert not lives(wrapped.beats)


def test_a_failed_program_leaves_nothing_behind(wrapped):
    with pytest.raises(ProgramFailedError, match="exit code 3"):
        asyncio.run(ProcessRunner().run(wrapped("leave fail"), "training"))
    assert not lives(wrapped.beats)


def test_a_program_may_leave_others_running_when_it_succeeds(wrapped):
    """For example a page that shows the training."""
    asyncio.run(ProcessRunner().run(wrapped("leave quiet"), "training"))
    assert lives(wrapped.beats)
    tree = process_tree.ProgramTree([sys.executable, "-c", ""], env={})
    tree.stop()  # stops only its own
    assert lives(wrapped.beats)


def test_waits_for_programs_that_still_write(tmp_path):
    """A script may start the trainer in the background and end at once."""
    lines = []
    child = "import time; time.sleep(1); print('trained')"
    parent = f"import subprocess, sys; subprocess.Popen([sys.executable, '-c', {child!r}])"
    asyncio.run(ProcessRunner().run([sys.executable, "-c", parent], "x", on_line=lambda line: lines.append(line)))
    assert lines == ["trained"]


def test_many_lines_arrive_in_order():
    lines = []
    code = "print(*range(30000), sep='\\n')"
    asyncio.run(ProcessRunner().run([sys.executable, "-c", code], "x", on_line=lambda line: lines.append(line) or True))
    assert lines == [str(number) for number in range(30000)]


@pytest.mark.skipif(not hasattr(signal, "SIGHUP"), reason="Windows has no such signal")
def test_programs_stop_when_the_terminal_closes():
    runner, ended = ProcessRunner(), threading.Event()
    numbers = (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)
    before = {number: signal.getsignal(number) for number in numbers}
    signal.signal(signal.SIGHUP, signal.SIG_DFL)
    signal.signal(signal.SIGTERM, lambda *_: ended.set())
    try:
        _close_on_signal(runner)
        signal.raise_signal(signal.SIGHUP)
        assert ended.wait(5)  # the server was asked to end as usual
    finally:
        for number, handler in before.items():
            signal.signal(number, handler)
    until = time.monotonic() + 5
    while not runner._closed and time.monotonic() < until:
        time.sleep(0.01)
    assert runner._closed
