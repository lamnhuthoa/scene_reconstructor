import asyncio
import os
import shutil
import signal
import sys
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.container import Container
from app.domain.engine import Engine, JobOptions
from app.domain.errors import JobConflictError
from app.domain.job import ACTIVE_STATUSES, JobStatus
from app.main import _close_on_signal, create_app


def restarted(container) -> TestClient:
    fresh = Container.build(container.settings)
    return TestClient(
        create_app(fresh), base_url="http://localhost", client=("127.0.0.1", 5000)
    )


def test_finished_job_survives_a_restart(container, outputs):
    job = container.repository.create_job("garden.jpg")
    artifacts = outputs / job.id / "artifacts"
    artifacts.mkdir()
    (artifacts / "scene.ply").write_bytes(b"ply")
    container.repository.update_status(job.id, JobStatus.READY, message="Done")

    client = restarted(container)
    result = client.get(f"/api/result/{job.id}").json()
    assert result["status"] == "ready"
    assert result["original_filename"] == "garden.jpg"
    assert result["files"]["gaussian_ply"] == f"/outputs/{job.id}/artifacts/scene.ply"
    assert client.get(f"/api/download/{job.id}?format=ply").content == b"ply"


def test_interrupted_job_is_reported_as_failed(container, outputs):
    job = container.repository.create_job("a.jpg")
    container.repository.update_status(job.id, JobStatus.TRAINING)
    client = restarted(container)
    status = client.get(f"/api/status/{job.id}").json()
    assert status["status"] == "failed"
    assert "restarted" in status["message"]
    assert client.delete(f"/api/jobs/{job.id}").status_code == 200
    assert not (outputs / job.id).exists()


def test_folder_without_a_record_still_opens(local, finished_job):
    finished_job("old-scene")
    listed = local.get("/api/jobs").json()["jobs"][0]
    assert (listed["job_id"], listed["status"], listed["input_count"]) == ("old-scene", "ready", 1)
    assert local.get("/api/result/old-scene").json()["files"]["renders"]
    assert local.delete("/api/jobs/old-scene").status_code == 200
    assert local.get("/api/jobs").json()["jobs"] == []


def test_damaged_record_does_not_break_the_list(local, finished_job):
    (finished_job() / "job.json").write_text("{broken")
    assert local.get("/api/jobs").json()["jobs"][0]["status"] == "ready"


@pytest.mark.parametrize(
    "manifest", ['{"training": {"iterations": "30k"}}', '{"training": [1]}', '{"viewer": [1]}']
)
def test_an_odd_folder_does_not_break_the_list(local, finished_job, manifest):
    """People may put any folder in there."""
    finished_job("good")
    (finished_job("odd") / "artifacts" / "scene_manifest.json").write_text(manifest)
    assert "good" in [job["job_id"] for job in local.get("/api/jobs").json()["jobs"]]
    assert local.get("/api/result/odd").status_code in (200, 404)


def test_a_folder_that_vanishes_is_skipped(local, finished_job, monkeypatch):
    """Another request deletes it between two looks at it."""
    finished_job("good")
    finished_job("leftover")
    look, looks = Path.is_dir, []

    def then_gone(path, **options):
        there = look(path, **options)
        if path.name == "leftover":
            looks.append(there)
            if len(looks) == 2:
                shutil.rmtree(path)
        return there

    monkeypatch.setattr(Path, "is_dir", then_gone)
    assert [job["job_id"] for job in local.get("/api/jobs").json()["jobs"]] == ["good"]


def test_a_job_with_files_in_use_stays_until_they_are_free(local, container, outputs, monkeypatch):
    """Windows deletes no file that is open, also not under the name of another job."""
    job = container.repository.create_job("a.jpg", options=JobOptions(iterations=7000))
    container.repository.update_status(job.id, JobStatus.FAILED, error="out of memory")
    photos = outputs / job.id / "uploads"
    photos.mkdir()
    (photos / "view_000.jpg").write_bytes(b"photo")
    unlink = os.unlink

    def in_use(path, **options):
        if Path(path).name == "view_000.jpg":
            raise PermissionError("in use")
        unlink(path, **options)

    with monkeypatch.context() as patch:
        patch.setattr(os, "unlink", in_use)
        reply = local.delete(f"/api/jobs/{job.id}")
    assert (reply.status_code, "in use" in reply.json()["detail"]) == (400, True)
    listed = restarted(container).get("/api/jobs").json()["jobs"][0]
    assert (listed["original_filename"], listed["options"]["iterations"]) == ("a.jpg", 7000)
    assert listed["error"] == "out of memory"
    assert local.delete(f"/api/jobs/{job.id}").status_code == 200
    assert not (outputs / job.id).exists()


def test_cancel_before_start_is_kept(local, container, ready):
    job = container.repository.create_job("a.jpg", options=JobOptions())
    assert local.post(f"/api/cancel/{job.id}").json()["status"] == "cancelled"
    asyncio.run(container.jobs.run(job.id))
    assert container.jobs.get(job.id).status == JobStatus.CANCELLED
    assert ready == []


def test_jobs_take_turns(container, ready):
    running, most = 0, 0

    class SlowBuilder:
        async def build(self, photos, job_dir, options, report):
            nonlocal running, most
            running += 1
            most = max(most, running)
            await asyncio.sleep(0.02)
            running -= 1
            raise RuntimeError("done")

    container.jobs._builder = SlowBuilder()

    async def run_all():
        ids = [container.repository.create_job("a", options=JobOptions()).id for _ in range(3)]
        await asyncio.gather(*(container.jobs.run(i) for i in ids))
        return ids

    ids = asyncio.run(run_all())
    assert most == 1
    assert all(container.jobs.get(i).status == JobStatus.FAILED for i in ids)


def test_a_broken_scene_cannot_become_a_model(local, finished_job):
    finished_job()
    reply = local.post("/api/jobs/scene-1/model", json={"detail": "light"})
    assert reply.status_code == 422
    assert "no Gaussian splats" in reply.json()["detail"]
    assert local.post("/api/jobs/nope/model", json={}).status_code == 404


def test_making_a_model_ends_with_the_server(local, container, finished_job):
    """It takes minutes, and the server waits for the answer before it stops."""
    finished_job()
    runner, replies = container.toolbox.runner, []
    request = threading.Thread(
        target=lambda: replies.append(local.post("/api/jobs/scene-1/model", json={}))
    )
    before = {number: signal.getsignal(number) for number in (signal.SIGINT, signal.SIGTERM)}
    asked = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: asked.set())
    try:
        _close_on_signal(runner)
        request.start()
        while not runner._running and request.is_alive():
            time.sleep(0.01)
        signal.raise_signal(signal.SIGTERM)
        request.join(10)
    finally:
        for number, handler in before.items():
            signal.signal(number, handler)
    assert asked.is_set()  # the server itself still learns of it
    assert (replies[0].status_code, replies[0].json()["detail"]) == (
        422, "GLB export failed: The server was stopped."
    )


def test_a_new_model_replaces_the_one_a_browser_kept(local, finished_job):
    model = finished_job() / "artifacts" / "model.glb"
    for path in ("/outputs/scene-1/artifacts/model.glb", "/api/download/scene-1?format=glb"):
        model.write_bytes(b"old")
        os.utime(model, (1, 1))
        first = local.get(path)
        assert (first.content, first.headers["cache-control"]) == (b"old", "no-cache")
        ask = {"If-None-Match": f'"other", W/{first.headers["etag"]}'}
        again = local.get(path, headers=ask)
        assert (again.status_code, again.content) == (304, b"")
        assert again.headers["etag"] == first.headers["etag"]
        model.write_bytes(b"new")
        assert local.get(path, headers=ask).content == b"new"


def test_both_requirements_files_match():
    backend = Path(__file__).resolve().parents[1]
    root = backend.parent / "requirements.txt"
    assert root.read_text().split() == (backend / "requirements.txt").read_text().split()


def test_stopping_the_server_stops_the_job(container, photo, monkeypatch, offer):
    """The server used to wait for the end of the training, or leave it running."""
    tools = container.toolbox
    offer(trainers=[Engine("3dgut")], camera_methods=[Engine("sift")])
    monkeypatch.setattr(tools, "detect", lambda _: None)
    running = threading.Event()

    class SleepingBuilder:
        async def build(self, *_):
            script = "import time; print('on', flush=True); time.sleep(60)"
            await tools.runner.run(
                [sys.executable, "-c", script], "sleep", on_line=lambda _: running.set() or True
            )

    container.jobs._builder = SleepingBuilder()
    started = time.monotonic()
    with TestClient(
        create_app(container), base_url="http://localhost", client=("127.0.0.1", 5000)
    ) as client:
        files = [("files", (f"{i}.jpg", photo(), "image/jpeg")) for i in range(3)]
        job_id = client.post("/api/upload", files=files).json()["job_id"]
        assert running.wait(10)
    assert time.monotonic() - started < 20
    job = container.jobs.get(job_id)
    assert (job.status, "server was stopped" in job.error) == (JobStatus.FAILED, True)


def test_a_cancelled_job_can_be_deleted_once_it_stopped(local, container, ready, outputs):
    job = container.repository.create_job("a.jpg", options=JobOptions())
    local.post(f"/api/cancel/{job.id}")
    container.jobs._running.add(job.id)
    reply = local.delete(f"/api/jobs/{job.id}")
    assert (reply.status_code, "still stopping" in reply.json()["detail"]) == (400, True)
    assert (outputs / job.id).is_dir()
    container.jobs._running.discard(job.id)
    assert local.delete(f"/api/jobs/{job.id}").status_code == 200
    assert not (outputs / job.id).exists()
    # It was still in the queue. Its turn comes to nothing, and brings nothing back.
    asyncio.run(container.jobs.run(job.id))
    assert local.get("/api/jobs").json()["jobs"] == []
    assert not (outputs / job.id).exists()


def test_a_finished_scene_can_be_deleted_with_all_its_files(local, container, finished_job, outputs):
    finished_job("other")
    folder = finished_job()
    assert local.delete(f"/api/jobs/{folder.name}").status_code == 200
    assert [path.name for path in outputs.iterdir()] == ["other"]
    for client in (local, restarted(container)):
        assert [job["job_id"] for job in client.get("/api/jobs").json()["jobs"]] == ["other"]
        assert client.get("/api/result/scene-1").status_code == 404
        assert client.get("/outputs/scene-1/artifacts/scene.ply").status_code == 404


@pytest.mark.parametrize("status", sorted(ACTIVE_STATUSES))
def test_a_job_that_waits_or_runs_cannot_be_deleted(local, container, outputs, status):
    job = container.repository.create_job("a.jpg", options=JobOptions())
    container.repository.update_status(job.id, status)
    reply = local.delete(f"/api/jobs/{job.id}")
    assert (reply.status_code, "Cancel it first" in reply.json()["detail"]) == (400, True)
    assert (outputs / job.id).is_dir()


def test_a_scene_stays_while_its_model_is_made(local, container, finished_job, monkeypatch):
    folder = finished_job()
    replies = []

    async def try_to_delete(*_):
        with pytest.raises(JobConflictError, match="is being made"):
            container.jobs.delete(folder.name)
        replies.append((folder / "artifacts" / "scene.ply").exists())

    monkeypatch.setattr("app.services.jobs.export_model", try_to_delete)
    assert local.post("/api/jobs/scene-1/model", json={"detail": "light"}).status_code == 200
    assert replies == [True]
    assert local.delete("/api/jobs/scene-1").status_code == 200


def test_deleting_a_scene_closes_viser_only_if_it_shows_that_scene(local, container, finished_job):
    finished_job("other")
    finished_job()
    command = [sys.executable, "-c", "import time; time.sleep(60)"]
    container.viser.start("scene-1", command, container.settings.outputs_dir, dict(os.environ), False)
    program = container.viser._proc
    try:
        assert local.delete("/api/jobs/other").status_code == 200
        assert program.poll() is None
        assert local.delete("/api/jobs/scene-1").status_code == 200
        assert program.poll() is not None
    finally:
        program.kill()


def test_a_new_model_changes_the_triangles_of_the_job(local, container, finished_job, monkeypatch):
    finished_job()
    job = container.repository.create_job("a.jpg", options=JobOptions())
    container.repository.update_status(job.id, JobStatus.READY)
    artifacts = container.repository.get_job_dir(job.id) / "artifacts"
    artifacts.mkdir()
    (artifacts / "scene.ply").write_bytes(b"ply")
    container.repository.refresh_files(job.id)

    async def made(*_):
        pass

    monkeypatch.setattr("app.services.jobs.export_model", made)
    assert local.post(f"/api/jobs/{job.id}/model", json={"detail": "light"}).status_code == 200
    for client in (local, restarted(container)):
        assert client.get(f"/api/result/{job.id}").json()["options"]["detail"] == "light"
