"""Look for engines again while the server works."""

import asyncio
import shutil
import subprocess
import sys
import threading
from dataclasses import replace
from pathlib import Path

import pytest
import synthetic
from conftest import TOKEN
from PIL import Image
from test_custom_engines import BASE, TRAIN, add

from app.domain.engine import JobOptions
from app.domain.errors import PipelineError
from app.pipeline import toolchain
from app.pipeline.builder import Builder

PHOTO_ENGINE = '''id = "copier"
name = "Copier"
kind = "photo"
command = ["{python}", "-c", "import shutil, sys; shutil.copy(*sys.argv[1:])", "{photo}", "{output}/a.glb"]
result = "a.glb"
license = "MIT"
homepage = "https://example.com"
'''


@pytest.fixture
def toolbox(container, tmp_path, monkeypatch):
    """The toolbox of the running app, on a computer with COLMAP and no engine."""
    monkeypatch.setattr(toolchain, "detect_device", lambda *_: "cpu")
    monkeypatch.setattr(toolchain, "find_colmap", lambda _: sys.executable)
    monkeypatch.setattr(toolchain, "help_text", lambda _: "")
    monkeypatch.setattr(toolchain, "find_brush", lambda: None)
    monkeypatch.setenv("PYTHONPATH", str(Path(__file__).parent))
    box = container.toolbox
    box.pipeline_dir, box.engines_dir = tmp_path / "ai", tmp_path / "engines"
    box.detect()
    return box


def shown(health: dict) -> dict:
    groups = health["engines"]
    return {e["id"]: e for e in (*groups["trainers"], *groups["object_engines"])}


def test_an_engine_appears_after_checking_again(local, toolbox):
    assert "copier" not in shown(local.get("/health").json())
    assert local.get("/health").json()["inference_ready"] is False
    add(toolbox.engines_dir, "copier", PHOTO_ENGINE)
    add(toolbox.engines_dir, "broken", BASE.replace('license = "MIT"\n', ""))
    reply = local.post("/api/engines/refresh")
    assert reply.status_code == 200 and reply.json() == local.get("/health").json()
    health = reply.json()
    assert health["inference_ready"] is True and shown(health)["copier"]["available"]
    assert [i for i, e in shown(health).items() if e["custom"]] == ["copier"]
    assert not any(e["custom"] for e in health["engines"]["camera_methods"])
    assert health["engine_folder"] == str(toolbox.engines_dir)
    assert health["engine_problems"] == [{"folder": "broken", "problem": "license is missing"}]

    shutil.rmtree(toolbox.engines_dir)
    health = local.post("/api/engines/refresh").json()
    assert "copier" not in shown(health) and health["engine_problems"] == []


def test_visitors_learn_nothing_about_the_folder(remote, configure, toolbox):
    add(toolbox.engines_dir, "copier", PHOTO_ENGINE)
    add(toolbox.engines_dir, "secret-project", "broken")
    toolbox.detect()
    reply = remote.get("/health")
    assert shown(reply.json())["copier"]["custom"] is True
    assert (reply.json()["engine_folder"], reply.json()["engine_problems"]) == (None, [])
    assert str(toolbox.engines_dir) not in reply.text and "secret-project" not in reply.text
    configure(api_token=TOKEN)
    headers = {"Authorization": f"Bearer {TOKEN}"}
    assert remote.get("/health", headers=headers).json()["engine_folder"]
    assert remote.post("/api/engines/refresh", headers=headers).status_code == 200


def test_checking_again_waits_for_the_first_check(local, toolbox):
    toolbox.detecting = True
    reply = local.post("/api/engines/refresh")
    assert (reply.status_code, "still starting" in reply.json()["detail"]) == (503, True)


def test_the_old_engines_stay_until_the_new_ones_are_complete(local, toolbox, monkeypatch, photo):
    """A job may start at any moment, also in the middle of a check."""
    add(toolbox.engines_dir, "copier", PHOTO_ENGINE)
    toolbox.detect()
    before, begun, go_on = toolbox.current, threading.Event(), threading.Event()
    running, most = 0, 0

    def slow_probe(*_):
        nonlocal running, most
        running += 1
        most = max(most, running)
        begun.set()
        assert go_on.wait(10)
        running -= 1
        return "cpu"

    monkeypatch.setattr(toolchain, "detect_device", slow_probe)
    add(toolbox.engines_dir, "second", PHOTO_ENGINE.replace('"copier"', '"second"'))
    checks = [threading.Thread(target=local.post, args=["/api/engines/refresh"]) for _ in range(3)]
    for check in checks:
        check.start()
    assert begun.wait(10)
    assert toolbox.current is before
    container = local.app.state.container
    container.jobs.start = lambda _: None
    files = [("files", ("a.jpg", photo(), "image/jpeg"))]
    assert local.post("/api/upload", files=files, data={"trainer": "copier"}).status_code == 200
    assert local.post("/api/upload", files=files, data={"trainer": "second"}).status_code == 400
    go_on.set()
    for check in checks:
        check.join(10)
    assert most == 1  # one check at a time
    assert local.post("/api/upload", files=files, data={"trainer": "second"}).status_code == 200


def test_a_running_job_keeps_the_engine_it_started_with(toolbox, tmp_path, monkeypatch):
    add(toolbox.engines_dir, text=BASE + '[env]\nMODE = "fast"\n', train=TRAIN)
    toolbox.detect()
    monkeypatch.setattr(
        "app.pipeline.builder.splat_to_glb", lambda ply, target, *_: target.write_bytes(b"glTF")
    )

    class SolverDuringRefresh:
        async def solve(self, dataset, method):
            (toolbox.engines_dir / "mine" / "engine.toml").write_text("half an edit")
            toolbox.detect()
            synthetic.write_dataset(dataset)
            return method

    toolbox.current = replace(toolbox.current, solver=SolverDuringRefresh)
    Image.new("RGB", (32, 24)).save(tmp_path / "a.jpg")
    build = Builder(toolbox).build
    options = JobOptions(engine="mine", iterations=7000)
    asyncio.run(build([tmp_path / "a.jpg"], tmp_path / "job", options, lambda *_: None))
    assert (tmp_path / "job" / "artifacts" / "scene.ply").exists()
    assert list(toolbox.current.engine_problems) == ["mine"]

    # The next one stops at once, before it looks for the cameras.
    with pytest.raises(PipelineError, match='no engine "mine"'):
        asyncio.run(build([tmp_path / "a.jpg"], tmp_path / "next", options, lambda *_: None))
    assert not (tmp_path / "next" / "workspace").exists()


def test_a_failed_check_changes_nothing(toolbox, monkeypatch):
    before = toolbox.current
    monkeypatch.setattr("app.pipeline.custom.find_engines", lambda _: 1 / 0)
    with pytest.raises(ZeroDivisionError):
        toolbox.detect()
    assert toolbox.current is before


PAGING = "OSError: [WinError 1455] The paging file is too small for this operation to complete"


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        ("import time; time.sleep(9)", "cuda:0"),
        (f"import sys; sys.exit({PAGING!r})", "cuda:0"),
        ("print('unexpected')", "cuda:0"),
        ("print('0|')", "cpu"),  # only this says that there is no card
    ],
)
def test_no_answer_does_not_mean_no_graphics_card(program, tmp_path, monkeypatch, code, expected):
    """A training can leave too little time or memory for the check."""
    run = subprocess.run
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: run(*a, **{**k, "timeout": 2}))
    python = Path(program(tmp_path, "python", code))
    assert toolchain.detect_device(python, "cuda:0") == expected
    assert toolchain.detect_device(python) == "cpu"
    assert toolchain.detect_device(tmp_path / "removed", "cuda:0") == "cpu"


def test_programs_that_do_not_answer_keep_their_options(container, tmp_path, monkeypatch, program):
    help_of = {
        "colmap": "print('--AlikedExtraction.max_num_features')",
        "brush": "print('--total-train-iters <N>')",
    }

    def install(folder="bin", **programs):
        for name, code in {**help_of, **programs}.items():
            path = program(tmp_path / folder, name, code)
            if name == "brush":
                monkeypatch.setenv("BRUSH_PATH", path)
            else:
                monkeypatch.setattr(toolchain, "find_colmap", lambda _, path=path: path)

    def ready():
        box.detect()
        choices = [*box.current.trainers, *box.current.camera_methods]
        return [choice.id for choice in choices if choice.available]

    monkeypatch.setattr(toolchain, "detect_device", lambda *_: "cpu")
    box = container.toolbox
    box.pipeline_dir, box.engines_dir = tmp_path / "ai", tmp_path / "engines"
    install()
    assert ready() == ["brush", "sift", "aliked_lightglue"]
    broken = f"import sys; sys.exit({PAGING!r})"
    install(colmap=broken, brush=broken)
    assert ready() == ["brush", "sift", "aliked_lightglue"]
    old_version = "print('--something-else')"
    install(colmap=old_version, brush=old_version)
    assert ready() == ["sift"]
    install()
    ready()
    install("another", colmap=broken, brush=broken)  # nothing is known about these
    assert ready() == ["sift"]


def test_a_waiting_job_survives_a_check_during_a_training(
    local, container, tmp_path, monkeypatch, program, photo
):
    """The check runs out of memory, but the card is free again when the job has its turn."""
    ai, busy = tmp_path / "ai", tmp_path / "busy"
    program(ai / "3dgrut" / ".venv" / "bin", "python",
            f"import pathlib, sys\nif pathlib.Path({str(busy)!r}).exists(): sys.exit({PAGING!r})\n"
            "print('1|Some card')")
    (ai / "3dgrut" / "train.py").touch()
    monkeypatch.setattr(toolchain, "find_colmap", lambda _: sys.executable)
    monkeypatch.setattr(toolchain, "help_text", lambda _: "")
    monkeypatch.setattr(toolchain, "find_brush", lambda: None)
    box = container.toolbox
    box.pipeline_dir, box.engines_dir = ai, tmp_path / "engines"
    box.detect()
    container.jobs.start = lambda _: None
    files = [("files", (f"{i}.jpg", photo(), "image/jpeg")) for i in range(3)]
    job_id = local.post("/api/upload", files=files, data={"trainer": "3dgut"}).json()["job_id"]
    busy.touch()
    health = local.post("/api/engines/refresh").json()
    assert (health["device"], shown(health)["3dgut"]["available"]) == ("cuda:0", True)
    assert box.current.trainer("3dgut")
    assert local.post(f"/api/jobs/{job_id}/rebuild").status_code == 200


def test_an_engine_of_the_other_kind_is_refused_at_once(toolbox, tmp_path):
    """An own engine can change its kind while a job for it waits."""
    add(toolbox.engines_dir, "copier", PHOTO_ENGINE)
    toolbox.detect()
    options = JobOptions(engine="copier", iterations=7000)
    Image.new("RGB", (32, 24)).save(tmp_path / "a.jpg")
    build = Builder(toolbox).build
    with pytest.raises(PipelineError, match='no engine "copier"'):
        asyncio.run(build([tmp_path / "a.jpg"], tmp_path / "job", options, lambda *_: None))
    assert not (tmp_path / "job" / "workspace").exists()
    add(toolbox.engines_dir)
    toolbox.detect()
    with pytest.raises(PipelineError, match='no engine "mine"'):
        toolbox.current.model_builder("mine")
