"""Background removal and GLB export on a scene with a known answer."""

import numpy as np
import pytest
import trimesh
from plyfile import PlyData

import synthetic
from app.domain.engine import TRIANGLES, Detail
from app.domain.errors import PipelineError
from app.pipeline.artifacts import nearest_viewer_axis
from app.pipeline.builder import make_model
from app.pipeline.colmap_model import estimate_up, read_views
from app.pipeline.cutout import cut_out
from app.pipeline.glb import reduce_glb
from app.pipeline.mesh import splat_to_glb
from app.pipeline.unwrap import grid_layout, unwrap


@pytest.fixture
def scene(tmp_path):
    synthetic.write_dataset(tmp_path / "dataset")
    synthetic.write_ply(tmp_path / "scene.ply")
    return tmp_path


def centers(ply):
    vertex = PlyData.read(str(ply))["vertex"]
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
    distance = np.linalg.norm(mesh.vertices, axis=1)
    assert np.allclose(distance, synthetic.RADIUS, atol=0.06)
    # The hollow inside is closed, and faces look outwards.
    outward = np.einsum("ij,ij->i", mesh.face_normals, mesh.triangles_center)
    assert (outward > 0).mean() > 0.99
    pixels = np.asarray(mesh.visual.material.baseColorTexture.convert("RGB")).reshape(-1, 3)
    assert np.allclose(np.median(pixels, 0), [230, 25, 25], atol=6)


def test_glb_stands_upright(scene):
    splats = PlyData.read(str(scene / "scene.ply"))
    ball = splats["vertex"].data[:4000].copy()
    ball["y"] = np.where(ball["y"] < 0, ball["y"] * 3, ball["y"])  # long towards -Y: up
    splats["vertex"].data = ball
    (scene / "artifacts").mkdir()
    splats.write(str(scene / "artifacts" / "scene.ply"))
    (scene / "workspace").mkdir()
    (scene / "dataset").rename(scene / "workspace" / "dataset")
    make_model(scene, Detail.LIGHT)
    low, high = trimesh.load(scene / "artifacts" / "model.glb", force="mesh").bounds
    assert high[1] > 1.2 and low[1] > -0.7


def test_point_clouds_are_refused(tmp_path):
    (tmp_path / "a.ply").write_text(
        "ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nend_header\n1\n"
    )
    with pytest.raises(PipelineError, match="no Gaussian splats"):
        splat_to_glb(tmp_path / "a.ply", tmp_path / "a.glb")


def test_photo_models_can_be_thinned_out(tmp_path):
    mesh = trimesh.creation.icosphere(subdivisions=5)
    mesh.visual.vertex_colors = np.tile([200, 30, 30, 255], (len(mesh.vertices), 1))
    mesh.export(tmp_path / "a.glb")
    reduce_glb(tmp_path / "a.glb", 2000)
    smaller = trimesh.load(tmp_path / "a.glb", force="mesh")
    assert 1500 < len(smaller.faces) <= 2000
    assert (smaller.visual.vertex_colors[:, :3] == [200, 30, 30]).all()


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
