import asyncio
from pathlib import Path

from fastapi.testclient import TestClient

from app.container import Container
from app.domain.engine import JobOptions
from app.domain.job import JobStatus
from app.main import create_app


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
    assert local.delete("/api/jobs/old-scene").status_code == 400


def test_damaged_record_does_not_break_the_list(local, finished_job):
    (finished_job() / "job.json").write_text("{broken")
    assert local.get("/api/jobs").json()["jobs"][0]["status"] == "ready"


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


def test_both_requirements_files_match():
    backend = Path(__file__).resolve().parents[1]
    root = backend.parent / "requirements.txt"
    assert root.read_text().split() == (backend / "requirements.txt").read_text().split()
