# ruff: noqa: E402
import asyncio
import io
import os
import sys
import tempfile
import threading
from dataclasses import replace
from pathlib import Path

# app.main builds the real app when imported, so point it somewhere safe.
os.environ["OUTPUTS_DIR"] = tempfile.mkdtemp(prefix="scene-tests-")
for name in ("API_TOKEN", "ALLOWED_ORIGINS"):
    os.environ.pop(name, None)

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.container import Container
from app.core.config import Settings
from app.domain.device import Device
from app.domain.engine import Engine
from app.main import create_app
from app.pipeline import devices
from app.pipeline.builder import BuildResult
from app.pipeline.photo_guard import PhotoGuard

TOKEN = "test-token-with-enough-length"


class RecordingBuilder:
    """Stands in for the pipeline and remembers what it was asked to do."""

    def __init__(self):
        self.jobs = []

    async def build(self, photos, job_dir, options, report):
        self.jobs.append((photos, options))
        (job_dir / "artifacts").mkdir()
        (job_dir / "artifacts" / "scene.ply").write_bytes(b"ply")
        return BuildResult("cuda:0", "gaussian_ply", options.camera_method, len(photos))


class StrictAboutRed(PhotoGuard):
    """Refuses red photos, so that no test needs the model or a real picture."""

    def prepare(self) -> None:
        pass

    def refuses(self, photo) -> bool:
        photo.seek(0)
        return Image.open(photo).convert("RGB").getpixel((0, 0))[0] > 200


@pytest.fixture(autouse=True)
def no_graphics_card(monkeypatch):
    """The tests see the same computer everywhere. Those about cards add their own."""
    monkeypatch.setattr(devices, "find_devices", lambda known=(): (Device("cpu", "Test CPU", cores=4),))
    monkeypatch.setattr(devices, "_has_software_vulkan", lambda: True)


@pytest.fixture
def outputs(tmp_path):
    root = tmp_path / "project" / "outputs"
    root.mkdir(parents=True)
    return root


@pytest.fixture
def container(outputs):
    built = Container.build(Settings(outputs_dir=outputs))
    built.guard = StrictAboutRed()
    return built


@pytest.fixture
def configure(container):
    """Change settings of the running app."""

    def apply(**changes):
        settings = replace(container.settings, **changes)
        container.settings = settings
        container.jobs._settings = settings
        container.drafts._settings = settings

    return apply


@pytest.fixture
def jobs_run_at_once(container):
    """An upload answers only after its job is done, so tests need not wait."""

    def start(job_id):
        worker = threading.Thread(target=lambda: asyncio.run(container.jobs.run(job_id)))
        worker.start()
        worker.join()

    container.jobs.start = start


@pytest.fixture
def offer(container):
    """Change what the computer can do, as a check of it would."""

    def apply(**found):
        container.toolbox.detecting = False
        container.toolbox.current = replace(container.toolbox.current, **found)

    return apply


@pytest.fixture
def ready(container, jobs_run_at_once, offer):
    """Pretend that some engines work, and record the jobs they get."""
    offer(
        trainers=[Engine("3dgut"), Engine("brush", "missing")],
        camera_methods=[Engine("sift"), Engine("aliked_lightglue")],
        photo_models=[Engine("triposr"), Engine("triposg", "missing")],
    )
    container.jobs._builder = RecordingBuilder()
    return container.jobs._builder.jobs


@pytest.fixture
def local(container):
    return TestClient(
        create_app(container), base_url="http://localhost:8002", client=("127.0.0.1", 5000)
    )


@pytest.fixture
def remote(container):
    return TestClient(
        create_app(container), base_url="https://api.example.com", client=("203.0.113.9", 5000)
    )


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


@pytest.fixture
def program():
    """Write a small Python program that can be started like any other."""

    def make(folder: Path, name: str, code: str) -> str:
        folder.mkdir(parents=True, exist_ok=True)
        script = folder / f"{name}_program.py"
        script.write_text(code)
        launcher = folder / name
        launcher.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{script}" "$@"\n')
        launcher.chmod(0o755)
        return str(launcher)

    return make
