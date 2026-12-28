"""Background removal and GLB export on a scene with a known answer."""

import numpy as np
import pytest
import synthetic
import trimesh

from app.domain.engine import TRIANGLES, Detail
from app.domain.errors import PipelineError
from app.pipeline.artifacts import nearest_viewer_axis
from app.pipeline.builder import make_model
from app.pipeline.colmap_model import View, estimate_focus, estimate_up, read_views
from app.pipeline.cutout import cut_out, select_object
from app.pipeline.mesh import finish_triposr, splat_to_glb
from app.pipeline.ply import read_points, write_points
from app.pipeline.unwrap import grid_layout, unwrap


@pytest.fixture
def scene(tmp_path):
    synthetic.write_dataset(tmp_path / "dataset")
    synthetic.write_ply(tmp_path / "scene.ply")
    return tmp_path


def centers(ply):
    vertex = read_points(ply)
    return np.stack([vertex[a] for a in "xyz"], 1)


def test_cameras_are_read_and_agree_on_up(scene):
    views = read_views(scene / "dataset" / "sparse" / "0")
    assert len(views) == 12
    pixel, depth = views[3].project(np.zeros((1, 3)))
    assert np.allclose(pixel, synthetic.SIZE / 2) and np.allclose(depth, synthetic.DISTANCE)
    up = estimate_up(views)
    assert np.allclose(up, [0, -1, 0])
    assert nearest_viewer_axis(up) == [0, -1, 0]
    assert read_views(scene / "nothing") == [] and estimate_up([]) is None


def test_only_the_object_stays(scene):
    count = cut_out(scene / "scene.ply", scene / "dataset", synthetic.RedSegmenter())
    left = np.linalg.norm(centers(scene / "scene.ply"), axis=1)
    assert len(left) == count
    assert left.max() < synthetic.RADIUS * 1.05
    assert count > 3900


def test_large_flat_splats_leave_no_holes(tmp_path):
    """A 2 x 2 x 0.5 box made of a few large, thin splats."""
    spots = []
    steps = np.linspace(-0.9, 0.9, 7)
    for a in steps:
        for b in steps:
            spots += [[a, b, 0.25], [a, b, -0.25]]
    # Many small splats elsewhere make the voxels fine.
    rim = np.linspace(-1, 1, 400)
    spots += [[x, y, 0] for x in rim for y in (-1, 1)]
    size = np.where(np.arange(len(spots)) < 98, 0.13, 0.01)
    synthetic.write_splats(tmp_path / "a.ply", np.array(spots), size)
    data = np.array(read_points(tmp_path / "a.ply"))
    data["scale_2"] = np.log(0.01)
    write_points(tmp_path / "flat.ply", data)
    splat_to_glb(tmp_path / "flat.ply", tmp_path / "a.glb", None, Detail.LIGHT)
    mesh = trimesh.load(tmp_path / "a.glb", force="mesh")
    seen_from_front = np.abs(mesh.area_faces * mesh.face_normals[:, 2]).sum() / 4
    # Two panels, each with a front and a back, of about 2 x 2.
    assert seen_from_front > 0.8 * np.prod(mesh.extents[:2])


def test_far_specks_on_the_outline_are_removed(tmp_path):
    class Generous:
        """An outline three times too large lets some of the room through."""

        def mask(self, photo):
            row, column = np.mgrid[: synthetic.SIZE, : synthetic.SIZE] - synthetic.SIZE / 2
            return np.hypot(row, column) < 75

    synthetic.write_dataset(tmp_path / "dataset")
    synthetic.write_ply(tmp_path / "scene.ply", room=200)
    views = read_views(tmp_path / "dataset" / "sparse" / "0")
    everything = centers(tmp_path / "scene.ply")
    chosen = select_object(everything, views, tmp_path / "dataset" / "images", Generous())
    assert np.linalg.norm(everything[chosen], axis=1).max() > 7
    cut_out(tmp_path / "scene.ply", tmp_path / "dataset", Generous())
    assert np.linalg.norm(centers(tmp_path / "scene.ply"), axis=1).max() < 1


def test_scene_is_untouched_when_nothing_is_recognised(scene):
    class Blind:
        def mask(self, photo):
            return np.zeros((synthetic.SIZE, synthetic.SIZE), bool)

    before = (scene / "scene.ply").read_bytes()
    with pytest.raises(PipelineError):
        cut_out(scene / "scene.ply", scene / "dataset", Blind())
    assert (scene / "scene.ply").read_bytes() == before


def test_glb_is_a_clean_textured_mesh(scene):
    synthetic.write_ply(scene / "ball.ply", room=0)
    written = splat_to_glb(scene / "ball.ply", scene / "ball.glb", None, Detail.LIGHT)
    mesh = trimesh.load(scene / "ball.glb", force="mesh")
    assert len(mesh.faces) == written <= TRIANGLES[Detail.LIGHT]
    assert abs(mesh.bounds[0][1]) < 1e-5  # it stands on the ground
    mesh.apply_translation(-mesh.bounds.mean(0))
    distance = np.linalg.norm(mesh.vertices, axis=1)
    assert np.allclose(distance, synthetic.RADIUS, atol=0.06)
    # The hollow inside is closed, and faces look outwards.
    outward = np.einsum("ij,ij->i", mesh.face_normals, mesh.triangles_center)
    assert (outward > 0).mean() > 0.99
    pixels = np.asarray(mesh.visual.material.baseColorTexture.convert("RGB")).reshape(-1, 3)
    assert np.allclose(np.median(pixels, 0), [230, 25, 25], atol=6)


def test_glb_stands_upright(scene):
    ball = np.array(read_points(scene / "scene.ply")[:4000])
    ball["y"] = np.where(ball["y"] < 0, ball["y"] * 3, ball["y"])  # long towards -Y: up
    (scene / "artifacts").mkdir()
    write_points(scene / "artifacts" / "scene.ply", ball)
    (scene / "workspace").mkdir()
    (scene / "dataset").rename(scene / "workspace" / "dataset")
    make_model(scene, Detail.LIGHT)
    corners = trimesh.load(scene / "artifacts" / "model.glb", force="mesh").vertices
    top = corners[:, 1].max()
    assert top == pytest.approx(2, abs=0.15) and abs(corners[:, 1].min()) < 1e-5
    # The point is at the top and the round end at the bottom.
    width = [np.ptp(corners[np.abs(corners[:, 1] - top * part) < 0.05, 0]) for part in (0.15, 0.85)]
    assert width[0] > width[1] * 1.2


def test_a_scene_model_leaves_out_the_far_background(scene):
    """The room is 8 away from the ball; the cameras circle the ball at 4."""
    center, radius = estimate_focus(read_views(scene / "dataset" / "sparse" / "0"))
    assert np.allclose(center, 0, atol=1e-6) and 1 < radius < 4
    splat_to_glb(scene / "scene.ply", scene / "a.glb", None, Detail.LIGHT, (center, radius))
    assert np.allclose(trimesh.load(scene / "a.glb", force="mesh").extents, 1, atol=0.2)


def looking_down(turns, pitch=0.6):
    """Cameras 4 away from the origin that look down at it. World Y points down."""
    views = []
    for number, angle in enumerate(turns):
        ahead = np.array([np.cos(angle) * np.cos(pitch), np.sin(pitch), np.sin(angle) * np.cos(pitch)])
        right = np.array([ahead[2], 0, -ahead[0]]) / np.cos(pitch)
        turn = np.stack([right, np.cross(ahead, right), ahead])
        views.append(View(f"{number:02d}", turn, -turn @ (-4 * ahead), (10, 10), (10, 10), (5, 5)))
    return views


def test_up_does_not_lean_when_photos_come_from_one_side():
    assert np.allclose(estimate_up(looking_down(np.linspace(0, 1, 9))), [0, -1, 0], atol=1e-6)
    # Photos from a single spot cannot tell; the average is the best guess.
    assert estimate_up(looking_down([0.3] * 5))[1] < -0.8


def test_up_is_found_when_photos_are_stored_on_their_side():
    views = looking_down(np.linspace(0, 6, 24), 0.5)
    quarter = np.array([[0, 1, 0], [-1, 0, 0], [0, 0, 1]])
    for turned in (range(0, 24, 2), range(0, 18)):
        mixed = [
            View(v.name, quarter @ v.rotation if i in turned else v.rotation, v.translation, v.size, v.focal, v.center)
            for i, v in enumerate(views)
        ]
        assert np.allclose(estimate_up(mixed), [0, -1, 0], atol=1e-3)


@pytest.mark.parametrize("yaw", [0.0, 0.5, 2.2, 4.0])
def test_models_stand_on_the_ground_along_the_axes(tmp_path, yaw):
    """A 2 x 1 x 0.5 box, in a world where Y points down, turned by ``yaw``."""
    rng = np.random.default_rng(1)
    sides = np.array([1.0, 0.25, 0.5])
    spots = rng.uniform(-1, 1, (9000, 3))
    spots[np.arange(9000), rng.integers(0, 3, 9000)] = rng.choice([-1, 1], 9000)
    c, s = np.cos(yaw), np.sin(yaw)
    turn = np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]])
    points = (spots * sides) @ turn.T + [5, 6, 7]
    synthetic.write_splats(tmp_path / "a.ply", points, 0.03)
    front = turn @ [0.4, -2, 4] + [5, 6, 7]  # before the long side, a little off

    splat_to_glb(tmp_path / "a.ply", tmp_path / "a.glb", np.array([0, -1, 0]), Detail.LIGHT, None, front)

    low, high = trimesh.load(tmp_path / "a.glb", force="mesh").bounds
    assert np.allclose(high - low, [2, 0.5, 1], atol=0.15)
    assert np.allclose(low, [-(high[0]), 0, -(high[2])], atol=1e-4)


def test_a_room_seen_from_its_middle_has_no_focus():
    def looking(angle):
        c, s = np.cos(angle), np.sin(angle)
        turn = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        place = turn[2] * 0.5  # each camera stands off centre and looks outwards
        return View("a", turn, -turn @ place, (10, 10), (10, 10), (5, 5))

    assert estimate_focus([looking(a) for a in np.linspace(0, 6, 12)]) is None
    assert estimate_focus([]) is None


def test_point_clouds_are_refused(tmp_path):
    (tmp_path / "a.ply").write_text(
        "ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nend_header\n1\n"
    )
    with pytest.raises(PipelineError, match="no Gaussian splats"):
        splat_to_glb(tmp_path / "a.ply", tmp_path / "a.glb")


def test_triposr_models_are_reduced_painted_and_face_the_viewer(tmp_path, monkeypatch):
    # As TripoSR writes them: Z is up, X is the front, and colours have no material.
    mesh = trimesh.creation.icosphere(subdivisions=5)
    mesh.vertices *= [1, 0.5, 2]
    front = mesh.vertices[:, 0] > 0
    mesh.visual.vertex_colors = np.where(front[:, None], [200, 30, 30, 255], [30, 30, 200, 255])
    speck = trimesh.creation.box([0.01] * 3).apply_translation([3, 0, 0])
    speck.visual.vertex_colors = [0, 255, 0, 255]
    (mesh + speck).export(tmp_path / "a.glb")
    monkeypatch.setitem(TRIANGLES, Detail.LIGHT, 2000)

    count = finish_triposr(tmp_path / "a.glb", tmp_path / "b.glb", Detail.LIGHT)

    assert 1500 < count <= 2000
    done = trimesh.load(tmp_path / "b.glb", force="mesh")
    assert np.allclose(done.extents, [1, 4, 2], atol=0.05)  # turned, and no speck
    colors = done.visual.to_color().vertex_colors[:, :3].astype(int)
    assert np.abs(colors[done.vertices[:, 2] > 0.2] - [200, 30, 30]).max() < 25
    assert np.abs(colors[done.vertices[:, 2] < -0.2] - [30, 30, 200]).max() < 25
    assert done.volume > 0
    # Without a material it would be drawn as bare metal, nearly black.
    material = trimesh.load(tmp_path / "b.glb", force="mesh").visual.material
    assert material.metallicFactor == 0 and material.roughnessFactor == pytest.approx(0.8)
    assert material.normalTexture is not None
    assert b'"lightInColors":true' in (tmp_path / "b.glb").read_bytes()


def test_a_model_seen_from_above_is_stood_up(tmp_path):
    # A pole whose top leans 30 degrees towards the viewer, who is on +X.
    pole = trimesh.creation.cylinder(0.1, 2)
    pole.apply_transform(trimesh.transformations.rotation_matrix(np.radians(30), [0, 1, 0]))
    pole.visual.vertex_colors = [90, 90, 90, 255]
    pole.export(tmp_path / "a.glb")
    finish_triposr(tmp_path / "a.glb", tmp_path / "b.glb", Detail.LIGHT, tilt=30)
    done = trimesh.load(tmp_path / "b.glb", force="mesh")
    assert np.allclose(done.extents, [0.2, 2, 0.2], atol=0.01)


def test_simple_texture_layout_does_not_overlap():
    faces = np.arange(21).reshape(-1, 3)
    source, corners, uvs = grid_layout(faces, 256)
    assert (source == faces.reshape(-1)).all() and corners.shape == (7, 3)
    assert uvs.min() > 0 and uvs.max() < 1
    middle = uvs[corners].mean(1)
    assert len(np.unique(middle.round(4), axis=0)) == 7


def test_slow_unwrapping_falls_back():
    ball = trimesh.creation.icosphere(subdivisions=3)
    _, corners, uvs = unwrap(ball.vertices, ball.faces, 256, timeout=0.01)
    assert corners.shape == ball.faces.shape and len(uvs) == 3 * len(ball.faces)
