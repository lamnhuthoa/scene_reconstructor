import io

import pytest
from PIL import Image

from app.pipeline.photo_guard import PhotoGuard


def as_files(*contents, name="photo.jpg"):
    return [("files", (name, content, "image/jpeg")) for content in contents]


def test_upload_stores_images_under_safe_names(local, ready, outputs, photo):
    files = [
        ("files", ("../../evil.sh", photo(), "image/jpeg")),
        ("files", ("b.jpg", photo("PNG"), "image/jpeg")),
        ("files", ("c", photo("WEBP"), "text/plain")),
    ]
    response = local.post("/api/upload", files=files, data={"training_iterations": "7000"})
    assert response.status_code == 200
    job_id = response.json()["job_id"]
    names = sorted(p.name for p in (outputs / job_id / "uploads").iterdir())
    assert names == ["view_000.jpg", "view_001.png", "view_002.webp"]
    photos, options = ready[0]
    assert [p.name for p in photos] == names
    assert (options.iterations, options.camera_method, options.engine) == (7000, "sift", "3dgut")
    assert local.get(f"/api/status/{job_id}").json()["status"] == "ready"


def test_engines_can_be_chosen_only_when_available(local, ready, photo):
    files = as_files(*[photo()] * 3)
    chosen = {"camera_method": "aliked_lightglue", "trainer": "3dgut"}
    assert local.post("/api/upload", files=files, data=chosen).status_code == 200
    assert (ready[0][1].camera_method, ready[0][1].engine) == ("aliked_lightglue", "3dgut")
    for bad in ({"trainer": "brush"}, {"trainer": "3dgrt"}, {"camera_method": "sift_global"}, {"trainer": "$(id)"}):
        assert local.post("/api/upload", files=files, data=bad).status_code == 400
    assert len(ready) == 1


def test_thumbnail_has_no_photo_metadata(local, ready, photo):
    exif = Image.Exif()
    exif[0x010F] = "SecretCamera"
    tagged = photo(exif=exif)
    assert b"SecretCamera" in tagged
    job_id = local.post("/api/upload", files=as_files(tagged, tagged, tagged)).json()["job_id"]
    preview = local.get(f"/outputs/{job_id}/thumbnail.webp").content
    assert not Image.open(io.BytesIO(preview)).getexif()
    assert b"SecretCamera" not in preview


@pytest.mark.parametrize(
    ("files", "status"),
    [
        (lambda p: as_files(p(), p()), 400),
        (lambda p: as_files(p(), p(), b"<script>alert(1)</script>"), 400),
        (lambda p: as_files(p(), p(), p("GIF")), 400),
    ],
)
def test_rejected_upload_leaves_nothing_behind(local, ready, outputs, photo, files, status):
    assert local.post("/api/upload", files=files(photo)).status_code == status
    assert list(outputs.iterdir()) == []
    assert ready == []


def test_limits(local, ready, outputs, photo, configure):
    configure(max_images=3)
    assert local.post("/api/upload", files=as_files(*[photo()] * 4)).status_code == 400
    configure(max_image_bytes=50)
    assert local.post("/api/upload", files=as_files(*[photo()] * 3)).status_code == 413
    assert list(outputs.iterdir()) == []


def test_body_limit_applies_without_a_declared_length(local, ready, outputs, monkeypatch, configure):
    configure(max_upload_bytes=1000)
    monkeypatch.setattr("app.services.uploads._FORM_OVERHEAD", 0)
    sent = 0

    def body():
        nonlocal sent
        yield b'--x\r\nContent-Disposition: form-data; name="files"; filename="a.jpg"\r\n\r\n'
        for _ in range(100):
            sent += 1
            yield b"0" * 500

    headers = {"Content-Type": "multipart/form-data; boundary=x"}
    assert local.post("/api/upload", content=body(), headers=headers).status_code == 413
    assert list(outputs.iterdir()) == []


def test_too_many_active_jobs(local, ready, photo, configure, container):
    configure(max_active_jobs=1)
    files = as_files(*[photo()] * 3)
    container.repository.create_job("still-running.jpg")
    assert local.post("/api/upload", files=files).status_code == 429


def test_upload_is_refused_while_the_runtime_is_missing(local, outputs, photo):
    response = local.post("/api/upload", files=as_files(*[photo()] * 3))
    assert response.status_code == 503
    assert list(outputs.iterdir()) == []


def test_bad_iterations(local, ready, photo):
    for value in ("1", "abc"):
        data = {"training_iterations": value}
        response = local.post("/api/upload", files=as_files(*[photo()] * 3), data=data)
        assert response.status_code == 400


def test_photos_can_arrive_in_batches(local, ready, outputs, photo):
    draft = local.post("/api/drafts").json()["draft_id"]
    for expected in (2, 4):
        files = as_files(photo(), photo("PNG"))
        reply = local.post(f"/api/drafts/{draft}/photos", files=files)
        assert reply.json() == {"photos": expected}
    assert list(outputs.iterdir()) == []

    reply = local.post(f"/api/drafts/{draft}/submit", data={"trainer": "3dgut"})
    assert reply.status_code == 200, reply.text
    photos, options = ready[0]
    assert [p.suffix for p in photos] == [".jpg", ".png", ".jpg", ".png"]
    assert options.engine == "3dgut"
    assert local.post(f"/api/drafts/{draft}/submit").status_code == 404


def test_batches_share_the_limits(local, ready, photo, configure):
    configure(max_images=3)
    draft = local.post("/api/drafts").json()["draft_id"]
    url = f"/api/drafts/{draft}/photos"
    assert local.post(url, files=as_files(photo(), photo())).status_code == 200
    assert local.post(url, files=as_files(photo(), photo())).status_code == 400
    assert local.post(url, files=as_files(b"not a photo")).status_code == 400
    assert local.post(f"/api/drafts/{draft}/submit").status_code == 400
    assert ready == []


def test_too_many_open_drafts(local, ready):
    codes = [local.post("/api/drafts").status_code for _ in range(10)]
    assert codes == [200] * 8 + [429] * 2


def test_background_removal_needs_its_tool(local, ready, photo, container):
    files, wanted = as_files(*[photo()] * 3), {"cutout": "true", "detail": "light"}
    container.toolbox.segmenter = None
    assert local.post("/api/upload", files=files, data=wanted).status_code == 400
    container.toolbox.segmenter = object()
    assert local.post("/api/upload", files=files, data=wanted).status_code == 200
    assert (ready[0][1].cutout, ready[0][1].detail) == (True, "light")
    assert local.post("/api/upload", files=files, data={"detail": "huge"}).status_code == 400
    assert local.post("/api/upload", files=files, data={"photo_angle": "up"}).status_code == 400


def red():
    buffer = io.BytesIO()
    Image.new("RGB", (32, 24), "red").save(buffer, "PNG")
    return buffer.getvalue()


def test_sexual_photos_are_refused_and_nothing_is_kept(local, ready, outputs, photo):
    reply = local.post("/api/upload", files=as_files(photo(), photo(), red()))
    assert reply.status_code == 422 and "None of these photos were kept" in reply.json()["detail"]
    draft = local.post("/api/drafts").json()["draft_id"]
    assert local.post(f"/api/drafts/{draft}/photos", files=as_files(photo(), red())).status_code == 422
    assert local.post(f"/api/drafts/{draft}/submit").status_code == 400  # still empty
    assert list(outputs.iterdir()) == [] and ready == []


def test_no_photo_gets_in_while_the_check_cannot_run(local, ready, outputs, photo, container, tmp_path, monkeypatch):
    monkeypatch.setattr("app.pipeline.photo_guard.MODEL_URL", (tmp_path / "missing").as_uri())
    container.guard = PhotoGuard(tmp_path / "cache")
    assert local.post("/api/upload", files=as_files(*[photo()] * 3)).status_code == 503
    # A changed file is refused as well.
    (tmp_path / "changed").write_bytes(b"not the model")
    monkeypatch.setattr("app.pipeline.photo_guard.MODEL_URL", (tmp_path / "changed").as_uri())
    assert local.post("/api/upload", files=as_files(*[photo()] * 3)).status_code == 503
    assert list(outputs.iterdir()) == [] and list((tmp_path / "cache").iterdir()) == []


def test_the_check_can_be_switched_off(local, ready, container):
    container.guard = None
    assert local.get("/health").json()["photo_guard"] is False
    assert local.post("/api/upload", files=as_files(*[red()] * 3)).status_code == 200
