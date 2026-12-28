import asyncio

import pytest
from conftest import TOKEN

from app.domain.engine import Engine
from app.domain.job import JobStatus

OPERATOR_ROUTES = [
    ("POST", "/api/upload"),
    ("POST", "/api/drafts"),
    ("POST", "/api/drafts/abc/photos"),
    ("POST", "/api/drafts/abc/submit"),
    ("GET", "/api/jobs"),
    ("POST", "/api/jobs/scene-1/model"),
    ("POST", "/api/jobs/scene-1/rebuild"),
    ("POST", "/api/engines/refresh"),
    ("DELETE", "/api/jobs/scene-1"),
    ("POST", "/api/cancel/scene-1"),
    ("GET", "/api/logs"),
    ("POST", "/api/viser/scene-1/start"),
    ("POST", "/api/viser/stop"),
    ("GET", "/api/viser/status"),
    ("GET", "/api/viser/log"),
]


@pytest.mark.parametrize(("method", "path"), OPERATOR_ROUTES)
def test_remote_visitor_cannot_operate_the_server(remote, configure, method, path):
    assert remote.request(method, path).status_code == 403
    configure(api_token=TOKEN)
    assert remote.request(method, path).status_code == 401
    wrong = {"Authorization": "Bearer nope"}
    assert remote.request(method, path, headers=wrong).status_code == 401


@pytest.mark.parametrize("path", ["/api/jobs/scene-1/rebuild", "/api/jobs/scene-1/model"])
@pytest.mark.parametrize("declared", [True, False])
def test_a_large_body_is_refused_before_it_is_read(remote, configure, path, declared):
    """These routes read their body before they know who sends it."""
    configure(api_token=TOKEN)
    taken, sent = 0, []
    headers = [(b"host", b"api.example.com"), (b"content-type", b"application/json")]
    if declared:
        headers.append((b"content-length", b"600000000"))

    async def receive():
        nonlocal taken
        taken += 1
        assert taken < 100
        return {"type": "http.request", "body": b" " * 10_000, "more_body": True}

    async def send(message):
        sent.append(message)

    scope = {
        "type": "http", "method": "POST", "path": path, "raw_path": path.encode(),
        "query_string": b"", "headers": headers, "client": ("203.0.113.9", 5000),
        "server": ("api.example.com", 443), "scheme": "https", "http_version": "1.1", "root_path": "",
    }
    asyncio.run(remote.app(scope, receive, send))
    assert sent[0]["status"] == 413 and b"too large" in sent[1]["body"]
    assert taken <= (0 if declared else 7)


def test_token_grants_access(remote, configure):
    configure(api_token=TOKEN)
    headers = {"Authorization": f"Bearer {TOKEN}"}
    assert remote.get("/api/jobs", headers=headers).json() == {"jobs": []}


def test_token_is_also_needed_locally_once_set(local, configure):
    assert local.get("/api/jobs").status_code == 200
    configure(api_token=TOKEN)
    assert local.get("/api/jobs").status_code == 401


@pytest.mark.parametrize(
    "headers",
    [
        {"X-Forwarded-For": "203.0.113.9"},
        {"Forwarded": "for=203.0.113.9"},
        {"Host": "tunnel.example.com"},
    ],
)
def test_tunnels_do_not_count_as_local(local, headers):
    assert local.get("/api/jobs", headers=headers).status_code == 403


def test_other_websites_cannot_post_to_localhost(local):
    evil = {"Origin": "https://evil.example"}
    vite = {"Origin": "http://localhost:5174"}
    assert local.post("/api/viser/stop", headers=evil).status_code == 403
    assert local.post("/api/viser/stop", headers=vite).status_code == 200


@pytest.mark.parametrize("job_id", ["%2e%2e", "%2e", "..%5c..", "a%00b", "C%3a"])
def test_job_id_cannot_leave_the_outputs_folder(local, outputs, job_id):
    keep = outputs.parent / "important.txt"
    keep.write_text("keep me")
    for method, path in [
        ("DELETE", "/api/jobs/{}"),
        ("POST", "/api/viser/{}/start"),
        ("POST", "/api/jobs/{}/rebuild"),
        ("GET", "/api/result/{}"),
        ("GET", "/outputs/{}/important.txt"),
    ]:
        assert local.request(method, path.format(job_id)).status_code in (404, 422)
    assert keep.read_text() == "keep me"
    assert outputs.is_dir()


def test_symlinked_job_folder_is_not_followed(local, ready, outputs, tmp_path):
    target = tmp_path / "elsewhere"
    target.mkdir()
    (target / "file.txt").write_text("keep me")
    (outputs / "link").symlink_to(target, target_is_directory=True)
    assert local.delete("/api/jobs/link").status_code == 404
    assert local.post("/api/jobs/link/rebuild").status_code == 404
    assert (target / "file.txt").exists()


def test_visitor_with_the_id_sees_the_scene_but_not_the_photos(remote, finished_job):
    finished_job()
    assert remote.get("/api/result/scene-1").status_code == 200
    assert remote.get("/outputs/scene-1/artifacts/scene.ply").content == b"ply"
    assert remote.get("/outputs/scene-1/artifacts/renders/view_000.png").status_code == 200
    for private in (
        "uploads/view_000.jpg",
        "viser.log",
        "job.json",
        "artifacts/renders/%2e%2e/%2e%2e/viser.log",
    ):
        assert remote.get(f"/outputs/scene-1/{private}").status_code == 404


def test_operator_can_read_every_file_of_a_job(local, finished_job):
    finished_job()
    assert local.get("/outputs/scene-1/viser.log").text == "private log"
    assert local.get("/outputs/scene-1/%2e%2e/%2e%2e/x").status_code == 404


def test_server_paths_are_hidden_from_visitors(local, remote, container, offer):
    secret = "/srv/private/3dgrut is missing"
    offer(trainers=[Engine("3dgut", secret)], engine_problems={"mine": secret})
    job = container.repository.create_job("a.jpg")
    container.repository.update_status(job.id, JobStatus.FAILED, error=secret, message=secret)

    for path in ("/health", f"/api/status/{job.id}", f"/api/result/{job.id}"):
        assert secret not in remote.get(path).text
        assert secret in local.get(path).text


def test_health_tells_the_app_what_it_may_do(local, remote, configure):
    assert local.get("/health").json()["access"] == "granted"
    assert remote.get("/health").json()["access"] == "local_only"
    configure(api_token=TOKEN)
    assert remote.get("/health").json()["access"] == "token_required"
    assert remote.get("/health").json()["limits"]["max_images"] == 100
