"""Measuring a scene with photos that were kept out of its training."""

import json
import struct

import numpy as np
import pytest
import synthetic
from PIL import Image
from test_pipeline import build, photos, quick_glb, tools  # noqa: F401 - fixtures

from app.domain.errors import JobCancelledError, PipelineError
from app.pipeline import hold_out, score, splat_render
from app.pipeline.colmap_model import View, read_views
from app.pipeline.ply import read_points
from app.pipeline.splat_render import SH_0, Splats, draw, harmonic_basis

FRONT = View("a.jpg", np.eye(3), np.zeros(3), (60, 40), (50.0, 50.0), (30.0, 20.0))


def splats(places, spread, opacity, colour) -> Splats:
    flat = (np.asarray(colour, np.float32) - 0.5) / SH_0
    return Splats(
        np.asarray(places, np.float32), np.asarray(spread, np.float32),
        np.asarray(opacity, np.float32), flat[:, None, :].astype(np.float32),
    )


def slowly(scene: Splats, view: View, size) -> np.ndarray:
    """The same picture from the formulas, one splat and one pixel at a time."""
    width, height = size
    picture, light = np.zeros((height, width, 3)), np.ones((height, width))
    local = scene.places.astype(float) @ view.rotation.T + view.translation
    for i in np.argsort(local[:, 2], kind="stable"):
        x, y, z = local[i]
        if z <= 0.01:
            continue
        aside, below = np.clip(x / z, -0.78, 0.78), np.clip(y / z, -0.52, 0.52)  # 1.3 times the half picture
        slope = np.array([[50 / z, 0, -50 * aside / z], [0, 50 / z, -50 * below / z]])
        spread = slope @ view.rotation @ scene.spread[i].astype(float) @ view.rotation.T @ slope.T
        colour = np.maximum(scene.harmonics[i, 0] * SH_0 + 0.5, 0)
        for row in range(height):
            for column in range(width):
                d = np.array([column + 0.5 - 50 * x / z - 30, row + 0.5 - 50 * y / z - 20])
                distance = d @ np.linalg.solve(spread, d)
                if distance < 9:
                    alpha = scene.opacity[i] * np.exp(-0.5 * distance)
                    picture[row, column] += light[row, column] * alpha * colour
                    light[row, column] *= 1 - alpha
    return np.minimum(picture, 1)


@pytest.mark.parametrize("batch", [1, 500, 4_000_000])
def test_splats_are_drawn_as_the_formulas_say(monkeypatch, batch):
    """Overlapping, turned, stretched, behind each other, at the edge, and behind the camera."""
    monkeypatch.setattr(splat_render, "_BATCH", batch)
    random = np.random.default_rng(3)
    axes = random.normal(size=(25, 3, 3)) * 0.12
    places = np.c_[random.uniform(-1.4, 1.4, (25, 2)), random.uniform(1.5, 4, 25)]
    places[0, 2] = -2
    turn = np.linalg.qr(random.normal(size=(3, 3)))[0]
    turn *= np.sign(np.linalg.det(turn))
    scene = splats(places @ turn, turn.T @ (axes @ axes.transpose(0, 2, 1)) @ turn,
                   random.uniform(0.2, 0.99, 25), random.uniform(0, 1, (25, 3)))
    view = View("a.jpg", turn.T, np.zeros(3), (60, 40), (50.0, 50.0), (30.0, 20.0))
    assert np.abs(draw(scene, view, (60, 40)) - slowly(scene, view, (60, 40))).max() < 0.01


def test_one_splat_has_the_right_place_size_and_strength():
    scene = splats([[0, 0, 5]], [np.eye(3) * 0.4**2], [0.8], [[1, 0.5, 0]])
    picture = draw(scene, FRONT, (60, 40))
    row, column = np.mgrid[:40, :60] + 0.5
    wanted = 0.8 * np.exp(-0.5 * ((column - 30) ** 2 + (row - 20) ** 2) / (50 * 0.4 / 5) ** 2)
    wanted[np.hypot(column - 30, row - 20) >= 12] = 0
    assert np.abs(picture[..., 0] - wanted).max() < 0.005
    assert np.abs(picture[..., 1] - wanted / 2).max() < 0.005 and picture[..., 2].max() < 1e-5
    # A picture of half the size shows the same thing.
    assert draw(scene, FRONT, (30, 20))[10, 15, 0] == pytest.approx(picture[20:22, 30:32, 0].mean(), abs=0.015)


def test_a_splat_beside_the_camera_does_not_cover_everything():
    """Its ellipse would be stretched without end, in front of all others."""
    scene = splats([[0, 0, 5], [6, 0, 0.1]], [np.eye(3) * 0.4**2] * 2, [0.9, 0.99], [[1, 0, 0], [0, 1, 0]])
    picture = draw(scene, FRONT, (60, 40))
    assert picture[20, 30, 0] > 0.8 and picture[20, 30, 1] < 0.05


def test_nothing_to_see_is_black():
    scene = splats([[0, 0, -5], [90, 0, 5]], [np.eye(3) * 0.01] * 2, [0.9, 0.9], [[1, 1, 1]] * 2)
    assert not draw(scene, FRONT, (60, 40)).any()


def test_colours_change_with_the_direction_as_splat_files_mean_it():
    i = np.arange(20000) + 0.5
    up, turn = 1 - 2 * i / len(i), np.pi * (1 + 5**0.5) * i
    ring = np.sqrt(1 - up * up)
    basis = harmonic_basis(np.stack([ring * np.cos(turn), ring * np.sin(turn), up], 1), 16)
    assert np.allclose(basis.T @ basis / len(i) * 4 * np.pi, np.eye(16), atol=2e-3)
    # The signs of the code that came with the paper.
    x, y, z = np.eye(3)
    assert [harmonic_basis(d[None], 4)[0, k] > 0 for d, k in ((y, 1), (z, 2), (x, 3))] == [False, True, False]


def test_reads_the_values_of_a_ply_in_their_order(tmp_path):
    synthetic.write_ply(tmp_path / "a.ply", 10, 5)
    points = read_points(tmp_path / "a.ply")
    kind = points.dtype.descr + [(f"f_rest_{i}", "<f4") for i in range(9)]
    table = np.zeros(len(points), kind)
    for name in points.dtype.names:
        table[name] = points[name]
    for i in range(9):
        table[f"f_rest_{i}"] = i
    table["x"][0], table["opacity"][1] = np.nan, -20
    scene = Splats.from_points(table)
    assert scene.harmonics.shape == (13, 4, 3)  # the broken one and the invisible one are gone
    assert scene.harmonics[0, 1:].tolist() == [[0, 3, 6], [1, 4, 7], [2, 5, 8]]
    with pytest.raises(ValueError, match="no opacity"):
        Splats.from_points(table[["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2",
                                  *(f"scale_{i}" for i in range(3)), *(f"rot_{i}" for i in range(4))]])
    with pytest.raises(ValueError, match="fits no degree"):
        Splats.from_points(table[[name for name in table.dtype.names if name != "f_rest_8"]])


def test_the_work_can_be_stopped(monkeypatch):
    def stop():
        raise JobCancelledError

    with pytest.raises(JobCancelledError):
        draw(splats([[0, 0, 5]], [np.eye(3)], [0.9], [[1, 1, 1]]), FRONT, (60, 40), stop)


def test_equal_pictures_have_the_best_score():
    picture = np.random.default_rng(1).random((40, 50, 3), np.float32)
    assert score.compare(picture, picture) == (100, pytest.approx(1))
    psnr, ssim = score.compare(np.clip(picture + 0.1, 0, None), picture)
    assert psnr == pytest.approx(20) and 0.5 < ssim < 1


def test_every_eighth_photo_is_kept_out(tmp_path):
    synthetic.write_dataset(tmp_path / "data", 20)
    views = read_views(tmp_path / "data" / "sparse" / "0")
    held = hold_out.choose(views[::-1])
    assert [view.name for view in held] == ["view_000.png", "view_008.png", "view_016.png"]
    assert hold_out.choose(views[:11]) == []


def test_the_training_gets_a_whole_dataset_without_them(tmp_path):
    data = tmp_path / "data"
    synthetic.write_dataset(data, 12)
    model = data / "sparse" / "0"
    for extra in ("rigs.bin", "frames.bin"):  # of COLMAP 4, they name every photo
        (model / extra).write_bytes(b"\1")

    def point(number, *seen_by):
        track = [value for photo in seen_by for value in (photo, 0)]
        return struct.pack("<Q3d3BdQ", number, 1, 2, 3, 9, 8, 7, 0.5, len(seen_by)) + struct.pack(
            f"<{len(track)}i", *track
        )

    # Photos 1 and 9 are kept out, so only one photo shows the second point.
    (model / "points3D.bin").write_bytes(struct.pack("<Q", 2) + point(5, 1, 2, 3) + point(6, 1, 4, 9))
    images = (model / "images.bin").read_bytes()
    marked = images.replace(struct.pack("<2dq", 0, 0, -1), struct.pack("<2dq", 0, 0, 6))
    (model / "images.bin").write_bytes(marked)

    target = hold_out.without(data, {"view_000.png", "view_008.png"}, tmp_path / "less")
    left = read_views(target / "sparse" / "0")
    names = sorted(view.name for view in left)
    assert len(names) == 10 and names == sorted(p.name for p in (target / "images").iterdir())
    assert sorted(p.name for p in (target / "sparse" / "0").iterdir()) == ["cameras.bin", "images.bin", "points3D.bin"]
    assert (target / "sparse" / "0" / "points3D.bin").read_bytes() == struct.pack("<Q", 1) + point(5, 2, 3)
    assert struct.pack("<2dq", 0, 0, 6) not in (target / "sparse" / "0" / "images.bin").read_bytes()
    assert (model / "images.bin").read_bytes() == marked  # the original stays


def test_a_build_measures_itself(tools, quick_glb, photos, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.setenv("EXPECTED_PHOTOS", "10")
    job = tmp_path / "job"
    result, steps = build(tools, photos, job, measure=True, cutout=True)
    data = json.loads((job / "artifacts" / "score.json").read_text())
    assert (result.score.psnr, result.score.ssim, result.score.photos) == (data["psnr"], data["ssim"], 2)
    assert [row["name"] for row in data["photos"]] == ["view_000.png", "view_008.png"]
    assert data["trained_on"] == 10 and data["psnr"] > 15 and data["ssim"] > 0.5
    for kind in ("scene", "photo"):
        picture = np.asarray(Image.open(job / "artifacts" / data["photos"][0][kind]))
        # Measured with the room, which the cut-out removes afterwards.
        assert picture[100, 100].argmax() == 0 and picture[5, 5].argmax() == 1
    assert "on 10 of 3 photos" in steps[1][1] and "2 photos it has not seen" in steps[2][1]
    assert not list((job / "workspace").glob("*_dataset"))


def test_a_build_does_not_measure_itself_unless_asked(tools, quick_glb, photos, tmp_path):  # noqa: F811
    result, _ = build(tools, photos, tmp_path / "job")
    assert result.score is None and not (tmp_path / "job" / "artifacts" / "score.json").exists()


def test_a_scene_that_cannot_be_measured_is_kept(tools, quick_glb, photos, tmp_path, monkeypatch, caplog):  # noqa: F811
    monkeypatch.setattr(hold_out, "FEWEST", 99)
    result, _ = build(tools, photos, tmp_path / "job", measure=True)
    assert result.score is None and "Only 12 photos were placed" in caplog.text
    synthetic.write_dataset(tmp_path / "other" / "workspace" / "dataset", 3)
    with pytest.raises(PipelineError, match="too few photos"):
        score.measure(tmp_path / "other")
    assert score.read_score(tmp_path / "other") is None


def test_measuring_over_the_api(ready, local, remote, container, photo):
    def files(count):
        return [("files", (f"{n}.jpg", photo(size=(32 + n, 24)), "image/jpeg")) for n in range(count)]

    few = local.post("/api/upload", files=files(3), data={"measure": "true"})
    assert few.status_code == 400 and "12" in few.json()["detail"]
    reply = local.post("/api/upload", files=files(12), data={"measure": "true"})
    assert reply.status_code == 200, reply.text
    first = reply.json()["job_id"]
    assert ready[-1][1].measure is True
    local.post(f"/api/jobs/{first}/rebuild", json={})
    assert ready[-1][1].measure is True
    local.post(f"/api/jobs/{first}/rebuild", json={"measure": False})
    assert ready[-1][1].measure is False
    plain = local.post("/api/upload", files=files(3)).json()["job_id"]
    assert ready[-1][1].measure is False
    refused = local.post(f"/api/jobs/{plain}/rebuild", json={"measure": True}).json()["detail"]
    assert refused == "Measuring needs at least 12 photos. This build has 3 photos."

    folder = container.settings.outputs_dir / first / "artifacts" / "score"
    folder.mkdir(parents=True)
    for name in ("000_scene.jpg", "000_photo.jpg"):
        (folder / name).write_bytes(b"x")
    (folder.parent / "score.json").write_text("{}")
    address = f"/outputs/{first}/artifacts/score"
    # Whoever has the link sees what was drawn, and the photos stay with their owner.
    assert [remote.get(address + end).status_code for end in (".json", "/000_scene.jpg", "/000_photo.jpg")] == [200, 200, 404]
    assert local.get(address + "/000_photo.jpg").status_code == 200
