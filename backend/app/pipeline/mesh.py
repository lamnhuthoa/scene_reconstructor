"""Turn a trained Gaussian splat into a coloured mesh, stored as GLB.

Splats are soft blobs without a surface, so most 3D apps and engines cannot use
them. Here they fill a voxel grid, hidden hollows are closed, and marching
cubes traces the outline. The outline is then reduced to the requested number of
triangles, and the fine colours go into a texture painted from the photos,
or from the splats where no photo shows the surface.
The mesh is lighter and works everywhere, but thin parts, hair, glass and
reflections look better as splats.
"""

from __future__ import annotations

import io
import json
import logging
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Union

import numpy as np

from ..domain.engine import TRIANGLES, Detail
from ..domain.errors import PipelineError
from .colmap_model import View, rotations
from .gloss import UNKNOWN, estimate_roughness
from .hollow import unseen_inside
from .photo_paint import paint_from_photos
from .ply import read_points
from .tangents import corner_tangents, to_normal_map
from .unwrap import unwrap

logger = logging.getLogger(__name__)

LONGEST_SIDE = 320  # voxels
MAX_VOXELS = 24_000_000
# Per splat. Short trainings cover whole panels with one large splat, which gets
# holes when it has fewer points than the voxels it passes through.
MAX_POINTS = 6000
TEXTURE_SIZE = {Detail.LIGHT: 2048, Detail.BALANCED: 3072, Detail.DETAILED: 4096}
MIN_OPACITY = 0.2
SURFACE_LEVEL = 0.25
FINE_SMOOTHING = 1.5  # voxels: less shows the splats, more loses the shape
_SH_C0 = 0.28209479177387814
_CHUNK = 400_000


def _load_splats(ply: Path) -> dict[str, np.ndarray]:
    try:
        vertex = read_points(ply)

        def columns(*names: str) -> np.ndarray:
            return np.stack([np.asarray(vertex[n], np.float32) for n in names], 1)

        center = columns("x", "y", "z")
        color = columns("f_dc_0", "f_dc_1", "f_dc_2") * _SH_C0 + 0.5
        opacity = 1 / (1 + np.exp(-columns("opacity")[:, 0].clip(-30, 30)))
        scale = np.exp(columns("scale_0", "scale_1", "scale_2").clip(-20, 10))
        turn = columns("rot_0", "rot_1", "rot_2", "rot_3")
    except Exception as exc:  # noqa: BLE001 - many ways to be malformed
        raise PipelineError("The scene file has no Gaussian splats.") from exc

    turn /= np.linalg.norm(turn, axis=1, keepdims=True) + 1e-12
    keep = (opacity > MIN_OPACITY) & np.isfinite(center).all(1) & np.isfinite(scale).all(1)
    splats = {
        "center": center, "color": color.clip(0, 1), "opacity": opacity,
        "scale": scale, "turn": turn,
    }
    return {name: values[keep] for name, values in splats.items()}


def _fill_grid(splats: dict, low: np.ndarray, voxel: float, shape: tuple) -> np.ndarray:
    """Add up opacity per voxel."""
    rng = np.random.default_rng(0)
    cells = int(np.prod(shape))
    grid = np.zeros(cells, np.float32)
    # Enough points for each splat to cover the voxels it touches. Very large
    # splats get fewer, heavier points.
    wanted = (1 + 2.5 * splats["scale"] / voxel).prod(1)
    copies = np.ceil(wanted.clip(1, MAX_POINTS)).astype(int)
    opacity = splats["opacity"] * np.maximum(1, wanted / MAX_POINTS)
    ends = np.cumsum(copies)
    start = 0
    while start < len(copies):
        base = ends[start - 1] if start else 0
        stop = max(start + 1, int(np.searchsorted(ends, base + _CHUNK, "right")))
        part = slice(start, stop)
        index = np.repeat(np.arange(start, stop), copies[part])
        # Uniform inside 1.6 standard deviations: the visible core of a splat.
        offset = rng.standard_normal((len(index), 3), np.float32)
        offset *= (1.6 * rng.random((len(index), 1), np.float32) ** (1 / 3)) / (
            np.linalg.norm(offset, axis=1, keepdims=True) + 1e-9
        )
        axes = rotations(splats["turn"][part])[index - start]
        points = splats["center"][index] + np.einsum(
            "nij,nj->ni", axes, offset * splats["scale"][index]
        )
        cell = np.floor((points - low) / voxel).astype(np.int64)
        inside = ((cell >= 0) & (cell < shape)).all(1)
        index, cell = index[inside], np.ravel_multi_index(cell[inside].T, shape)
        grid += np.bincount(cell, opacity[index], cells).astype(np.float32)
        start = stop
    return grid.reshape(shape)


def _drop_specks(vertices: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """Remove floating pieces much smaller than the largest one."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    edges = np.concatenate([faces[:, :2], faces[:, 1:]])
    size = len(vertices)
    graph = coo_matrix((np.ones(len(edges), bool), edges.T), (size, size))
    _, labels = connected_components(graph, directed=False)
    piece = labels[faces[:, 0]]
    counts = np.bincount(piece)
    enough = min(counts.max(), max(24, counts.max() * 0.002))
    return faces[counts[piece] >= enough]


def _corner_normals(points, faces, flat) -> np.ndarray:
    """Average the unscaled face normals ``flat`` around each corner."""
    normals = np.zeros_like(points)
    for corner in range(3):
        np.add.at(normals, faces[:, corner], flat)
    return normals / (np.linalg.norm(normals, axis=1, keepdims=True) + 1e-12)


def _rotation_between(source: np.ndarray, target: np.ndarray) -> np.ndarray:
    source = source / np.linalg.norm(source)
    axis, cosine = np.cross(source, target), float(source @ target)
    if cosine < -0.9999:
        return np.diag([1.0, -1.0, -1.0])
    x, y, z = axis
    skew = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + skew + skew @ skew / (1 + cosine)


def _square_up(points: np.ndarray, ahead: Optional[np.ndarray]) -> np.ndarray:
    """The turn around Y that lines the model up with the X and Z axes.

    Uses the smallest rectangle around the model as seen from above. Of its four
    sides, the one closest to ``ahead`` is turned towards Z.
    """
    from scipy.spatial import ConvexHull, QhullError

    # A few stray corners must not decide the direction.
    ground = points[:, [0, 2]]
    low, high = np.percentile(ground, [0.5, 99.5], axis=0)
    ground = ground[((ground >= low) & (ground <= high)).all(1)]
    try:
        outline = ground[ConvexHull(ground).vertices]
    except (QhullError, ValueError):
        return np.eye(3)
    edges = np.roll(outline, -1, 0) - outline
    angles = np.unique(np.arctan2(edges[:, 1], edges[:, 0]) % (np.pi / 2))
    cosine, sine = np.cos(angles), np.sin(angles)
    across = outline @ np.stack([cosine, sine])
    along = outline @ np.stack([-sine, cosine])
    angle = angles[np.argmin(np.ptp(across, axis=0) * np.ptp(along, axis=0))]
    # Turning by -angle puts the rectangle on the axes; quarter turns keep it so.
    if ahead is None:
        quarter = round(-angle / (np.pi / 2))
    else:
        facing = np.arctan2(ahead[2], ahead[0]) - angle
        quarter = round((np.pi / 2 - facing) / (np.pi / 2))
    turn = -angle + quarter * np.pi / 2
    cosine, sine = np.cos(turn), np.sin(turn)
    return np.array([[cosine, 0, -sine], [0, 1, 0], [sine, 0, cosine]])


def _set_down(points: np.ndarray) -> np.ndarray:
    """Move the model so that it stands on y = 0, centred on the origin."""
    low, high = points.min(0), points.max(0)
    return points - [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2]


def _texel_positions(points, faces, uvs, size):
    """Find the 3D point behind each covered texel."""
    corner = uvs[faces] * size - 0.5
    low = np.floor(corner.min(1)).astype(int).clip(0, size - 1)
    high = np.ceil(corner.max(1)).astype(int).clip(0, size - 1)
    span = high - low + 1
    area = span.prod(1)
    ends = np.cumsum(area)
    flat = np.zeros((size * size, 3), np.float32)
    covered = np.zeros(size * size, bool)
    start = 0
    while start < len(faces):
        base = ends[start - 1] if start else 0
        stop = max(start + 1, int(np.searchsorted(ends, base + 4_000_000, "right")))
        which = np.repeat(np.arange(start, stop), area[start:stop])
        step = np.arange(len(which)) - np.repeat(ends[start:stop] - area[start:stop] - base, area[start:stop])
        x = low[which, 0] + step % span[which, 0]
        y = low[which, 1] + step // span[which, 0]
        a, b, c = corner[which, 0], corner[which, 1], corner[which, 2]
        ab, ac = b - a, c - a
        ap = np.stack([x, y], 1) - a
        det = ab[:, 0] * ac[:, 1] - ab[:, 1] * ac[:, 0]
        det = np.where(np.abs(det) < 1e-12, np.inf, det)
        v = (ap[:, 0] * ac[:, 1] - ap[:, 1] * ac[:, 0]) / det
        w = (ab[:, 0] * ap[:, 1] - ab[:, 1] * ap[:, 0]) / det
        hit = (v >= -0.01) & (w >= -0.01) & (v + w <= 1.01) & np.isfinite(det)
        which, v, w = which[hit], v[hit, None], w[hit, None]
        triangle = points[faces[which]]
        cell = y[hit] * size + x[hit]
        flat[cell] = triangle[:, 0] * (1 - v - w) + triangle[:, 1] * v + triangle[:, 2] * w
        covered[cell] = True
        start = stop
    return flat, covered


def _paint(places: np.ndarray, splats: dict, voxel: float) -> np.ndarray:
    """Colour of the splats at each place, weighted by how much they cover it."""
    from scipy.spatial import cKDTree

    neighbours = min(8, len(splats["center"]))
    tree = cKDTree(splats["center"])
    colors = np.empty((len(places), 3), np.float32)
    for start in range(0, len(places), _CHUNK):
        place = places[start : start + _CHUNK]
        _, index = tree.query(place, k=neighbours, workers=-1)
        index = index.reshape(len(place), neighbours)
        offset = place[:, None] - splats["center"][index]
        local = np.einsum("nkij,nki->nkj", splats["axes"][index], offset)
        # The mesh lies up to a voxel beside the splats, so thin ones count
        # as at least half a voxel thick.
        reach = np.maximum(splats["scale"][index], voxel * 0.5)
        distance = ((local / reach) ** 2).sum(2)
        distance -= distance.min(1, keepdims=True)
        weight = splats["opacity"][index] * np.exp(-0.5 * distance)
        colors[start : start + _CHUNK] = np.einsum(
            "nk,nkc->nc", weight, splats["color"][index]
        ) / weight.sum(1, keepdims=True)
    return colors


@dataclass
class Texels:
    """The pixels of a texture that lie on the model, and where."""

    size: int
    covered: np.ndarray
    places: np.ndarray
    normals: np.ndarray
    tangents: np.ndarray

    @classmethod
    def of(cls, points, normals, tangents, faces, uvs, size: int) -> "Texels":
        places, covered = _texel_positions(points, faces, uvs, size)
        directions, _ = _texel_positions(normals, faces, uvs, size)
        along, _ = _texel_positions(tangents[:, :3], faces, uvs, size)
        side, _ = _texel_positions(np.repeat(tangents[:, 3:], 3, 1), faces, uvs, size)
        return cls(
            size, covered, places[covered], directions[covered],
            np.hstack([along[covered], side[covered][:, :1]]),
        )

    def spread(self, values: np.ndarray) -> np.ndarray:
        """The picture. Colours go past the seams, or the background would show through."""
        from scipy import ndimage

        image = np.zeros((self.size * self.size, 3), np.float32)
        image[self.covered] = values
        nearest = ndimage.distance_transform_edt(
            ~self.covered.reshape(self.size, self.size),
            return_distances=False, return_indices=True,
        )
        return image.reshape(self.size, self.size, 3)[tuple(nearest)]


@dataclass
class Material:
    """The pictures of a material, with values from 0 to 1."""

    color: np.ndarray
    normal: np.ndarray
    # One number for everything, or a picture with one number for each pixel.
    roughness: Union[float, np.ndarray]


def _jpeg(image: np.ndarray, quality: int = 92) -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    pixels = (image.clip(0, 1) * 255).round().astype(np.uint8)
    Image.fromarray(pixels).save(buffer, "JPEG", quality=quality, subsampling=0)
    return buffer.getvalue()


def _write_glb(path: Path, vertices, normals, tangents, uvs, faces, material: Material) -> None:
    surface = {
        "baseColorTexture": {"index": 0},
        # Photos do not tell metal from other shiny things.
        "metallicFactor": 0,
    }
    pictures = [_jpeg(material.color), _jpeg(material.normal, 90)]
    if isinstance(material.roughness, float):
        surface["roughnessFactor"] = round(material.roughness, 3)
    else:
        # Green is the roughness, and blue the metal.
        surface |= {"roughnessFactor": 1, "metallicRoughnessTexture": {"index": 2}}
        rough = material.roughness[:, :, 0]
        pictures.append(_jpeg(np.stack([np.ones_like(rough), rough, np.zeros_like(rough)], 2), 90))
    parts = [
        vertices.astype("<f4").tobytes(), normals.astype("<f4").tobytes(),
        uvs.astype("<f4").tobytes(), tangents.astype("<f4").tobytes(),
        faces.astype("<u4").tobytes(),
        *(picture + b"\0" * (-len(picture) % 4) for picture in pictures),
    ]
    views, offset = [], 0
    for number, data in enumerate(parts):
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if number <= 4:
            view["target"] = 34963 if number == 4 else 34962
        views.append(view)
        offset += len(data)
    count = len(vertices)
    document = {
        "asset": {"version": "2.0", "generator": "scene_reconstructor"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "scene"}],
        "materials": [{
            "doubleSided": True,
            "pbrMetallicRoughness": surface,
            "normalTexture": {"index": 1},
            # The colours come from photos and already contain the light.
            "extras": {"lightInColors": True},
        }],
        "textures": [{"source": index, "sampler": 0} for index in range(len(pictures))],
        "samplers": [{"magFilter": 9729, "minFilter": 9987}],
        "images": [
            {"bufferView": 5 + index, "mimeType": "image/jpeg"} for index in range(len(pictures))
        ],
        "meshes": [{"primitives": [{
            "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2, "TANGENT": 3},
            "indices": 4, "material": 0,
        }]}],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": count, "type": "VEC3",
             "min": vertices.astype("<f4").min(0).tolist(),
             "max": vertices.astype("<f4").max(0).tolist()},
            {"bufferView": 1, "componentType": 5126, "count": count, "type": "VEC3"},
            {"bufferView": 2, "componentType": 5126, "count": count, "type": "VEC2"},
            {"bufferView": 3, "componentType": 5126, "count": count, "type": "VEC4"},
            {"bufferView": 4, "componentType": 5125, "count": faces.size, "type": "SCALAR"},
        ],
        "bufferViews": views,
        "buffers": [{"byteLength": offset}],
    }
    text = json.dumps(document, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    temp = path.with_suffix(".tmp")
    with open(temp, "wb") as handle:
        handle.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + offset))
        handle.write(struct.pack("<II", len(text), 0x4E4F534A) + text)
        handle.write(struct.pack("<II", offset, 0x004E4942))
        handle.writelines(parts)
    temp.replace(path)


def _bake(points, normals, faces, uvs, size, paint, fine, rough) -> tuple[np.ndarray, Material]:
    """Make the pictures of the material; return the tangents they need, too.

    ``paint(places, normals)`` gives colours, ``fine(places)`` the directions of the
    detailed surface, and ``rough`` one roughness or ``rough(places, colors)``.
    """
    tangents = corner_tangents(points, normals, faces, uvs)
    texels = Texels.of(points, normals, tangents, faces, uvs, size)
    colors = paint(texels.places, texels.normals)
    color = texels.spread(colors)
    # The voxels are much coarser than the photos, so half the size holds all of the shape.
    half = Texels.of(points, normals, tangents, faces, uvs, size // 2)
    bumps = to_normal_map(fine(half.places), half.normals, half.tangents)
    if callable(rough):
        tones = np.stack([color[::2, ::2, k].reshape(-1)[half.covered] for k in range(3)], 1)
        rough = half.spread(np.repeat(rough(half.places, tones)[:, None], 3, 1))
    return tangents, Material(color, half.spread(bumps), rough)


def splat_to_glb(
    ply: Path,
    target: Path,
    up: Optional[np.ndarray] = None,
    detail: Detail = Detail.BALANCED,
    focus: Optional[tuple[np.ndarray, float]] = None,
    front: Optional[np.ndarray] = None,
    photos: Optional[tuple[list[View], Path]] = None,
) -> int:
    """Write a mesh of ``ply`` to ``target``; return its triangle count.

    ``up`` is the direction that points up in the scene. The mesh is turned so
    that it becomes Y, as glTF and Three.js expect. ``focus`` is the centre and
    radius of the part worth keeping: the far background is vague, and a grid
    that includes it has no room left for the subject. ``front`` is a place in
    front of the subject; that side is turned towards Z. ``photos`` are the views
    and the folder of their pictures, which give sharper colours than splats.
    """
    import fast_simplification
    from scipy import ndimage
    from skimage.measure import marching_cubes

    splats = _load_splats(ply)
    if focus is not None:
        close = np.linalg.norm(splats["center"] - focus[0], axis=1) < focus[1]
        if close.sum() >= 50:
            splats = {name: values[close] for name, values in splats.items()}
    if len(splats["center"]) < 50:
        raise PipelineError("The scene has too few solid splats for a mesh.")

    # Ignore the few splats that drift far away, or the grid would be wasted.
    low, high = np.percentile(splats["center"], [0.5, 99.5], axis=0)
    margin = (high - low).max() * 0.15 + 1e-6
    near = ((splats["center"] > low - margin) & (splats["center"] < high + margin)).all(1)
    near &= splats["scale"].max(1) < (high - low).max() * 0.2
    splats = {name: values[near] for name, values in splats.items()}
    low, high = splats["center"].min(0), splats["center"].max(0)
    size = high - low + 1e-6

    # Voxels much finer than the splats would show noise, not detail.
    blob = float(np.median(np.sort(splats["scale"], 1)[:, 1]))
    voxel = max(
        float(size.max()) / LONGEST_SIDE,
        float(size.prod() / MAX_VOXELS) ** (1 / 3),
        blob * 0.5,
    )
    pad = 4
    low = low - pad * voxel
    shape = tuple(int(n) for n in np.ceil(size / voxel) + 2 * pad)
    grid = _fill_grid(splats, low, voxel, shape)

    solid = 1 - np.exp(-1.5 * grid)
    solid = ndimage.gaussian_filter(solid, 0.8)
    # Close hollows that cannot be seen, so that no hidden inner walls are made.
    inside = solid > SURFACE_LEVEL
    # Small gaps between splats are missing detail, not openings.
    sealed = ndimage.binary_closing(inside, ndimage.generate_binary_structure(3, 2), 2)
    solid[sealed & ~inside] = SURFACE_LEVEL * 2
    inside |= sealed
    if photos is not None:
        hidden = unseen_inside(inside, low, voxel, photos[0])
        solid[hidden] = 1
        inside |= hidden
    solid[ndimage.binary_fill_holes(inside) & ~inside] = 1
    if solid.max() <= SURFACE_LEVEL or solid.min() >= SURFACE_LEVEL:
        raise PipelineError("The scene is too thin or transparent for a mesh.")

    vertices, faces, _, _ = marching_cubes(solid, SURFACE_LEVEL)
    faces = _drop_specks(vertices, faces.astype(np.int64))
    triangles, texture_size = TRIANGLES[detail], TEXTURE_SIZE[detail]
    if len(faces) > triangles:
        vertices, faces = fast_simplification.simplify(
            vertices.astype(np.float32), faces.astype(np.int32),
            target_count=triangles,
        )
    used, faces = np.unique(faces, return_inverse=True)
    vertices, faces = vertices[used], faces.reshape(-1, 3)

    points = low + (vertices + 0.5) * voxel
    corners = points[faces]
    flat = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    middle = vertices[faces].mean(1).T
    inward = np.stack([
        ndimage.map_coordinates(ndimage.sobel(solid, axis), middle, order=1)
        for axis in range(3)
    ], 1)
    if (flat * inward).sum() > 0:  # faces must look away from the solid
        faces, flat = faces[:, ::-1], -flat
    normals = _corner_normals(points, faces, flat)

    source, faces, uvs = unwrap(points, faces, texture_size)
    points, normals = points[source], normals[source]
    splats["axes"] = rotations(splats["turn"])
    # The solid itself is smoother and finer than the few triangles made from it.
    soft = ndimage.gaussian_filter(solid, FINE_SMOOTHING)
    slopes = [ndimage.sobel(soft, axis) for axis in range(3)]

    def fine(places: np.ndarray) -> np.ndarray:
        at = ((places - low) / voxel - 0.5).T
        outward = -np.stack([
            ndimage.map_coordinates(slope, at, order=1, mode="nearest") for slope in slopes
        ], 1)
        return outward / (np.linalg.norm(outward, axis=1, keepdims=True) + 1e-12)

    def paint(places: np.ndarray, directions: np.ndarray) -> np.ndarray:
        colors = _paint(places, splats, voxel)
        if photos is None or not photos[0]:
            return colors
        evenly = places[:: max(1, len(places) // 1_500_000)]
        return paint_from_photos(places, directions, evenly, *photos, colors)

    def rough(places: np.ndarray, colors: np.ndarray) -> np.ndarray:
        step, few = max(1, len(places) // 60_000), max(1, len(places) // 600_000)
        return estimate_roughness(
            places, colors, (places[::step], fine(places[::step]), colors[::step]),
            places[::few], *photos,
        )

    tangents, material = _bake(
        points, normals, faces, uvs, texture_size, paint, fine,
        rough if photos is not None and photos[0] else UNKNOWN,
    )

    if up is not None:
        turn = _rotation_between(np.asarray(up, float), np.array([0.0, 1.0, 0.0]))
        points, normals = points @ turn.T, normals @ turn.T
        tangents[:, :3] = tangents[:, :3] @ turn.T
        ahead = None if front is None else turn @ front - points.mean(0)
        turn = _square_up(points, ahead)
        points, normals = points @ turn.T, normals @ turn.T
        tangents[:, :3] = tangents[:, :3] @ turn.T
    points = _set_down(points)
    target.parent.mkdir(parents=True, exist_ok=True)
    _write_glb(target, points, normals, tangents, uvs, faces, material)
    logger.info("Wrote %s: %d triangles", target, len(faces))
    return len(faces)


def finish_triposr(
    source: Path, target: Path, detail: Detail = Detail.BALANCED, tilt: float = 0
) -> int:
    """Clean up, reduce and paint a TripoSR model; return its triangle count.

    TripoSR stores a colour per corner and no material. glTF then assumes bare
    metal, which looks almost black, and fewer corners would mean blurrier
    colours. A texture and a matt material solve both. One photo does not show
    how rough something is, so that is one assumed value.

    TripoSR assumes a level camera. An object seen from above comes out leaning
    towards the viewer, so it is turned back by ``tilt`` degrees.
    """
    import fast_simplification
    import trimesh
    from scipy.spatial import cKDTree

    try:
        mesh = trimesh.load(source, file_type="glb", force="mesh", process=False)
        colors = np.asarray(mesh.visual.vertex_colors, np.float32)[:, :3] / 255
        # Its model stands on Z and looks along X. glTF wants Y and Z.
        original = np.asarray(mesh.vertices, np.float32)[:, [1, 2, 0]]
        sine, cosine = np.sin(np.radians(tilt)), np.cos(np.radians(tilt))
        lean = np.array([[1, 0, 0], [0, cosine, sine], [0, -sine, cosine]], np.float32)
        original = original @ lean.T
        faces = _drop_specks(original, np.asarray(mesh.faces, np.int64))
    except Exception as exc:  # noqa: BLE001 - many ways to be malformed
        raise PipelineError("TripoSR wrote a model that cannot be read.") from exc

    corners = original[faces]
    directions = _corner_normals(
        original, faces,
        np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]),
    )
    points, size = original, TEXTURE_SIZE[detail]
    if len(faces) > TRIANGLES[detail]:
        points, faces = fast_simplification.simplify(
            points, faces.astype(np.int32), target_count=TRIANGLES[detail]
        )
    used, faces = np.unique(faces, return_inverse=True)
    points, faces = points[used], faces.reshape(-1, 3)
    corners = points[faces]
    flat = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    normals = _corner_normals(points, faces, flat)
    index, faces, uvs = unwrap(points, faces, size)
    points, normals = points[index], normals[index]

    tree = cKDTree(original)

    def paint(places: np.ndarray, _normals: np.ndarray) -> np.ndarray:
        distance, near = tree.query(places, k=4, workers=-1)
        weight = 1 / (distance**2 + 1e-10)
        return np.einsum("nk,nkc->nc", weight, colors[near]) / weight.sum(1, keepdims=True)

    def fine(places: np.ndarray) -> np.ndarray:
        _, near = tree.query(places, k=4, workers=-1)
        return directions[near].mean(1)

    tangents, material = _bake(points, normals, faces, uvs, size, paint, fine, UNKNOWN)
    points = _set_down(points)
    target.parent.mkdir(parents=True, exist_ok=True)
    _write_glb(target, points, normals, tangents, uvs, faces, material)
    return len(faces)
