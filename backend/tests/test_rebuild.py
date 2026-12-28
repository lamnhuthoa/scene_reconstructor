"""Build the same photos again, with another engine or with other options."""

import json
import os
from datetime import datetime, timezone

import pytest
from conftest import TOKEN
from test_custom_engines import add
from test_pipeline import FAKE_BRUSH, FAKE_COLMAP

from app.container import Container
from app.domain.engine import Engine, JobOptions
from app.domain.job import Job, JobStatus
from app.pipeline import reuse, toolchain
from app.pipeline.builder import Builder


def upload(client, photo, count=3, **options):
    files = [("files", (f"photo-{i}.jpg", photo(), "image/jpeg")) for i in range(count)]
    reply = client.post("/api/upload", files=files, data=options)
    assert reply.status_code == 200, reply.text
    return reply.json()["job_id"]


def rebuild(client, job_id, **changes):
    reply = client.post(f"/api/jobs/{job_id}/rebuild", json=changes)
    assert reply.status_code == 200, reply.text
    return reply.json()["job_id"]


def listed(client, job_id):
    return next(j for j in client.get("/api/jobs").json()["jobs"] if j["job_id"] == job_id)


def snapshot(folder):
    return {p.relative_to(folder): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


# ----------------------------------------------------------------------
# Photos and options
# ----------------------------------------------------------------------


def test_photos_and_options_come_from_the_old_job(local, ready, photo, outputs):
    chosen = {"training_iterations": 7000, "detail": "light", "camera_method": "aliked_lightglue"}
    first = upload(local, photo, **chosen)
    reply = local.post(f"/api/jobs/{first}/rebuild")  # no body: everything as before
    assert reply.json()["message"] == "Building the same 3 photos again with 3DGUT."
    again = rebuild(local, first, iterations=15000, engine="3dgut")
    changed = rebuild(local, again, detail=None, camera_method="sift")

    assert ready[1][1] == ready[0][1]
    assert ready[2][1] == ready[0][1].model_copy(update={"iterations": 15000})
    assert (ready[3][1].detail, ready[3][1].camera_method) == ("light", "sift")
    assert [p.name for p in ready[3][0]] == [p.name for p in ready[0][0]]
    assert len({first, again, changed}) == 3

    job = listed(local, changed)
    assert (job["original_filename"], job["input_count"]) == ("photo-0.jpg", 3)
    assert job["thumbnail"] and local.get(job["thumbnail"]).status_code == 200
    assert job["options"]["iterations"] == 15000 and job["options"]["engine"] == "3dgut"
    assert job["source_id"] == first  # the first one, not the one it was made from
    assert listed(local, first)["source_id"] == first
    assert listed(local, first)["cameras_from"] is None
    # One file on the disk, so ten builds need no more space than one.
    photos = [outputs / i / "uploads" / "view_000.jpg" for i in (first, changed)]
    assert os.path.samefile(*photos)


def test_photos_are_copied_where_links_do_not_work(local, ready, photo, outputs, monkeypatch):
    first = upload(local, photo)
    monkeypatch.setattr(os, "link", lambda *_: (_ for _ in ()).throw(OSError("no links here")))
    second = rebuild(local, first)
    old, new = (outputs / i / "uploads" / "view_002.jpg" for i in (first, second))
    assert old.read_bytes() == new.read_bytes() and not os.path.samefile(old, new)


def test_a_failed_job_can_be_built_again(local, ready, photo, container):
    first = upload(local, photo)
    container.repository.update_status(first, JobStatus.FAILED, error="out of memory")
    second = rebuild(local, first, iterations=7000)
    assert local.get(f"/api/status/{second}").json()["status"] == "ready"
    # The photos of the second one stay when the first is deleted.
    assert local.delete(f"/api/jobs/{first}").status_code == 200
    assert listed(local, second)["source_id"] == first
    assert listed(local, rebuild(local, second))["source_id"] == first


def test_missing_jobs_and_photos_are_explained(local, ready, photo, outputs):
    assert local.post("/api/jobs/nope/rebuild", json={}).status_code == 404
    first = upload(local, photo)
    (outputs / first / "uploads" / "view_001.jpg").unlink()
    reply = local.post(f"/api/jobs/{first}/rebuild", json={})
    assert (reply.status_code, "Only 2 of the 3 photos" in reply.json()["detail"]) == (409, True)
    for path in (outputs / first / "uploads").iterdir():
        path.unlink()
    reply = local.post(f"/api/jobs/{first}/rebuild", json={})
    assert (reply.status_code, "no longer on the server" in reply.json()["detail"]) == (409, True)
    assert len(ready) == 1 and len(list(outputs.iterdir())) == 1


def test_the_number_of_photos_must_fit_the_engine(local, ready, photo, outputs):
    many, one = upload(local, photo), upload(local, photo, 1, trainer="triposr")
    refused = [
        (many, {"engine": "triposr"}, "TripoSR builds from one photo. This build has 3 photos."),
        (one, {"engine": "3dgut"}, "3DGUT needs at least 3 photos. This build has 1 photo."),
    ]
    for job_id, changes, message in refused:
        reply = local.post(f"/api/jobs/{job_id}/rebuild", json=changes)
        assert (reply.status_code, reply.json()["detail"]) == (400, message)
    reply = local.post(f"/api/jobs/{one}/rebuild", json={"photo_angle": "high"})
    assert reply.json()["one_photo"] is True and "same photo again with TripoSR" in reply.text
    assert (ready[-1][1].photo_angle, ready[-1][1].engine) == ("high", "triposr")
    assert len(ready) == 3


@pytest.mark.parametrize(
    ("changes", "status", "message"),
    [
        ({"engine": "brush"}, 400, "Brush cannot be used here. missing"),
        ({"engine": "$(id)"}, 400, "Ready: 3dgut, triposr"),
        ({"engine": "sift"}, 400, "no engine"),
        ({"camera_method": "3dgut"}, 400, "no camera method"),
        ({"iterations": 1}, 400, "7000 (Quick)"),
        ({"detail": "huge"}, 400, "light, balanced"),
        ({"photo_angle": "up"}, 400, "level, above"),
        ({"cutout": True}, 400, "rembg"),
        ({"trainer": "triposr"}, 422, "trainer"),  # a misspelt name is not ignored
        ({"iterations": "many"}, 422, "iterations"),
    ],
)
def test_wrong_options_are_refused_as_in_an_upload(local, ready, photo, changes, status, message):
    reply = local.post(f"/api/jobs/{upload(local, photo)}/rebuild", json=changes)
    assert reply.status_code == status and message in reply.text
    assert len(ready) == 1


@pytest.mark.parametrize("body", ['{"iterations": NaN}', '{"iterations": 1e999}', '{"cutout": [NaN]}'])
def test_numbers_that_json_does_not_have_are_refused(local, ready, photo, body):
    headers = {"Content-Type": "application/json"}
    url = f"/api/jobs/{upload(local, photo)}/rebuild"
    reply = local.post(url, content=body, headers=headers)
    assert reply.status_code == 422 and reply.json()["detail"][0]["msg"]


def test_an_empty_text_means_as_before(local, ready, photo, offer):
    offer(trainers=[Engine("3dgut"), Engine("brush")])
    chosen = {"trainer": "brush", "camera_method": "aliked_lightglue", "detail": "light"}
    first = upload(local, photo, **chosen)
    rebuild(local, first, engine="", camera_method="", detail="", photo_angle="", cutout=False)
    assert ready[1][1] == ready[0][1]


def test_photos_added_by_hand_start_a_new_family(local, ready, photo, outputs):
    first = upload(local, photo)
    for i in range(3, 6):
        (outputs / first / "uploads" / f"view_{i:03d}.jpg").write_bytes(photo())
    second = rebuild(local, first)
    job = listed(local, second)
    assert (job["input_count"], job["source_id"], len(ready[-1][0])) == (6, second, 6)
    # From here on the six belong together.
    assert listed(local, rebuild(local, second))["source_id"] == second


def test_an_engine_that_is_gone_is_not_replaced_by_another(local, ready, photo, offer):
    first = upload(local, photo)
    offer(trainers=[Engine("3dgut", "No graphics card."), Engine("brush")])
    reply = local.post(f"/api/jobs/{first}/rebuild", json={})
    assert reply.json()["detail"] == "3DGUT cannot be used here. No graphics card."
    assert ready[-1][1].engine == "3dgut"
    rebuild(local, first, engine="brush")


def test_limits_are_those_of_an_upload(local, photo, ready, container, configure, offer):
    first = upload(local, photo)
    container.repository.create_job("still-running.jpg")
    configure(max_active_jobs=1)
    assert local.post(f"/api/jobs/{first}/rebuild", json={}).status_code == 429
    configure(max_active_jobs=4)
    offer(trainers=[Engine("3dgut", "missing")], photo_models=[])
    assert local.post(f"/api/jobs/{first}/rebuild", json={}).status_code == 503
    assert len(ready) == 1


def test_a_folder_without_a_record_uses_the_defaults(local, ready, finished_job, outputs, photo):
    folder = finished_job("old-scene")
    for name in ("view_000.jpg", "view_001.jpg", "view_002.jpg", "notes.txt"):
        (folder / "uploads" / name).write_bytes(photo())
    second = rebuild(local, "old-scene")
    assert ready[0][1] == JobOptions(engine="3dgut") and len(ready[0][0]) == 3
    assert listed(local, "old-scene")["options"] is None
    assert listed(local, second)["source_id"] == "old-scene"
    assert not (outputs / second / "uploads" / "notes.txt").exists()


def test_old_records_still_load(container, local, ready, outputs, photo):
    """Records from before the options, the source and the note about cameras."""
    first = upload(local, photo)
    path = outputs / first / "job.json"
    record = json.loads(path.read_text())
    del record["source_id"], record["cameras_from"]
    record["options"].update(camera_method="sift_global")  # a method that was removed
    record["options"].pop("photo_angle")
    record["metrics"]["camera_method"] = "sift_global"
    path.write_text(json.dumps(record))
    container.repository._jobs.clear()
    assert listed(local, first)["source_id"] == first
    result = local.get(f"/api/result/{first}").json()
    assert (result["status"], result["options"]["iterations"]) == ("ready", 30000)
    rebuild(local, first)
    assert ready[-1][1].camera_method == "sift"


def test_the_origin_survives_a_restart(local, ready, photo, container):
    second = rebuild(local, upload(local, photo))
    job = container.jobs.get(second)
    job.cameras_from = job.source_id
    container.repository.save(job)
    read = Container.build(container.settings).jobs.get(second)
    assert (read.options, read.source_id, read.cameras_from) == (
        job.options, job.source_id, job.source_id,
    )


def test_visitors_do_not_learn_the_ids_of_other_jobs(local, remote, ready, photo, container, configure):
    first = upload(local, photo)
    second = rebuild(local, first)
    container.jobs.get(second).cameras_from = first
    assert local.get(f"/api/result/{second}").json()["cameras_from"] == first
    for path in (f"/api/result/{second}", f"/api/status/{second}"):
        assert remote.get(path).status_code == 200 and first not in remote.get(path).text
    result = remote.get(f"/api/result/{second}").json()
    assert (result["source_id"], result["cameras_from"]) == (None, None)
    assert result["options"]["engine"] == "3dgut"
    configure(api_token=TOKEN)
    headers = {"Authorization": f"Bearer {TOKEN}"}
    assert remote.get(f"/api/result/{second}", headers=headers).json()["source_id"] == first


# ----------------------------------------------------------------------
# Cameras
# ----------------------------------------------------------------------

# An engine that changes every file it gets, and may fail.
RUDE = '''
import pathlib, sys
import synthetic
data, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
files = [p for p in data.rglob("*") if p.is_file()]
assert len(files) == 15, files
for path in files:
    with open(path, "r+b") as handle: handle.write(b"changed")
(pathlib.Path(__file__).parent / "changed").write_text(str(len(files)))
if (pathlib.Path(__file__).parent / "fail").exists(): sys.exit("out of memory")
(out / "out").mkdir()
synthetic.write_ply(out / "out" / "scene.ply")
'''


@pytest.fixture
def studio(container, tmp_path, monkeypatch, program, jobs_run_at_once):
    """The whole app with stand-ins for COLMAP and Brush, and an own engine."""
    folder = tmp_path / "bin"
    colmap = program(folder, "colmap", FAKE_COLMAP)
    monkeypatch.setenv("BRUSH_PATH", program(folder, "brush", FAKE_BRUSH))
    monkeypatch.setenv("PYTHONPATH", os.path.dirname(__file__))
    monkeypatch.setattr(toolchain, "find_colmap", lambda _: colmap)
    monkeypatch.setattr(toolchain, "detect_device", lambda *_: "cpu")
    monkeypatch.setattr(
        "app.pipeline.builder.splat_to_glb", lambda ply, target, *_: target.write_bytes(b"glTF")
    )
    box = container.toolbox
    box.pipeline_dir, box.engines_dir = tmp_path / "ai", tmp_path / "engines"
    add(box.engines_dir, train=RUDE)
    box.detect()
    container.jobs._builder = Builder(box)

    messages = {}
    update = container.repository.update_status

    def listen(job_id, status, error=None, message=None):
        messages.setdefault(job_id, []).append((status.value, message))
        return update(job_id, status, error=error, message=message)

    monkeypatch.setattr(container.repository, "update_status", listen)

    class Studio:
        said = messages
        engine = box.engines_dir / "mine"
        solver = folder

        @staticmethod
        def solved():
            """How often COLMAP looked for cameras."""
            calls = (folder / "calls.txt").read_text().splitlines()
            return sum(line.startswith("mapper") for line in calls)

    return Studio


def test_the_cameras_of_the_first_build_are_used(local, studio, photo, outputs):
    first = upload(local, photo, trainer="brush", training_iterations=7000)
    before = snapshot(outputs / first)
    second = rebuild(local, first, engine="mine")
    assert studio.solved() == 1
    assert ("posing", "Using the cameras of the first build...") in studio.said[second]
    assert not any("Finding where" in (text or "") for _, text in studio.said[second])
    job = listed(local, second)
    assert (job["status"], job["cameras_from"], job["error"]) == ("ready", first, None)
    assert (job["metrics"]["camera_method"], job["metrics"]["registered_views"]) == ("sift", 12)

    # The engine changed every file it was given, and none of them was ours.
    assert (studio.engine / "changed").read_text() == "15"
    assert snapshot(outputs / first) == before
    datasets = [outputs / i / "workspace" / "dataset" for i in (first, second)]
    assert os.path.samefile(*(d / "images" / "view_000.png" for d in datasets))
    for name in ("cameras.bin", "images.bin", "points3D.bin"):
        assert not os.path.samefile(*(d / "sparse" / "0" / name for d in datasets))

    # All later builds name the job that found the cameras.
    assert listed(local, rebuild(local, second, engine="brush"))["cameras_from"] == first
    assert studio.solved() == 1


def test_another_camera_method_finds_its_own(local, studio, photo):
    first = upload(local, photo, trainer="brush", training_iterations=7000)
    learned = rebuild(local, first, camera_method="aliked_lightglue")
    assert (studio.solved(), listed(local, learned)["cameras_from"]) == (2, None)
    # Now both kinds are there, and each build takes its own.
    assert listed(local, rebuild(local, learned))["cameras_from"] == learned
    assert listed(local, rebuild(local, learned, camera_method="sift"))["cameras_from"] == first
    assert studio.solved() == 2


def test_the_method_that_worked_counts(local, studio, photo):
    """The learned method failed and SIFT found the cameras: a rebuild takes those."""
    (studio.solver / "break").touch()
    options = {"camera_method": "aliked_lightglue", "training_iterations": 7000}
    first = upload(local, photo, trainer="brush", **options)
    second = rebuild(local, first)
    assert (studio.solved(), listed(local, second)["cameras_from"]) == (1, first)
    # Asked for by name it is tried again, because COLMAP may work by now.
    (studio.solver / "break").unlink()
    third = rebuild(local, first, camera_method="aliked_lightglue")
    assert listed(local, third)["metrics"]["camera_method"] == "aliked_lightglue"
    assert studio.solved() == 2


def test_a_failed_training_still_gives_its_cameras(local, studio, photo):
    (studio.engine / "fail").touch()
    first = upload(local, photo, trainer="mine", training_iterations=7000)
    assert listed(local, first)["status"] == "failed"
    second = rebuild(local, first, engine="brush")
    assert (studio.solved(), listed(local, second)["cameras_from"]) == (1, first)
    # The first is deleted. Its name stays, so equal frames can still be told.
    assert local.delete(f"/api/jobs/{first}").status_code == 200
    third = rebuild(local, second)
    assert (studio.solved(), listed(local, third)["cameras_from"]) == (1, first)


def test_nobody_keeps_a_second_copy_of_the_photos(local, studio, photo, outputs):
    options = {"trainer": "brush", "training_iterations": 7000}
    jobs = [upload(local, photo, **options)]
    jobs.append(rebuild(local, jobs[0], engine="mine"))
    (studio.engine / "fail").touch()
    jobs.append(rebuild(local, jobs[0], engine="mine"))
    assert [listed(local, j)["status"] for j in jobs] == ["ready", "ready", "failed"]
    for job in jobs:
        folders = {path.name for path in (outputs / job / "workspace").iterdir()}
        assert folders == {"dataset", "model"}
    pictures = [p for j in jobs for p in (outputs / j).rglob("view_*.png") if p.is_file()]
    assert len(pictures) == 36 and len({p.stat().st_ino for p in pictures}) == 12


def test_queued_builds_share_what_the_first_one_finds(local, studio, photo, container):
    """The learned method fails. Nobody knew that yet when the others were queued."""
    (studio.solver / "break").touch()
    waiting = []
    run_now, container.jobs.start = container.jobs.start, waiting.append
    options = {"camera_method": "aliked_lightglue", "training_iterations": 7000}
    first = upload(local, photo, trainer="brush", **options)
    second = rebuild(local, first, engine="mine")
    third = rebuild(local, second, engine="brush")
    named = rebuild(local, first, camera_method="aliked_lightglue")
    for job_id in waiting:
        run_now(job_id)
    assert [listed(local, j)["cameras_from"] for j in (second, third, named)] == [first, first, None]
    assert studio.solved() == 2  # the last one was to try the learned method again
    metrics = [listed(local, j)["metrics"]["camera_method"] for j in waiting]
    assert metrics == ["sift"] * 4


def test_the_cameras_that_were_asked_for_come_first(local, studio, photo, container):
    """Two builds wished for the learned method, and it worked for the second one."""
    (studio.solver / "break").touch()
    options = {"camera_method": "aliked_lightglue", "training_iterations": 7000}
    first = upload(local, photo, trainer="brush", **options)
    (studio.solver / "break").unlink()
    second = rebuild(local, first, camera_method="aliked_lightglue")
    third = rebuild(local, second)
    assert listed(local, third)["cameras_from"] == second


@pytest.mark.parametrize("problem", ["odd folder", "search fails"])
def test_a_failed_search_for_cameras_costs_only_time(
    local, studio, photo, container, finished_job, monkeypatch, problem
):
    first = upload(local, photo, trainer="brush", training_iterations=7000)
    if problem == "odd folder":
        manifest = finished_job("old-thing") / "artifacts" / "scene_manifest.json"
        manifest.write_text('{"training": {"iterations": "30k"}}')
    else:
        monkeypatch.setattr(container.jobs, "_earlier_builds", lambda _: 1 / 0)
    job = listed(local, rebuild(local, first))
    assert (job["status"], job["error"]) == ("ready", None)
    assert job["cameras_from"] == (first if problem == "odd folder" else None)


def test_half_finished_cameras_are_not_used(local, studio, photo, container, outputs):
    """Stopped while COLMAP was writing: the folders look right but are not."""
    first = upload(local, photo, trainer="brush", training_iterations=7000)
    dataset = outputs / first / "workspace" / "dataset"
    assert reuse.read_camera_method(dataset) == "sift"
    (dataset / "camera_method.txt").unlink()
    container.repository.update_status(first, JobStatus.CANCELLED)
    second = rebuild(local, first)
    assert (studio.solved(), listed(local, second)["cameras_from"]) == (2, None)


def test_a_finished_build_from_before_the_note_is_used(local, studio, photo, outputs):
    first = upload(local, photo, trainer="brush", training_iterations=7000)
    (outputs / first / "workspace" / "dataset" / "camera_method.txt").unlink()
    assert listed(local, rebuild(local, first))["cameras_from"] == first
    assert studio.solved() == 1


@pytest.mark.parametrize("damage", ["images", "sparse/0/images.bin", "images/view_003.png", "disk full"])
def test_without_usable_cameras_they_are_found_again(
    local, studio, photo, outputs, monkeypatch, damage
):
    first = upload(local, photo, trainer="brush", training_iterations=7000)
    dataset = outputs / first / "workspace" / "dataset"
    if damage == "disk full":
        def full(source, target):
            if target.endswith("view_005.png"):
                raise OSError("no space left")
            os.link(source, target)

        monkeypatch.setattr(reuse, "link_or_copy", full)
    elif damage == "images":
        (dataset / "images").rename(dataset / "gone")
    else:
        (dataset / damage).unlink()
    before = snapshot(outputs / first)
    second = rebuild(local, first)
    job = listed(local, second)
    assert (job["status"], job["cameras_from"], studio.solved()) == ("ready", None, 2)
    # COLMAP writes over the pictures in its folder, which must not be links then.
    assert snapshot(outputs / first) == before


def test_other_photos_never_share_cameras(local, studio, photo):
    options = {"trainer": "brush", "training_iterations": 7000}
    upload(local, photo, **options)
    second = upload(local, photo, **options)
    assert (studio.solved(), listed(local, second)["cameras_from"]) == (2, None)


def test_a_waiting_job_says_when_its_engine_is_gone(local, studio, photo, container):
    first = upload(local, photo, trainer="mine", training_iterations=7000)
    solved, run_later = studio.solved(), []
    run_now, container.jobs.start = container.jobs.start, run_later.append
    waiting = rebuild(local, first)
    (studio.engine / "engine.toml").unlink()
    assert local.post("/api/engines/refresh").status_code == 200
    for job_id in run_later:
        run_now(job_id)
    job = listed(local, waiting)
    assert job["status"] == "failed" and 'no engine "mine"' in job["error"]
    assert studio.solved() == solved


def test_a_record_needs_only_its_old_fields():
    now = datetime.now(timezone.utc)
    old = {"id": "a", "status": "ready", "created_at": now, "updated_at": now}
    assert (Job(**old).source_id, Job(**old).cameras_from) == (None, None)
