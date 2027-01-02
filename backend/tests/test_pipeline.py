"""Run the whole pipeline against stand-ins for COLMAP and the trainers.

The stand-ins check the arguments they get and write the files the real tools
would. They show that the steps connect; they say nothing about quality.
"""

import asyncio
import json
import os
import re
import sqlite3
import threading
import time
from dataclasses import replace
from pathlib import Path

import pytest
import synthetic
import trimesh
from PIL import Image

from app.core.logs import current_job_id
from app.domain.engine import JobOptions, PhotoModel
from app.domain.errors import JobCancelledError, PipelineError
from app.pipeline import toolchain
from app.pipeline.builder import Builder
from app.pipeline.cameras import explain_mapping_failure, extraction_command, matching_command
from app.pipeline.glb import copy_glb
from app.pipeline.mesh import finish_triposr
from app.pipeline.photo_models import build_command
from app.pipeline.photos import normalize_photos
from app.pipeline.process import ProcessRunner
from app.pipeline.toolbox import Toolbox
from app.pipeline.trainers import GrutTrainer, TrainingProgress, training_overrides

HERE = Path(__file__).parent

FAKE_COLMAP = f'''
import json, pathlib, sys
sys.path.insert(0, {str(HERE)!r})
args = sys.argv[1:]
here = pathlib.Path(__file__).parent
with (here / "calls.txt").open("a") as f: f.write(" ".join(args) + "\\n")
options = dict(zip(args[1::2], args[2::2]))
if args[-1] == "-h": print("--AlikedExtraction.max_num_features"); sys.exit()
if (here / "break").exists() and "ALIKED_LIGHTGLUE" in args: sys.exit(1)
if args[0] == "mapper":
    if (here / "fail.json").exists():
        code = json.loads((here / "fail.json").read_text()).get(options["--Mapper.init_num_trials"])
        if code: sys.exit(code)
    folder = pathlib.Path(options["--output_path"]) / "0"
    folder.mkdir(parents=True)
    for name in ("cameras.bin", "images.bin", "points3D.bin"): (folder / name).write_bytes(b"x")
if args[0] == "image_undistorter":
    import shutil, synthetic
    out = pathlib.Path(options["--output_path"])
    shutil.rmtree(out / "sparse")
    synthetic.write_dataset(out)
    for path in (out / "sparse" / "0").iterdir(): path.rename(out / "sparse" / path.name)
'''

FAKE_BRUSH = f'''
import os, pathlib, sys
sys.path.insert(0, {str(HERE)!r})
if "--help" in sys.argv: print("--total-train-iters <N>"); sys.exit()
args = sys.argv[1:]
data, options = pathlib.Path(args[0]), dict(zip(args[1::2], args[2::2]))
assert not (data / "input").exists()
assert len(list((data / "images").iterdir())) == int(os.environ.get("EXPECTED_PHOTOS", 12))
assert (data / "sparse/0/cameras.bin").exists()
assert options["--total-train-iters"] == "7000"
import synthetic
synthetic.write_ply(pathlib.Path(options["--export-path"]) / options["--export-name"])
'''


@pytest.fixture
def tools(tmp_path, monkeypatch, program):
    folder = tmp_path / "bin"
    colmap = program(folder, "colmap", FAKE_COLMAP)
    monkeypatch.setenv("BRUSH_PATH", program(folder, "brush", FAKE_BRUSH))
    monkeypatch.setattr(toolchain, "find_colmap", lambda _: colmap)
    monkeypatch.setattr(toolchain, "detect_device", lambda *_: "cpu")
    toolbox = Toolbox(ProcessRunner(), tmp_path / "ai")
    toolbox.detect()
    toolbox.current = replace(toolbox.current, segmenter=synthetic.RedSegmenter())
    return toolbox


@pytest.fixture
def photos(tmp_path):
    paths = [tmp_path / f"{i}.jpg" for i in range(3)]
    for path in paths:
        Image.new("RGB", (32, 24)).save(path)
    return paths


@pytest.fixture
def quick_glb(monkeypatch):
    """Skip the GLB export, which takes seconds and has its own tests."""
    monkeypatch.setattr("app.pipeline.builder.export_model", synthetic.quick_glb)


def build(tools, photos, out, **options):
    chosen = JobOptions(**{"engine": "brush", "iterations": 7000, "detail": "light", **options})
    steps = []
    result = asyncio.run(
        Builder(tools).build(photos, out, chosen, lambda *step: steps.append(step))
    )
    return result, steps


def test_scene_without_cuda(tools, photos, tmp_path):
    assert [e.available for e in tools.current.trainers] == [False, True]
    result, steps = build(tools, photos, tmp_path / "job", cutout=True)
    artifacts = tmp_path / "job" / "artifacts"
    assert (result.camera_method, result.registered_views) == ("sift", 12)
    assert [stage for stage, _ in steps][:2] == ["posing", "training"]

    manifest = json.loads((artifacts / "scene_manifest.json").read_text())
    assert manifest["viewer"]["cameraUp"] == [0, -1, 0]
    assert manifest["viewer"]["up"] == pytest.approx([0, -1, 0])
    assert manifest["viewer"]["sceneBounds"]["radius"] < 1  # the room is gone
    # The first of the cameras around the ball stands at -Z.
    assert manifest["viewer"]["front"] == pytest.approx([0, 0, -1], abs=1e-4)
    model = trimesh.load(artifacts / "model.glb", force="mesh")
    assert model.extents.max() < 1.2 and abs(model.bounds[0][1]) < 1e-5


def test_optional_camera_method(tools, quick_glb, photos, tmp_path):
    result, _ = build(tools, photos, tmp_path / "job", camera_method="aliked_lightglue")
    assert result.camera_method == "aliked_lightglue"
    assert "ALIKED_N16ROT" in (tmp_path / "bin" / "calls.txt").read_text()


def test_failed_camera_method_falls_back_to_sift(tools, quick_glb, photos, tmp_path):
    (tmp_path / "bin" / "break").touch()
    result, _ = build(tools, photos, tmp_path / "job", camera_method="aliked_lightglue")
    assert result.camera_method == "sift"


@pytest.mark.parametrize(
    ("codes", "tries", "problem"),
    [
        ({"500": 1}, 2, None),  # the looser settings find a model
        ({"500": 1, "1000": 1}, 2, "could not place the photos"),
        ({"500": 3}, 1, "failed with exit code 3"),  # a crash is no matter of the photos
    ],
)
def test_the_mapper_gets_a_second_try(tools, quick_glb, photos, tmp_path, codes, tries, problem):
    """COLMAP ends with an error code when it finds no model, and writes nothing."""
    (tmp_path / "bin" / "fail.json").write_text(json.dumps(codes))
    if problem:
        with pytest.raises(PipelineError, match=problem):
            build(tools, photos, tmp_path / "job")
    else:
        build(tools, photos, tmp_path / "job")
        assert (tmp_path / "job" / "artifacts" / "scene.ply").exists()
    assert (tmp_path / "bin" / "calls.txt").read_text().count("mapper ") == tries


@pytest.mark.parametrize(
    ("matches", "words"),
    [
        ([], "8 photos, and no two of them .* more overlap"),
        ([0, 30, 0, 21, 57], r"3 image pairs .*median 30, best 57.* no partner"),
        (range(20, 60), "40 image pairs .* moved too little"),
    ],
)
def test_photos_that_do_not_fit_together_are_explained(tmp_path, matches, words):
    with sqlite3.connect(tmp_path / "database.db") as database:
        database.execute("CREATE TABLE images (name TEXT)")
        database.execute("CREATE TABLE two_view_geometries (rows INTEGER)")
        database.executemany("INSERT INTO images VALUES (?)", [("a.jpg",)] * 8)
        database.executemany("INSERT INTO two_view_geometries VALUES (?)", [(m,) for m in matches])
    database.close()
    said = explain_mapping_failure(tmp_path / "database.db")
    assert re.search(words, said, re.DOTALL), said
    assert "could not place the photos" in explain_mapping_failure(tmp_path)


def test_failed_extras_do_not_lose_the_scene(tools, quick_glb, photos, tmp_path):
    tools.current = replace(tools.current, segmenter=None)
    build(tools, photos, tmp_path / "job", cutout=True)
    assert (tmp_path / "job" / "artifacts" / "scene.ply").exists()


def test_default_commands_are_the_original_pipeline(tmp_path):
    db, images = tmp_path / "database.db", tmp_path / "input"
    extract = extraction_command("colmap", "sift", db, images, True)
    match = matching_command("colmap", "sift", db, True)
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


def test_matching_without_a_gpu_needs_little_memory(tmp_path):
    db = tmp_path / "database.db"
    extract = " ".join(extraction_command("colmap", "sift", db, tmp_path, False))
    assert "--SiftExtraction.max_num_features 4096" in extract
    assert "guided_matching 0" in " ".join(matching_command("colmap", "sift", db, False))


def test_3dgrut_reports_its_loss(tmp_path, program):
    repo = tmp_path / "3dgrut"
    program(repo / ".venv" / "bin", "python", '''
import sys
assert sys.argv[1:4] == ["train.py", "--config-name", "apps/x.yaml"], sys.argv
for step in range(0, 101, 10): print(f"\\x1b[32mstep: {step}\\x1b[0m loss: {1 / (step + 1):.4f}")
''')
    trainer = GrutTrainer(repo, "apps/x.yaml", ProcessRunner())
    asyncio.run(trainer.train(tmp_path / "data", tmp_path / "model", 100))
    points = json.loads((tmp_path / "model" / "loss_curve.json").read_text())["points"]
    assert [p["step"] for p in points] == [0, 30, 60, 90]
    assert "n_iterations=7000" in training_overrides(tmp_path, tmp_path, 7000)
    assert TrainingProgress(10)("loading images") is False


def bars(total, step=10, loss="Loss={0:.7f}"):
    """What the trainer of 3D Gaussian Splatting prints. tqdm writes each bar over the last one."""
    for done in range(0, total + 1, step):
        yield f"Training progress: {100 * done // total:3}%|##   | {done}/{total} [00:01<00:02, 99.1it/s, {loss.format(1 / (done + 1))}]"


@pytest.mark.parametrize(
    "line",
    [
        "Training progress:  50%|#####     | 3500/7000 [00:01<00:02, 99.1it/s, Loss=0.0500000, Depth Loss=0.0000000]",
        "loss=0.050| sh degree=3| :  50%|#####     | 3500/7000 [01:02<01:02, 55.9it/s]",
        "train: 3.50k/7.00k [00:01<00:02, 99.1it/s, loss=5.0e-02]",
        "step: 3500 loss: 0.05",
        "[x] Step: 3500, Loss: 5e-2",
    ],
)
def test_progress_is_understood_in_every_form(line):
    progress = TrainingProgress(7000)
    assert progress(line) is True
    assert progress.points == [{"step": 3500, "loss": 0.05}]


@pytest.mark.parametrize(
    "line",
    [
        "Reading camera: 100%|##########| 67/67 [00:01<00:00]",  # loading, not training
        "Training progress: 100%|#####| 30000/30000 [00:01<00:02, Loss=0.05]",  # not these steps
        "Evaluating 7/7000", "https://example.com/1/7000 [x]", "loss=0.05", "",
    ],
)
def test_other_bars_are_not_the_training(line):
    progress = TrainingProgress(7000)
    assert progress(line) is False and not progress.points


def test_a_bar_draws_the_chart(tmp_path, program, caplog):
    trainer = program(tmp_path, "trainer", f"""
import sys
for bar in {["Loading: 100%|#| 99/99 [00:01<00:00]", *bars(3000)]!r}:
    sys.stderr.write("\\r" + bar)
    sys.stderr.flush()
""")
    progress = TrainingProgress(3000)
    with caplog.at_level("INFO"):
        asyncio.run(ProcessRunner().run([trainer], "training", on_line=progress))
    progress.save(tmp_path / "loss_curve.json")
    points = json.loads((tmp_path / "loss_curve.json").read_text())["points"]
    assert [p["step"] for p in points[:3]] == [0, 30, 60] and points[-1]["step"] == 3000
    assert points[1]["loss"] == pytest.approx(1 / 31, abs=1e-6)
    assert "step 1000/3000" in caplog.text and "step 3000/3000" in caplog.text


def test_programs_stop_with_the_server(program, tmp_path):
    sleeper = program(tmp_path, "sleeper", "import time\nprint('on', flush=True)\ntime.sleep(60)")
    runner = ProcessRunner()
    current_job_id.set("job")
    threading.Timer(0.5, runner.close).start()
    started = time.monotonic()
    for _ in range(2):  # the second one must not start at all
        with pytest.raises(PipelineError, match="server was stopped"):
            asyncio.run(runner.run([sleeper], "sleep"))
    assert time.monotonic() - started < 10


def test_cancel_stops_a_running_program(program, tmp_path):
    sleeper = program(tmp_path, "sleeper", "import time\nprint('on', flush=True)\ntime.sleep(60)")
    runner = ProcessRunner()
    current_job_id.set("job")
    threading.Timer(0.5, runner.cancel, ["job"]).start()
    started = time.monotonic()
    with pytest.raises(JobCancelledError):
        asyncio.run(runner.run([sleeper], "sleeping"))
    assert time.monotonic() - started < 8
    with pytest.raises(JobCancelledError):
        asyncio.run(runner.run([sleeper], "sleeping"))
    runner.forget("job")
    runner.check_cancelled()


def test_failed_program_is_an_error(program, tmp_path):
    broken = program(tmp_path, "broken", "print('CUDA out of memory')\nraise SystemExit(3)")
    with pytest.raises(PipelineError, match="exit code 3.\nCUDA out of memory"):
        asyncio.run(ProcessRunner().run([broken], "Step"))


@pytest.mark.skipif(os.name == "nt", reason="Windows has no such signal")
def test_running_out_of_memory_is_explained(program, tmp_path):
    greedy = program(tmp_path, "greedy", "import os\nos.kill(os.getpid(), 9)")
    with pytest.raises(PipelineError, match="memory ran out"):
        asyncio.run(ProcessRunner().run([greedy], "Step"))


def test_mixed_orientations_are_turned_not_stretched(tmp_path):
    paths = []
    for index, size in enumerate([(40, 30), (40, 30), (30, 40)]):
        paths.append(tmp_path / f"{index}.png")
        image = Image.new("RGB", size, "white")
        image.paste("black", (0, 0, size[0], 5))  # a line along the top edge
        image.save(paths[-1])
    normalize_photos(paths, tmp_path / "data")
    turned = Image.open(tmp_path / "data" / "input" / "view_002.jpg").convert("L")
    assert turned.size == (40, 30)
    assert turned.getpixel((2, 15)) < 60 and turned.getpixel((20, 2)) > 200


# ----------------------------------------------------------------------
# One photo
# ----------------------------------------------------------------------


SAMPLE = trimesh.creation.box().export(file_type="glb")

FAKE_MODEL = f'''
import pathlib, sys
from PIL import Image
args = sys.argv[1:]
assert args[0].endswith("run_triposr.py")
photo = Image.open(args[1])
assert photo.format == "PNG" and photo.size == (24, 32), photo.size
out = pathlib.Path(args[args.index("--output-dir") + 1]) / "0"
out.mkdir(parents=True)
(out / "mesh.glb").write_bytes({SAMPLE!r})
'''


def test_one_photo_becomes_a_model(
    local, jobs_run_at_once, container, tmp_path, monkeypatch, program
):
    folder = tmp_path / "ai" / "triposr"
    program(folder / ".venv" / "bin", "python", FAKE_MODEL)
    (folder / "run.py").touch()
    monkeypatch.setattr(toolchain, "find_colmap", lambda _: None)
    monkeypatch.setattr(toolchain, "detect_device", lambda *_: "cpu")
    container.toolbox.pipeline_dir = tmp_path / "ai"
    container.toolbox.detect()
    health = local.get("/health").json()
    assert health["inference_ready"] is True
    assert [e["available"] for e in health["engines"]["object_engines"]] == [True, False, False]
    assert not any(e["available"] for e in health["engines"]["trainers"])

    # A portrait photo from a phone: stored sideways, with a rotation tag.
    exif = Image.Exif()
    exif[0x0112] = 6
    photo = tmp_path / "photo.jpg"
    Image.new("RGB", (32, 24)).save(photo, exif=exif)
    files = [("files", ("chair.jpg", photo.read_bytes(), "image/jpeg"))]
    reply = local.post("/api/upload", files=files, data={"trainer": "triposr"})
    assert reply.status_code == 200, reply.text
    job_id = reply.json()["job_id"]

    result = local.get(f"/api/result/{job_id}").json()
    assert result["status"] == "ready", local.get(f"/api/status/{job_id}").text
    assert result["files"] == {"mesh_glb": f"/outputs/{job_id}/artifacts/model.glb"}
    download = local.get(f"/api/download/{job_id}?format=glb")
    assert download.headers["content-type"] == "model/gltf-binary"
    assert download.content[:4] == b"glTF"
    assert local.get("/api/jobs").json()["jobs"][0]["has_artifact"] is True


def test_exactly_one_photo_is_needed(local, ready, photo):
    def upload(count, engine):
        files = [("files", ("a.jpg", photo(), "image/jpeg"))] * count
        return local.post("/api/upload", files=files, data={"trainer": engine}).status_code

    assert upload(1, "triposr") == 200
    assert upload(2, "triposr") == 400
    assert upload(1, "triposg") == 400
    assert upload(1, "3dgrt") == 400


@pytest.mark.parametrize("content", [b"", b"<html>", SAMPLE[:30]])
def test_broken_model_files_are_reported(tmp_path, content):
    source = tmp_path / "a.glb"
    source.write_bytes(content)
    with pytest.raises(PipelineError):
        copy_glb(source, tmp_path / "b.glb")
    with pytest.raises(PipelineError):
        finish_triposr(source, tmp_path / "b.glb")


def test_photo_model_commands_ask_for_the_triangle_count(tmp_path):
    def command(model):
        return build_command(model, tmp_path, Path("p.png"), tmp_path, 20000)[0]

    assert command(PhotoModel.TRIPOSG)[-2:] == ["--faces", "20000"]
    assert command(PhotoModel.SF3D)[-2:] == ["--target_vertex_count", "10000"]
    assert "glb" in command(PhotoModel.TRIPOSR)
