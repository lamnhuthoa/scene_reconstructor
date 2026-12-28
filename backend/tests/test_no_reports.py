"""The README promises that the app reports nothing. This keeps the libraries to it."""

import os
import socket
import subprocess
import sys
import threading
from pathlib import Path

import app

LOAD_AND_RUN = """
import app, sys, time, numpy
from onnxruntime import InferenceSession
session = InferenceSession(sys.argv[1], providers=["CPUExecutionProvider"])
session.run(None, {"x": numpy.zeros((1,), numpy.float32)})
time.sleep(12)  # it waits about ten seconds before it reports
"""


def field(number: int, value: "bytes | int") -> bytes:
    """One field of a protocol buffer, enough to write a tiny ONNX file by hand."""
    if isinstance(value, int):
        return bytes([number << 3, value])
    return bytes([number << 3 | 2, len(value)]) + value


def tiny_model() -> bytes:
    """y = Identity(x) for one number."""
    shape = field(1, field(1, 1))
    kind = field(1, field(1, 1) + field(2, shape))
    node = field(1, b"x") + field(2, b"y") + field(4, b"Identity")
    graph = (field(1, node) + field(2, b"g") + field(11, field(1, b"x") + field(2, kind))
             + field(12, field(1, b"y") + field(2, kind)))
    return field(1, 8) + field(7, graph) + field(8, field(2, 13))


def test_programs_inherit_the_settings():
    assert app.NO_REPORTS.items() <= os.environ.items()


def test_onnx_runtime_calls_nobody(tmp_path):
    """Every connection has to go through this proxy, which only counts them."""
    calls = []
    server = socket.create_server(("127.0.0.1", 0))

    def listen():
        while True:
            try:
                client, _ = server.accept()
            except OSError:
                return
            calls.append(client.recv(2000).split(b"\r\n")[0])
            client.close()

    threading.Thread(target=listen, daemon=True).start()
    (tmp_path / "model.onnx").write_bytes(tiny_model())
    proxy = f"http://127.0.0.1:{server.getsockname()[1]}"
    # On a build server it stays quiet by itself, which would hide a problem.
    hidden = {*app.NO_REPORTS, "CI", "GITHUB_ACTIONS", "TF_BUILD", "JENKINS_URL", "TRAVIS", "NO_PROXY", "no_proxy"}
    clean = {name: value for name, value in os.environ.items() if name not in hidden}
    subprocess.run(
        [sys.executable, "-c", LOAD_AND_RUN, str(tmp_path / "model.onnx")],
        cwd=Path(app.__file__).parents[1], check=True, timeout=60,
        env={**clean, "HTTPS_PROXY": proxy, "https_proxy": proxy, "HTTP_PROXY": proxy, "http_proxy": proxy},
    )
    server.close()
    assert calls == []
