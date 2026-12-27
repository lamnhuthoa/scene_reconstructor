"""Filling the inside of objects that no camera could look into."""

import numpy as np

from app.pipeline.colmap_model import View
from app.pipeline.hollow import unseen_inside

SIDE = 60


def views(count=12):
    """Cameras in a circle, looking level at the middle of the grid."""
    result = []
    for angle in np.linspace(0, 2 * np.pi, count, endpoint=False):
        ahead = -np.array([np.cos(angle), np.sin(angle), 0])
        down = np.array([0, 0, -1.0])
        rotation = np.stack([np.cross(down, ahead), down, ahead])
        place = np.full(3, SIDE / 2) - ahead * 200
        result.append(View("", rotation, -rotation @ place, (400, 400), (800, 800), (200, 200)))
    return result


def shell():
    """A box without a floor, with walls 2 voxels thick."""
    grid = np.zeros((SIDE,) * 3, bool)
    grid[10:50, 10:50, 10:50] = True
    grid[12:48, 12:48, :48] = False
    return grid


def fill(grid, cameras):
    return unseen_inside(grid, np.zeros(3), 1.0, cameras)


def test_a_cracked_shell_without_a_floor_becomes_solid():
    grid = shell()
    grid[:12, 30, 20:40] = False  # a crack one voxel wide
    hidden = fill(grid, views())
    assert hidden[14:46, 14:46, 14:46].mean() > 0.99
    assert not (hidden & grid).any()
    outside = np.ones_like(grid)
    outside[10:50, 10:50, 10:50] = False
    assert not hidden[outside].any()


def test_a_window_that_cameras_look_through_stays_open():
    grid = shell()
    grid[:, 20:40, 20:40] = False
    grid[20:40, :, 20:40] = False
    assert not fill(grid, views())[25:35, 25:35, 25:35].any()


def test_too_few_cameras_change_nothing():
    assert not fill(shell(), views(4)).any()
