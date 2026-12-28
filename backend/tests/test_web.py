"""The web app served by the backend, as in the Docker image."""

import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.container import Container
from app.core.config import REPO_ROOT, Settings
from app.main import create_app
from app.web import HEADERS


@pytest.fixture
def web(tmp_path):
    folder = tmp_path / "web"
    (folder / "assets").mkdir(parents=True)
    (folder / "index.html").write_text("<title>The app</title>")
    (folder / "assets" / "index-1.js").write_text("run()")
    (tmp_path / "secret.txt").write_text("secret")
    settings = Settings(outputs_dir=tmp_path / "outputs", photo_guard=False,
                        auto_clone_pipeline=False, web_dir=folder, api_token="x" * 32)
    return TestClient(create_app(Container.build(settings)))


@pytest.mark.parametrize("page", ["/", "/jobs", "/view/some-job", "/engines/new"])
def test_every_page_gets_the_app(web, page):
    answer = web.get(page)
    assert answer.status_code == 200 and "The app" in answer.text
    assert answer.headers["cache-control"] == "no-cache"
    assert "frame-ancestors 'none'" in answer.headers["content-security-policy"]


def test_files_are_served_and_missing_ones_are_not_pages(web):
    assert web.get("/assets/index-1.js").text == "run()"
    for missing in ("/assets/index-2.js", "/api/nothing", "/outputs/nothing", "/icons/no.png"):
        assert web.get(missing).status_code == 404, missing


@pytest.mark.parametrize("path", ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/%2e%2e/%2e%2e/secret.txt",
                                  "/..%2fsecret.txt", "//etc/passwd"])
def test_nothing_outside_the_folder_is_served(web, path):
    answer = web.get(path)
    assert "secret" not in answer.text and "root:" not in answer.text


def test_the_api_still_answers_and_still_asks_for_the_key(web):
    assert web.get("/health").json()["access"] == "token_required"
    assert web.get("/api/jobs").status_code == 401
    assert web.get("/docs").status_code == 200


def test_a_folder_without_the_app_is_refused(tmp_path):
    settings = Settings(outputs_dir=tmp_path, web_dir=tmp_path / "nothing", photo_guard=False)
    with pytest.raises(RuntimeError):
        create_app(Container.build(settings))


def test_the_headers_are_those_of_the_published_app():
    text = (REPO_ROOT / "frontend" / "public" / "_headers").read_text()
    for name, value in HEADERS.items():
        assert f"{name}: {value}" in text


def test_the_version_is_the_same_everywhere():
    version = (REPO_ROOT / "VERSION").read_text().strip()
    assert re.fullmatch(r"\d+\.\d+\.\d+", version)
    package = json.loads((REPO_ROOT / "frontend" / "package.json").read_text())
    assert package["version"] == version
    assert f"## [{version}]" in Path(REPO_ROOT / "CHANGELOG.md").read_text()
