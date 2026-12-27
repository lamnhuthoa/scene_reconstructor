"""Run TripoSR's own ``run.py`` with its weak spots replaced.

TripoSR needs ``torchmcubes``, which must be compiled against the exact PyTorch
and CUDA of the computer, and often fails to. When it is missing, scikit-image
does the same step, a few seconds slower.

Its background remover is rembg, whose default model is now a 1 GB download for
non-commercial use only. The smaller IS-Net model has no such limit, but leaves
a faint haze. TripoSR would count that as part of the object and make it small.

Runs in TripoSR's environment, from its folder, with the arguments of ``run.py``.
"""

from __future__ import annotations

import importlib.util
import os
import runpy
import sys
import types


def provide_marching_cubes() -> None:
    if importlib.util.find_spec("torchmcubes") is not None:
        return

    def marching_cubes(volume, threshold):
        import torch
        from skimage.measure import marching_cubes as trace

        # Both walk the same grid, but torchmcubes returns corners as (z, y, x)
        # and the solid side of TripoSR's field is the lower one.
        vertices, faces, _, _ = trace(
            volume.cpu().numpy(), float(threshold), gradient_direction="ascent"
        )
        return (
            torch.from_numpy(vertices[:, ::-1].copy()).to(volume),
            torch.from_numpy(faces.copy()).to(volume.device).long(),
        )

    module = types.ModuleType("torchmcubes")
    module.marching_cubes = marching_cubes
    sys.modules["torchmcubes"] = module


def clean_edges(image):
    """Remove nearly transparent pixels and small loose spots."""
    import numpy as np
    from PIL import Image
    from scipy import ndimage

    pixels = np.array(image)
    alpha = pixels[..., 3]
    pieces, count = ndimage.label(alpha > 40)
    if count:
        sizes = np.bincount(pieces.ravel())
        sizes[0] = 0
        # One texel more keeps the soft edge.
        keep = ndimage.binary_dilation(sizes[pieces] >= sizes.max() * 0.01)
        pixels[..., 3] = np.where(keep, alpha, 0)
    return Image.fromarray(pixels)


def choose_background_model() -> None:
    import rembg

    remove = rembg.remove
    rembg.remove = lambda image, **options: clean_edges(remove(image, **options))

    create = rembg.new_session
    rembg.new_session = lambda name="isnet-general-use", *args, **options: create(
        name, *args, **options
    )


if __name__ == "__main__":
    sys.path.insert(0, os.getcwd())
    provide_marching_cubes()
    choose_background_model()
    sys.argv[0] = "run.py"
    runpy.run_path("run.py", run_name="__main__")
