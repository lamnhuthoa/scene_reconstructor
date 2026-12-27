import asyncio
from pathlib import Path

from app.models.job import JobStatus
from app.routes import jobs
from app.services.job_manager import JobManager


def restart(monkeypatch, outputs):
    monkeypatch.setattr(jobs, "job_manager", JobManager(outputs))


def test_finished_job_survives_a_restart(local, outputs, monkeypatch):
    job = jobs.job_manager.create_job("garden.jpg")
    artifacts = outputs / job.id / "artifacts"
    artifacts.mkdir()
    (artifacts / "scene.ply").write_bytes(b"ply")
    jobs.job_manager.update_status(job.id, JobStatus.READY, message="Done")
    restart(monkeypatch, outputs)

    result = local.get(f"/api/result/{job.id}").json()
    assert result["status"] == "ready"
    assert result["original_filename"] == "garden.jpg"
    assert result["files"]["gaussian_ply"] == f"/outputs/{job.id}/artifacts/scene.ply"
    assert local.get(f"/api/download/{job.id}?format=ply").content == b"ply"


def test_interrupted_job_is_reported_as_failed(local, outputs, monkeypatch):
    job = jobs.job_manager.create_job("a.jpg")
    jobs.job_manager.update_status(job.id, JobStatus.TRAINING)
    restart(monkeypatch, outputs)
    status = local.get(f"/api/status/{job.id}").json()
    assert status["status"] == "failed"
    assert "restarted" in status["message"]
    assert local.delete(f"/api/jobs/{job.id}").status_code == 200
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


def test_cancel_before_start_is_kept(local, outputs, monkeypatch):
    async def must_not_run(*args, **kwargs):
        raise AssertionError("a cancelled job started")

    monkeypatch.setattr(jobs.inference_service, "run_inference", must_not_run)
    job = jobs.job_manager.create_job("a.jpg")
    assert local.post(f"/api/cancel/{job.id}").json()["status"] == "cancelled"
    asyncio.run(jobs.process_job(job.id, []))
    assert jobs.job_manager.get_job(job.id).status == JobStatus.CANCELLED


def test_both_requirements_files_match():
    backend = Path(__file__).resolve().parents[1]
    root = backend.parent / "requirements.txt"
    assert root.read_text().split() == (backend / "requirements.txt").read_text().split()
