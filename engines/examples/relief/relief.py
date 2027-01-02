"""Turn a photo into a relief: python relief.py PHOTO MODEL.glb --triangles 50000"""

import argparse

import numpy as np
import trimesh
from PIL import Image

parser = argparse.ArgumentParser()
parser.add_argument("photo")
parser.add_argument("model")
parser.add_argument("--triangles", type=int, default=50_000)
parser.add_argument("--depth", type=float, default=0.1)
parser.add_argument("--invert", action="store_true")
chosen = parser.parse_args()
photo = Image.open(chosen.photo).convert("RGB")

# A grid with the shape of the photo and about the wanted number of triangles.
ratio = photo.width / photo.height
rows = max(2, int((chosen.triangles / 2 / ratio) ** 0.5))
columns = max(2, int(rows * ratio))
height = np.asarray(photo.convert("L").resize((columns, rows))) / 255
height = (1 - height if chosen.invert else height) * chosen.depth

u, v = np.meshgrid(np.linspace(0, 1, columns), np.linspace(1, 0, rows))
points = np.stack([(u - 0.5) * ratio, v, height], 2).reshape(-1, 3)

corner = np.arange(rows * columns).reshape(rows, columns)
a, b = corner[:-1, :-1].ravel(), corner[:-1, 1:].ravel()
c, d = corner[1:, :-1].ravel(), corner[1:, 1:].ravel()
faces = np.concatenate([np.stack([a, c, b], 1), np.stack([b, c, d], 1)])

material = trimesh.visual.material.PBRMaterial(
    baseColorTexture=photo, metallicFactor=0.0, roughnessFactor=1.0
)
look = trimesh.visual.TextureVisuals(np.stack([u.ravel(), v.ravel()], 1), material=material)
trimesh.Trimesh(points, faces, visual=look, process=False).export(chosen.model)
print(f"Wrote {len(faces)} triangles")
