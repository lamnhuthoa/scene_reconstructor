"""The roughness and normal pictures of a model, on shapes with known answers."""

import numpy as np
import pytest
import synthetic
import trimesh
from PIL import Image

from app.domain.engine import Detail
from app.pipeline.colmap_model import View, read_views
from app.pipeline.gloss import UNKNOWN, estimate_roughness, excess
from app.pipeline.mesh import splat_to_glb
from app.pipeline.tangents import corner_tangents, to_normal_map


def unit(vectors):
    return vectors / np.linalg.norm(vectors, axis=-1, keepdims=True)


def test_the_second_axis_of_a_normal_map_points_to_the_top_of_the_picture():
    """A flat square that faces +Z, with U along X, and V down as in glTF."""
    points = np.array([[0.0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]])
    normals = np.tile([0.0, 0, 1], (4, 1))
    faces = np.array([[0, 1, 2], [0, 2, 3]])
    uvs = np.array([[0.0, 1], [1, 1], [1, 0], [0, 0]])
    tangents = corner_tangents(points, normals, faces, uvs)
    assert np.allclose(tangents, [1, 0, 0, 1])
    # The same with a mirrored picture.
    assert np.allclose(corner_tangents(points, normals, faces, uvs * [-1, 1] + [1, 0]), [-1, 0, 0, -1])

    leaning = np.tile(unit(np.array([0.3, 0.2, 1])), (4, 1))
    red, green, blue = to_normal_map(leaning, normals, tangents)[0]
    assert red > 0.6 and green > 0.55 and blue > 0.9


def test_a_normal_map_gives_the_fine_directions_back():
    rng = np.random.default_rng(0)
    normals = unit(rng.normal(size=(500, 3)))
    along = unit(np.cross(normals, rng.normal(size=(500, 3))))
    tangents = np.hstack([along, rng.choice([-1.0, 1.0], (500, 1))])
    fine = unit(normals + 0.4 * rng.normal(size=(500, 3)))
    fine = fine[(fine * normals).sum(1) > 0.3]
    normals, tangents = normals[: len(fine)], tangents[: len(fine)]
    normals = unit(fine + 0.3 * rng.normal(size=fine.shape))
    tangents[:, :3] = unit(np.cross(normals, rng.normal(size=fine.shape)))

    x, y, z = (to_normal_map(fine, normals, tangents) * 2 - 1).T[:, :, None]
    # As every reader of glTF does it.
    across = np.cross(normals, tangents[:, :3]) * tangents[:, 3:]
    back = tangents[:, :3] * x + across * y + normals * z
    ahead = (fine * normals).sum(1) > 0.26
    assert ahead.mean() > 0.9
    assert np.allclose(back[ahead], fine[ahead], atol=1e-6)


def ball_photos(folder, count=24, side=160):
    """Photos of a ball under one lamp. Its left half is red and polished, the right is white and matt."""
    lamp = unit(np.array([0.2, -1.0, 0.4]))
    views = []
    for index in range(count):
        turn = 2 * np.pi * index / count
        away = unit(np.array([np.sin(turn), -0.5 - 0.4 * (index % 2), np.cos(turn)]))
        right = unit(np.cross([0, 1.0, 0], -away))
        rotation = np.stack([right, np.cross(-away, right), -away])
        camera = away * 4
        view = View(f"{index:02}.png", rotation, -rotation @ camera, (side, side),
                    (side * 1.6, side * 1.6), (side / 2, side / 2))
        views.append(view)
        row, column = np.mgrid[:side, :side] + 0.5
        ray = unit(np.stack([(column - side / 2) / (side * 1.6), (row - side / 2) / (side * 1.6),
                             np.ones((side, side))], 2) @ rotation)
        middle = -(ray @ camera)
        gap = middle**2 - (16 - 1)
        hit = gap > 0
        place = camera + ray * (middle - np.sqrt(np.maximum(gap, 0)))[:, :, None]
        shade = 0.25 + 0.75 * np.maximum(place @ lamp, 0)
        red = place[:, :, :1] < 0
        light = np.where(red, [0.5, 0.05, 0.05], [0.55, 0.55, 0.55]) * shade[:, :, None]
        shine = np.maximum((place * unit(lamp - ray)).sum(2), 0) ** 30
        light = light + np.where(red, 0.8, 0) * shine[:, :, None]
        light[~hit] = 0.1
        pixels = (light.clip(0, 1) ** (1 / 2.2) * 255).round().astype(np.uint8)
        Image.fromarray(pixels).save(folder / view.name)
    return views


def test_a_polished_colour_is_told_from_a_matt_one(tmp_path):
    views = ball_photos(tmp_path)
    ball = unit(np.random.default_rng(1).normal(size=(60_000, 3)))
    red = ball[:, :1] < 0
    colors = np.where(red, [0.7, 0.2, 0.2], [0.75, 0.75, 0.75]).astype(np.float32)
    few = slice(None, None, 4)
    result = estimate_roughness(ball, colors, (ball[few], ball[few], colors[few]), ball, views, tmp_path)
    assert result[red[:, 0]].mean() < 0.6
    assert result[~red[:, 0]].mean() > 0.75

    too_few = estimate_roughness(ball, colors, (ball[few], ball[few], colors[few]), ball, views[:3], tmp_path)
    assert (too_few == np.float32(UNKNOWN)).all()


def test_errors_in_both_directions_do_not_look_like_a_reflection():
    rng = np.random.default_rng(0)
    noisy = (0.5 + 0.08 * rng.normal(size=(20, 4000))).astype(np.float32)
    shiny = noisy.copy()
    shiny[:2] += 0.4
    assert abs(np.median(excess(noisy))) < 0.002
    assert np.median(excess(shiny)) > 0.03


@pytest.mark.parametrize("with_photos", [False, True])
def test_a_model_from_photos_has_every_layer(tmp_path, with_photos):
    synthetic.write_ply(tmp_path / "ball.ply", room=0)
    photos = None
    if with_photos:
        synthetic.write_dataset(tmp_path / "dataset")
        photos = (read_views(tmp_path / "dataset" / "sparse" / "0"), tmp_path / "dataset" / "images")
    splat_to_glb(tmp_path / "ball.ply", tmp_path / "ball.glb", None, Detail.LIGHT, photos=photos)
    mesh = trimesh.load(tmp_path / "ball.glb", force="mesh", process=False)
    material = mesh.visual.material
    assert material.metallicFactor == 0
    size = material.baseColorTexture.size[0]
    assert material.normalTexture.size[0] == size // 2
    if with_photos:
        assert material.metallicRoughnessTexture.size[0] == size // 2
    else:
        assert material.roughnessFactor == pytest.approx(UNKNOWN)
    # On an even ball the fine directions hardly differ from those of the triangles.
    blue = np.asarray(material.normalTexture)[:, :, 2]
    assert np.median(blue) > 240
