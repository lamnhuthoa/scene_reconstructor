import io

import pytest
from PIL import Image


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
    job, _, *choices = ready[0]
    assert (job, *choices) == (job_id, 7000, "sift", "3dgrt")


def test_engines_can_be_chosen_only_when_available(local, ready, photo):
    files = as_files(*[photo()] * 3)
    chosen = {"camera_method": "aliked_lightglue", "trainer": "3dgut"}
    assert local.post("/api/upload", files=files, data=chosen).status_code == 200
    assert ready[0][3:] == ("aliked_lightglue", "3dgut")
    for bad in ({"trainer": "brush"}, {"camera_method": "sift_global"}, {"trainer": "$(id)"}):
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
    monkeypatch.setattr("app.services.upload_service._FORM_OVERHEAD", 0)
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


def test_too_many_active_jobs(local, ready, photo, configure):
    configure(max_active_jobs=1)
    files = as_files(*[photo()] * 3)
    assert local.post("/api/upload", files=files).status_code == 200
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
