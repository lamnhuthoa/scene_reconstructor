"""One photo to a GLB model, with a stand-in for the AI model."""

import asyncio
import json
import struct
from pathlib import Path

import pytest
from PIL import Image

from app.models.job import JobStatus
from app.routes import jobs
from app.services import engines, inference_service
from app.services.inference_service import InferenceService
from app.utils.glb import copy_glb
from test_engines import program


def glb(document: dict) -> bytes:
    chunk = json.dumps(document).encode()
    chunk += b" " * (-len(chunk) % 4)
    binary = struct.pack("<II", 4, 0x004E4942) + b"data"
    total = 20 + len(chunk) + len(binary)
    return (
        struct.pack("<4sIIII", b"glTF", 2, total, len(chunk), 0x4E4F534A) + chunk + binary
    )


SAMPLE = glb({"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"name": "mesh"}]})

FAKE_MODEL = f'''
import pathlib, sys
from PIL import Image
args = sys.argv[1:]
assert args[0] == "run.py"
photo = Image.open(args[1])
assert photo.format == "PNG" and photo.size == (24, 32), photo.size
assert args[args.index("--model-save-format") + 1] == "glb"
out = pathlib.Path(args[args.index("--output-dir") + 1]) / "0"
out.mkdir(parents=True)
(out / "mesh.glb").write_bytes({SAMPLE!r})
'''


@pytest.fixture
def triposr(tmp_path, monkeypatch):
    folder = tmp_path / "ai" / "triposr"
    (folder / ".venv").mkdir(parents=True)
    (folder / "run.py").touch()
    program(folder / ".venv" / "bin", "python", FAKE_MODEL)
    monkeypatch.setattr(inference_service, "AI_PIPELINE_DIR", tmp_path / "ai")
    monkeypatch.setattr(InferenceService, "_auto_bootstrap_repos", lambda self: None)
    monkeypatch.setattr(InferenceService, "_find_colmap_executable", lambda self: None)
    monkeypatch.setattr(InferenceService, "get_device", lambda self: "cpu")
    return folder


def test_one_photo_becomes_a_model_without_colmap_or_cuda(local, triposr, monkeypatch):
    service = InferenceService()
    assert asyncio.run(service.initialize()) is True
    assert not any(e.available for e in service.trainers)
    assert [e.available for e in service.object_engines] == [True, False, False]

    monkeypatch.setattr(jobs, "inference_service", service)
    monkeypatch.setattr("app.main.inference_service", service)
    assert local.get("/health").json()["inference_ready"] is True

    # A portrait photo from a phone: stored sideways, with a rotation tag.
    exif = Image.Exif()
    exif[0x0112] = 6
    photo = triposr.parent / "photo.jpg"
    Image.new("RGB", (32, 24)).save(photo, exif=exif)
    files = [("files", ("chair.jpg", photo.read_bytes(), "image/jpeg"))]
    response = local.post("/api/upload", files=files, data={"trainer": "triposr"})
    assert response.status_code == 200, response.text
    job_id = response.json()["job_id"]

    result = local.get(f"/api/result/{job_id}").json()
    assert result["status"] == JobStatus.READY, result
    assert result["files"] == {"mesh_glb": f"/outputs/{job_id}/artifacts/model.glb"}
    assert local.get(result["files"]["mesh_glb"]).content[:4] == b"glTF"
    download = local.get(f"/api/download/{job_id}?format=glb")
    assert download.headers["content-type"] == "model/gltf-binary"
    assert local.get("/api/jobs").json()["jobs"][0]["has_artifact"] is True


def test_exactly_one_photo_is_needed(local, ready, photo):
    def upload(count, engine):
        files = [("files", ("a.jpg", photo(), "image/jpeg"))] * count
        return local.post("/api/upload", files=files, data={"trainer": engine}).status_code

    assert upload(1, "triposr") == 200
    assert upload(2, "triposr") == 400
    assert upload(1, "triposg") == 400
    assert upload(1, "3dgrt") == 400


def test_rotation_is_stored_in_the_file(tmp_path):
    source, target = tmp_path / "a.glb", tmp_path / "b.glb"
    source.write_bytes(SAMPLE)
    copy_glb(source, target, (0, 0, 0, 1))
    data = target.read_bytes()
    assert struct.unpack_from("<I", data, 8)[0] == len(data)
    length = struct.unpack_from("<I", data, 12)[0]
    document = json.loads(data[20 : 20 + length])
    assert document["scenes"] == [{"nodes": [1]}]
    assert document["nodes"][1] == {"rotation": [0, 0, 0, 1], "children": [0]}
    assert data.endswith(b"data")


@pytest.mark.parametrize("content", [b"", b"<html>", SAMPLE[:30]])
def test_broken_model_files_are_reported(tmp_path, content):
    source = tmp_path / "a.glb"
    source.write_bytes(content)
    with pytest.raises(RuntimeError):
        copy_glb(source, tmp_path / "b.glb", (0, 0, 0, 1))


def test_commands_match_each_project(tmp_path):
    for engine in engines.OBJECT_ENGINES:
        command, output = engines.object_command(engine, tmp_path, Path("p.png"), tmp_path)
        assert output.suffix == ".glb"
        assert ("--output-dir" in command) == (engine != engines.TRIPOSG)
