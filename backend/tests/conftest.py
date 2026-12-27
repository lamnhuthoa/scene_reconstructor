# ruff: noqa: E402
import io
import os
import tempfile

# Settings are read at import time, so point them somewhere safe first.
os.environ["OUTPUTS_DIR"] = tempfile.mkdtemp(prefix="scene-tests-")
os.environ["AUTO_CLONE_PIPELINE"] = "false"
for name in ("API_TOKEN", "ALLOWED_ORIGINS"):
    os.environ.pop(name, None)

import pytest
from dataclasses import replace
from fastapi.testclient import TestClient
from PIL import Image

from app import security
from app.main import app
from app.routes import jobs
from app.services import upload_service
from app.services.engines import Engine

TOKEN = "test-token-with-enough-length"


@pytest.fixture
def outputs(tmp_path, monkeypatch):
    root = tmp_path / "project" / "outputs"
    root.mkdir(parents=True)
    monkeypatch.setattr(jobs, "OUTPUTS_DIR", root)
    monkeypatch.setattr(jobs, "job_manager", jobs.JobManager(root))
    return root


@pytest.fixture
def configure(monkeypatch):
    def apply(**changes):
        for module in (security, jobs, upload_service):
            monkeypatch.setattr(module, "settings", replace(module.settings, **changes))

    return apply


@pytest.fixture
def ready(monkeypatch):
    """Pretend the GPU runtime works, and record the jobs it is given."""
    started = []

    async def fake_process(job_id, image_paths, iterations=None, camera_method=None, trainer=None):
        started.append((job_id, image_paths, iterations, camera_method, trainer))

    monkeypatch.setattr(jobs.inference_service, "_initialized", True)
    monkeypatch.setattr(jobs.inference_service, "_trainers", [Engine("3dgrt"), Engine("3dgut"), Engine("brush", "missing")])
    monkeypatch.setattr(jobs.inference_service, "_camera_methods", [Engine("sift"), Engine("aliked_lightglue"), Engine("sift_global", "missing")])
    monkeypatch.setattr(jobs.inference_service, "_object_engines", [Engine("triposr"), Engine("triposg", "missing")])
    monkeypatch.setattr(jobs, "process_job", fake_process)
    return started


@pytest.fixture
def local(outputs):
    return TestClient(app, base_url="http://localhost:8002", client=("127.0.0.1", 5000))


@pytest.fixture
def remote(outputs):
    return TestClient(app, base_url="https://api.example.com", client=("203.0.113.9", 5000))


@pytest.fixture
def photo():
    def make(fmt="JPEG", size=(32, 24), **options):
        buffer = io.BytesIO()
        Image.new("RGB", size, (40, 120, 90)).save(buffer, fmt, **options)
        return buffer.getvalue()

    return make


@pytest.fixture
def finished_job(outputs):
    def make(job_id="scene-1"):
        folder = outputs / job_id
        (folder / "artifacts" / "renders").mkdir(parents=True)
        (folder / "uploads").mkdir()
        (folder / "artifacts" / "scene.ply").write_bytes(b"ply")
        (folder / "artifacts" / "renders" / "view_000.png").write_bytes(b"png")
        (folder / "uploads" / "view_000.jpg").write_bytes(b"private photo")
        (folder / "viser.log").write_text("private log")
        return folder

    return make
