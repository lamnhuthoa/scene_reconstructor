"""Build two things in a running container, from photos to a GLB, and look at the results.

Runs inside the container, which may have no network at all:

    docker exec CONTAINER python /smoke/smoke_test.py

It needs the folder ``docker/smoke_engines`` as ``/app/engines``.
"""

import io
import json
import struct
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import numpy as np
from PIL import Image

BASE = "http://127.0.0.1:8002"
KEY = Path("/data/access-key").read_text().strip()


def call(path: str, data: bytes | None = None, key: str | None = KEY, kind: str = "") -> tuple[int, bytes]:
    request = urllib.request.Request(BASE + path, data=data)
    if key:
        request.add_header("Authorization", f"Bearer {key}")
    if kind:
        request.add_header("Content-Type", kind)
    try:
        with urllib.request.urlopen(request, timeout=300) as answer:
            return answer.status, answer.read()
    except urllib.error.HTTPError as problem:
        return problem.code, problem.read()


def texture(size: int, seed: int) -> np.ndarray:
    """Spots of many sizes, which COLMAP can find again from another side."""
    rng = np.random.default_rng(seed)
    total = np.zeros((size, size, 3), np.float32)
    for cells in (8, 24, 64, 160):
        small = Image.fromarray(rng.integers(0, 256, (cells, cells, 3), np.uint8))
        total += np.asarray(small.resize((size, size), Image.Resampling.BICUBIC), np.float32)
    total -= total.min()
    return (total / total.max() * 255).astype(np.uint8)


def photos(count: int = 12, width: int = 480, height: int = 360) -> list[bytes]:
    """A spotted box on a spotted floor, photographed from a half circle."""
    floor, sides = texture(1024, 1), texture(1024, 2)
    result = []
    for angle in np.linspace(0, np.pi * 0.9, count):
        camera = np.array([3.2 * np.cos(angle), 3.2 * np.sin(angle), 1.9])
        ahead = np.array([0, 0, 0.4]) - camera
        ahead /= np.linalg.norm(ahead)
        right = np.cross(ahead, [0, 0, 1])
        right /= np.linalg.norm(right)
        down = np.cross(ahead, right)
        row, column = np.mgrid[:height, :width]
        ray = (ahead + right * ((column - width / 2) / 420)[..., None] + down * ((row - height / 2) / 420)[..., None])
        with np.errstate(divide="ignore", invalid="ignore"):
            far = np.where(ray[..., 2] < 0, -camera[2] / ray[..., 2], np.inf)
            low, high = (np.array([-0.5, -0.5, 0]) - camera) / ray, (np.array([0.5, 0.5, 1]) - camera) / ray
        enter = np.minimum(low, high)
        near, leave = enter.max(2), np.maximum(low, high).min(2)
        box = (near < leave) & (near > 0) & (near < far)
        place = camera + ray * np.where(box, near, np.where(np.isfinite(far), far, 0))[..., None]
        axis = enter.argmax(2)
        u = np.where(axis == 0, place[..., 1], place[..., 0]) + axis * 0.31
        v = np.where(axis == 2, place[..., 1], place[..., 2])
        on_box = sides[(v * 500).astype(int) % 1024, (u * 500).astype(int) % 1024]
        on_floor = floor[(place[..., 1] * 200).astype(int) % 1024, (place[..., 0] * 200).astype(int) % 1024]
        picture = np.where(box[..., None], on_box, on_floor)
        picture[~box & (~np.isfinite(far) | (np.abs(place[..., :2]).max(2) > 2.5))] = 200
        buffer = io.BytesIO()
        Image.fromarray(picture.astype(np.uint8)).save(buffer, "JPEG", quality=95)
        result.append(buffer.getvalue())
    return result


def build(files: list[bytes], **options: str) -> str:
    """Upload, wait, and return the id of the finished job."""
    border = uuid.uuid4().hex
    body = b""
    for name, value in options.items():
        body += f'--{border}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
    for index, data in enumerate(files):
        body += (f'--{border}\r\nContent-Disposition: form-data; name="files"; filename="{index:02}.jpg"\r\n'
                 "Content-Type: image/jpeg\r\n\r\n").encode() + data + b"\r\n"
    body += f"--{border}--\r\n".encode()
    status, answer = call("/api/upload", body, kind=f"multipart/form-data; boundary={border}")
    assert status == 200, answer
    job = json.loads(answer)["job_id"]
    began = time.time()
    while time.time() - began < 1200:
        state = json.loads(call(f"/api/status/{job}")[1])
        if state["status"] in ("ready", "failed", "cancelled"):
            break
        time.sleep(3)
    assert state["status"] == "ready", (state, call("/api/logs")[1].decode()[-3000:])
    print(f"  {state['status']} after {time.time() - began:.0f} s")
    return job


def check_glb(job: str) -> dict:
    status, data = call(f"/api/download/{job}?format=glb")
    assert status == 200 and data[:4] == b"glTF", status
    length = struct.unpack("<I", data[12:16])[0]
    document = json.loads(data[20 : 20 + length])
    print(f"  GLB with {len(data) / 1e6:.1f} MB")
    return document


def main() -> None:
    print("Pages and access")
    status, page = call("/view/anything", key=None)
    assert status == 200 and b'id="root"' in page
    assert call("/api/jobs", key=None)[0] == 401
    assert call("/api/jobs", key="x" * 43)[0] == 401
    assert call("/api/jobs")[0] == 200

    print("What is installed")
    engines = json.loads(call("/health")[1])["engines"]
    state = {engine["id"]: engine["available"] for group in engines.values() for engine in group}
    print(" ", state)
    for engine in ("brush", "sift", "aliked_lightglue", "relief", "smoke_brush"):
        assert state.get(engine), f"{engine} is not ready"

    pictures = photos()
    print("One photo to a model")
    check_glb(build(pictures[:1], trainer="relief"))

    print("Twelve photos to a scene: COLMAP, Brush, GLB, and two photos to measure it with")
    job = build(pictures, trainer="smoke_brush", detail="light", measure="true")
    status, scene = call(f"/api/download/{job}?format=ply")
    assert status == 200 and scene.startswith(b"ply")
    material = check_glb(job)["materials"][0]
    assert "normalTexture" in material and "baseColorTexture" in material["pbrMetallicRoughness"]

    status, score = call(f"/outputs/{job}/artifacts/score.json")
    assert status == 200, status
    score = json.loads(score)
    print(f"  PSNR {score['psnr']}, SSIM {score['ssim']}")
    assert [len(score["photos"]), score["trained_on"]] == [2, 10] and score["psnr"] > 5
    drawing, photo = (f"/outputs/{job}/artifacts/{score['photos'][0][part]}" for part in ("scene", "photo"))
    assert call(drawing)[0] == 200 and call(photo)[0] == 200
    assert call(photo, key=None)[0] in (401, 404)

    print("Background removal")
    sys.path.insert(0, "/app/backend")
    from app.pipeline.cutout import RembgSegmenter

    Path("/tmp/one.jpg").write_bytes(pictures[0])
    assert RembgSegmenter().mask(Path("/tmp/one.jpg")).shape == (360, 480)
    print("All good")


if __name__ == "__main__":
    main()
