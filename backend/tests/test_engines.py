"""Run the whole pipeline against stand-ins for COLMAP and the trainers.

The stand-ins check the arguments they get and write the files the real tools
would. They show that the steps connect; they say nothing about quality.
"""

import asyncio
import sys
from pathlib import Path

import pytest
from PIL import Image

from app.services import engines, inference_service
from app.services.inference_service import InferenceService

FAKE_COLMAP = '''
import pathlib, sys
args = sys.argv[1:]
log = pathlib.Path(__file__).with_name("calls.txt")
with log.open("a") as f: f.write(" ".join(args) + "\\n")
options = dict(zip(args[1::2], args[2::2]))
if args[0] == "help": print("mapper\\nglobal_mapper"); sys.exit()
if args[-1] == "-h": print("--AlikedExtraction.max_num_features"); sys.exit()
if pathlib.Path(__file__).with_name("break").exists() and "ALIKED_LIGHTGLUE" in args: sys.exit(1)
def model(folder):
    folder.mkdir(parents=True, exist_ok=True)
    for name in ("cameras.bin", "images.bin", "points3D.bin"): (folder / name).write_bytes(b"x")
if args[0] in ("mapper", "global_mapper"): model(pathlib.Path(options["--output_path"]) / "0")
if args[0] == "image_undistorter":
    out = pathlib.Path(options["--output_path"])
    model(out / "sparse"); (out / "images").mkdir(exist_ok=True)
    (out / "images" / "view_000.jpg").write_bytes(b"undistorted")
'''

FAKE_BRUSH = '''
import pathlib, sys
if "--help" in sys.argv: print("--total-train-iters <N>"); sys.exit()
args = sys.argv[1:]
data, options = pathlib.Path(args[0]), dict(zip(args[1::2], args[2::2]))
assert sorted(p.name for p in data.rglob("*.jpg")) == ["view_000.jpg"]
assert (data / "sparse/0/cameras.bin").exists()
assert options["--total-train-iters"] == "7000"
(pathlib.Path(options["--export-path"]) / options["--export-name"]).write_bytes(b"ply")
'''


def program(folder: Path, name: str, code: str) -> str:
    folder.mkdir(exist_ok=True)
    (folder / f"{name}.py").write_text(code)
    launcher = folder / name
    launcher.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{folder / name}.py" "$@"\n')
    launcher.chmod(0o755)
    return str(launcher)


@pytest.fixture
def tools(tmp_path, monkeypatch):
    folder = tmp_path / "bin"
    colmap = program(folder, "colmap", FAKE_COLMAP)
    monkeypatch.setenv("BRUSH_PATH", program(folder, "brush", FAKE_BRUSH))
    monkeypatch.setattr(InferenceService, "_find_colmap_executable", lambda self: colmap)
    monkeypatch.setattr(InferenceService, "get_device", lambda self: "cpu")
    return folder


@pytest.fixture
def photos(tmp_path):
    paths = [tmp_path / f"{i}.jpg" for i in range(3)]
    for path in paths:
        Image.new("RGB", (32, 24)).save(path)
    return paths


def run(photos, out, **options):
    service = InferenceService()
    result = asyncio.run(service.run_inference(photos, out, 7000, **options))
    return service, result


def test_brush_trains_without_cuda(tools, photos, tmp_path):
    service, result = run(photos, tmp_path / "job")
    assert service.default_trainer == "brush"
    assert [e.available for e in service.trainers] == [False, False, True]
    assert (tmp_path / "job/artifacts/scene.ply").read_bytes() == b"ply"
    assert result["metrics"]["pipeline_mode"] == "brush"
    assert result["metrics"]["camera_method"] == "sift"


@pytest.mark.parametrize(
    ("method", "expected"),
    [("aliked_lightglue", "ALIKED_N16ROT"), ("sift_global", "global_mapper")],
)
def test_optional_camera_methods(tools, photos, tmp_path, method, expected):
    _, result = run(photos, tmp_path / "job", camera_method=method)
    assert result["metrics"]["camera_method"] == method
    assert expected in (tools / "calls.txt").read_text()


def test_failed_camera_method_falls_back_to_sift(tools, photos, tmp_path):
    (tools / "break").touch()
    _, result = run(photos, tmp_path / "job", camera_method="aliked_lightglue")
    assert result["metrics"]["camera_method"] == "sift"
    assert (tmp_path / "job/artifacts/scene.ply").exists()


def test_unavailable_trainer_is_refused(tools, photos, tmp_path):
    with pytest.raises(RuntimeError, match="3dgut cannot be used"):
        run(photos, tmp_path / "job", trainer="3dgut")


def test_old_colmap_offers_only_the_original_method(tmp_path):
    old = program(tmp_path / "bin", "colmap", 'print("mapper")')
    assert [e.available for e in engines.detect_camera_methods(old)] == [True, False, False]


def test_default_commands_are_the_original_pipeline(tmp_path):
    db, images = tmp_path / "database.db", tmp_path / "input"
    extract = engines.extraction_command("colmap", "sift", db, images, True)
    match = engines.matching_command("colmap", "sift", db, True)
    assert dict(zip(extract[2::2], extract[3::2], strict=True)) == {
        "--database_path": str(db),
        "--image_path": str(images),
        "--ImageReader.single_camera": "1",
        "--ImageReader.camera_model": "SIMPLE_RADIAL",
        "--SiftExtraction.max_num_features": "8192",
        "--FeatureExtraction.max_image_size": "3200",
        "--FeatureExtraction.use_gpu": "1",
    }
    assert dict(zip(match[2::2], match[3::2], strict=True)) == {
        "--database_path": str(db),
        "--FeatureMatching.use_gpu": "1",
        "--FeatureMatching.guided_matching": "1",
        "--SiftMatching.max_ratio": "0.8",
    }


def test_3dgrut_trainers_use_their_own_config(tmp_path, monkeypatch):
    seen = []

    async def record(self, command, *args, **kwargs):
        seen.append(command[command.index("--config-name") + 1])

    monkeypatch.setattr(InferenceService, "_run_command", record)
    monkeypatch.setattr(inference_service.os, "name", "posix")
    for trainer in ("3dgrt", "3dgut"):
        service = InferenceService()
        asyncio.run(
            service._run_training(tmp_path, tmp_path, iterations=7000, trainer=trainer)
        )
    assert seen == ["apps/colmap_3dgrt_mcmc.yaml", "apps/colmap_3dgut_mcmc.yaml"]
