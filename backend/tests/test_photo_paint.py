"""Colouring a model from photos, with a ball whose colours are known."""

import numpy as np
from PIL import Image

from app.pipeline.colmap_model import View
from app.pipeline.photo_paint import paint_from_photos

RED, BLUE, GREY = (1, 0, 0), (0, 0, 1), (0.5, 0.5, 0.5)


def ball(count=60_000):
    points = np.random.default_rng(0).normal(size=(count, 3))
    return points / np.linalg.norm(points, axis=1, keepdims=True)


def view(name, side):
    """A camera 5 units from the ball, on the +Z or -Z side, looking at it."""
    turned = np.diag([1.0, -1.0, -1.0]) if side > 0 else np.eye(3)
    return View(name, turned, np.array([0, 0, 5.0]), (200, 200), (300, 300), (100, 100))


def paint(tmp_path, views, points):
    return paint_from_photos(points, points, points, views, tmp_path, np.tile(np.float32(GREY), (len(points), 1)))


def test_each_side_gets_its_own_photo(tmp_path):
    Image.new("RGB", (200, 200), "red").save(tmp_path / "front.png")
    # Half the size the camera model says, as smaller training copies are.
    Image.new("RGB", (100, 100), "blue").save(tmp_path / "back.png")
    points = ball()
    colors = paint(tmp_path, [view("front.png", 1), view("back.png", -1)], points)
    assert np.allclose(colors[points[:, 2] > 0.5], RED, atol=0.01)
    assert np.allclose(colors[points[:, 2] < -0.5], BLUE, atol=0.01)


def test_unseen_places_keep_their_colour(tmp_path):
    Image.new("RGB", (200, 200), "red").save(tmp_path / "front.png")
    points = ball()
    colors = paint(tmp_path, [view("front.png", 1), view("missing.png", -1)], points)
    assert np.allclose(colors[points[:, 2] < 0], GREY)


def test_hidden_places_are_not_painted_with_what_hides_them(tmp_path):
    Image.new("RGB", (200, 200), "red").save(tmp_path / "front.png")
    outer = ball()
    small = ball(2_000) * 0.5
    fallback = np.tile(np.float32(GREY), (len(small), 1))
    colors = paint_from_photos(small, small * 2, np.concatenate([outer, small]), [view("front.png", 1)], tmp_path, fallback)
    assert np.allclose(colors, GREY)


def test_the_picture_lands_the_right_way_round(tmp_path):
    photo = Image.new("RGB", (200, 200), "blue")
    photo.paste("red", (0, 0, 100, 200))
    photo.save(tmp_path / "front.png")
    points = ball()
    colors = paint(tmp_path, [view("front.png", 1)], points)
    seen = points[:, 2] > 0.5
    assert np.allclose(colors[seen & (points[:, 0] < -0.05)], RED, atol=0.01)
    assert np.allclose(colors[seen & (points[:, 0] > 0.05)], BLUE, atol=0.01)
