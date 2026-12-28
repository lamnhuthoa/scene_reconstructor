"""Engines that people add as folders."""

import asyncio
import shutil
from pathlib import Path

import numpy as np
import pytest
import synthetic
import trimesh

from app.domain.errors import PipelineError
from app.pipeline import toolchain
from app.pipeline.builder import Builder
from app.pipeline.custom import CustomTrainer, find_engines, read_engine
from app.pipeline.ply import read_points, write_points
from app.pipeline.process import ProcessRunner
from app.pipeline.toolbox import Toolbox

EXAMPLES = Path(__file__).resolve().parents[2] / "engines" / "examples"
BASE = '''id = "mine"
name = "Mine"
kind = "scene"
command = ["{python}", "train.py", "{dataset}", "{output}", "{steps}"]
result = "out/scene.ply"
license = "MIT"
homepage = "https://example.com"
'''
TRAIN = '''
import os, pathlib, sys
import synthetic
data, out, steps = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3]
assert sorted(p.name for p in data.iterdir()) == ["images", "sparse"]
assert "API_TOKEN" not in os.environ and os.environ["MODE"] == "fast"
print(f"step: {steps} loss: 0.25")
(out / "out").mkdir()
synthetic.write_ply(out / "out" / "scene.ply")
'''


def add(root, name="mine", text=BASE, **files):
    folder = root / name
    folder.mkdir(parents=True)
    (folder / "engine.toml").write_text(text)
    for file, content in files.items():
        (folder / f"{file}.py").write_text(content)
    return folder


@pytest.fixture
def toolbox(tmp_path, monkeypatch):
    monkeypatch.setattr(toolchain, "detect_device", lambda *_: "cpu")
    monkeypatch.setattr(toolchain, "find_colmap", lambda _: None)
    monkeypatch.setenv("API_TOKEN", "a-secret-that-stays-here")
    monkeypatch.setenv("PYTHONPATH", str(Path(__file__).parent))
    return Toolbox(ProcessRunner(), tmp_path / "ai", tmp_path / "engines")


def test_a_scene_engine_trains(toolbox, tmp_path):
    add(toolbox.engines_dir, text=BASE + '[env]\nMODE = "fast"\n', train=TRAIN)
    toolbox.detect()
    choice = toolbox.current.trainers[-1]
    assert choice.id == "mine" and choice.reason.startswith("COLMAP")
    engine = find_engines(toolbox.engines_dir)[0][0]
    synthetic.write_dataset(tmp_path / "work" / "dataset")
    (tmp_path / "work" / "dataset" / "input").mkdir()
    trainer = CustomTrainer(engine, toolbox.runner)
    asyncio.run(trainer.train(tmp_path / "work" / "dataset", tmp_path / "model", 7000))
    assert len(read_points(tmp_path / "model" / "scene" / "export_last.ply")) == 7000
    assert "0.25" in (tmp_path / "model" / "loss_curve.json").read_text()


def test_the_example_photo_engine_works_through_the_api(
    local, jobs_run_at_once, container, toolbox, photo
):
    shutil.copytree(EXAMPLES / "relief", toolbox.engines_dir / "relief")
    toolbox.detect()
    container.toolbox = container.jobs._toolbox = toolbox
    container.jobs._builder = Builder(toolbox)
    shown = local.get("/health").json()["engines"]["object_engines"][-1]
    assert shown["id"] == "relief" and shown["available"] and shown["license"]
    reply = local.post(
        "/api/upload", files=[("files", ("a.jpg", photo(size=(320, 240)), "image/jpeg"))],
        data={"trainer": "relief", "detail": "light"},
    )
    assert "Photo relief" in reply.json()["message"], reply.text
    status = local.get(f"/api/status/{reply.json()['job_id']}").json()
    assert (status["status"], status["one_photo"]) == ("ready", True), status
    model = container.settings.outputs_dir / reply.json()["job_id"] / "artifacts" / "model.glb"
    assert 15_000 < len(trimesh.load(model, force="mesh").faces) <= 21_000


def test_all_examples_are_valid():
    engines, problems = find_engines(EXAMPLES)
    assert len(engines) == 2 and not problems


@pytest.mark.parametrize(
    ("old", "new", "message"),
    [
        ('"mine"', '"../x"', "id may hold"),
        ('"mine"', '"triposr"', "built-in"),
        ('"mine"', '"3dgrt"', "built-in"),
        ('kind = "scene"', 'kind = "video"', "kind must be"),
        ('"{steps}"', '"{photo}"', "unknown placeholders: photo"),
        ('"{dataset}", ', "", "must use {dataset}"),
        ('license = "MIT"\n', "", "license is missing"),
        ("https://example.com", "javascript:alert(1)", "web address"),
        ('command = [', 'comand = 1\ncommand = [', "unknown entries: comand"),
        ('id = ', "id ", ""),
    ],
)
def test_mistakes_are_explained_and_skipped(tmp_path, old, new, message):
    folder = add(tmp_path, text=BASE.replace(old, new))
    with pytest.raises(ValueError) as error:
        read_engine(folder / "engine.toml")
    assert message in str(error.value)
    engines, problems = find_engines(tmp_path)
    assert engines == [] and list(problems) == ["mine"]


def test_an_engine_that_cannot_run_says_why(tmp_path):
    cuda = read_engine(add(tmp_path, "a", BASE + "needs_cuda = true\n") / "engine.toml")
    assert "CUDA" in cuda.problem("cpu") and cuda.problem("cuda:0") is None
    text = BASE.replace("{python}", "no-such-program")
    assert "no-such-program" in read_engine(add(tmp_path, "b", text) / "engine.toml").problem("cpu")


def test_results_outside_the_output_folder_are_refused(tmp_path):
    (tmp_path / "secret").write_text("x")
    engine = read_engine(add(tmp_path, text=BASE.replace("out/scene.ply", "../secret")) / "engine.toml")
    (tmp_path / "output").mkdir()
    with pytest.raises(PipelineError, match="did not write"):
        engine.find_result(tmp_path / "output")


def test_ply_files_survive_a_round_trip(tmp_path):
    points = np.zeros(3, [("x", "<f4"), ("red", "u1"), ("t", "<f8")])
    points["x"], points["red"], points["t"] = [1, 2, 3], [0, 9, 255], 0.1
    write_points(tmp_path / "a.ply", points)
    assert (read_points(tmp_path / "a.ply") == points).all()
    (tmp_path / "b.ply").write_text(
        "ply\nformat ascii 1.0\ncomment hi\nelement vertex 2\nproperty float x\n"
        "property int n\nend_header\n1.5 2\n3 4\n"
    )
    assert read_points(tmp_path / "b.ply")["n"].tolist() == [2, 4]


@pytest.mark.parametrize(
    "content",
    [b"", b"ply\n", b"ply\nformat binary_little_endian 1.0\nelement vertex 9\nproperty float x\nend_header\n1",
     b"ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty list uchar int x\nend_header\n1",
     b"ply\nformat binary_little_endian 1.0\nelement face 1\nelement vertex 1\nproperty float x\nend_header\n12345678"],
)
def test_broken_ply_files_are_refused(tmp_path, content):
    (tmp_path / "a.ply").write_bytes(content)
    with pytest.raises(ValueError):
        read_points(tmp_path / "a.ply")

