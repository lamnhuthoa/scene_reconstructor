"""Estimate from photos how rough a surface is.

A rough surface looks the same from everywhere. On a smooth one the reflections of
lamps and windows move with the camera, so the same point is much brighter in a few of
the photos. How often and how strongly that happens tells how smooth it is.

This is an estimate. Nobody knows the light in the room, a bright matt surface looks
much like a bright silky one, and cameras or shapes that are slightly wrong also change
the brightness. Those errors make points darker as often as brighter, so only what is
left over on the bright side counts, and each main colour of the model gets one value.
"""

from __future__ import annotations

import logging
from pathlib import Path

import numpy as np

from .colmap_model import View
from .photo_paint import some_views
from .visibility import Surface, look_up

logger = logging.getLogger(__name__)

UNKNOWN = 0.8
"""What is assumed without enough photos: most things are rather matt."""

PHOTO_SIDE = 500  # pixels: small errors of the cameras must not matter
LEAST_VIEWS = 6
MATERIALS = 6  # colours that are told apart
LEAST_POINTS = 500  # for a colour: fewer say too little
SHADE = 0.4  # how much light and dark count, against the hue
# Measured on a computed sphere under two lamps and a window, seen by 39 cameras, and
# moved towards rough, because real photos have more errors than the 10% noise there.
_EXCESS = (0.0, 0.035, 0.06, 0.1, 0.2)
_ROUGHNESS = (0.9, 0.8, 0.6, 0.45, 0.25)


def _brightness(places, normals, surface, views, images) -> np.ndarray:
    """The brightness of each place in each photo, in linear light; NaN where not seen."""
    from PIL import Image

    shape, rows = Surface(surface), []
    for view, path in some_views(views, images):
        with Image.open(path) as photo:
            photo.draft("RGB", (PHOTO_SIDE, PHOTO_SIDE))
            photo = photo.convert("RGB")
            photo.thumbnail((PHOTO_SIDE, PHOTO_SIDE), Image.Resampling.BOX)
            linear = (np.asarray(photo, np.float32) / 255) ** 2.2
        light = linear @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        at, pixel, _, _ = shape.look(view).see(places, normals, 0.35)
        values, inside = look_up(light, view, pixel)
        row = np.full(len(places), np.nan, np.float32)
        row[at[inside]] = values
        rows.append(row)
    return np.array(rows, np.float32).reshape(-1, len(places))


def _same_exposure(light: np.ndarray) -> np.ndarray:
    """Undo that a camera takes some photos brighter than others."""
    logs = np.log(light + 0.02)
    gain = np.zeros((len(logs), 1), np.float32)
    for _ in range(4):
        usual = np.nanmedian(logs - gain, 0)
        gain = np.nan_to_num(np.nanmedian(logs - usual, 1, keepdims=True))
    return light * np.exp(-gain)


def excess(light: np.ndarray) -> np.ndarray:
    """How much further points go up than down, squared, in units of a usual brightness."""
    usual = np.nanmedian(light, 0)
    change = (light - usual) / max(float(np.percentile(usual, 75)), 1e-3)
    return np.nanmean(np.sign(change) * change**2, 0)


def estimate_roughness(
    places: np.ndarray,
    colors: np.ndarray,
    sample: tuple[np.ndarray, np.ndarray, np.ndarray],
    surface: np.ndarray,
    views: list[View],
    images: Path,
) -> np.ndarray:
    """Roughness (0 to 1) for ``places`` with their ``colors``.

    ``sample`` has places, normals and colours spread over the model, on which it is
    measured. ``surface`` is a dense sample of the whole model.
    """
    from scipy.cluster.vq import kmeans2
    from scipy.spatial import cKDTree

    unknown = np.full(len(places), UNKNOWN, np.float32)
    points, normals, tones = sample
    light = _brightness(points, normals, surface, views, images)
    enough = (~np.isnan(light)).sum(0) >= LEAST_VIEWS if len(light) else np.zeros(len(points), bool)
    if enough.sum() < 2 * LEAST_POINTS:
        return unknown
    light, points, tones = light[:, enough], points[enough], tones[enough]
    bright = excess(_same_exposure(light))

    # What has one colour is most likely one material. Taking all its points together
    # holds even when the shape or the light is wrong on one side of the model.
    kinds = _kinds(tones)
    centers, _ = kmeans2(kinds, MATERIALS, minit="++", seed=0)
    _, kind = cKDTree(centers).query(kinds)
    roughness = np.full(MATERIALS, np.nan)
    for index in range(MATERIALS):
        own = bright[kind == index]
        if len(own) >= LEAST_POINTS:
            roughness[index] = np.interp(np.sqrt(max(_steady_mean(own), 0)), _EXCESS, _ROUGHNESS)
    roughness[np.isnan(roughness)] = np.nanmedian(roughness)

    # Between two colours the value changes softly.
    distance, near = cKDTree(centers).query(_kinds(colors), k=2, workers=-1)
    weight = 1 / (distance**4 + 1e-9)
    result = ((roughness[near] * weight).sum(1) / weight.sum(1)).astype(np.float32)
    logger.info("Roughness from the photos: %s", np.unique(roughness.round(2)).tolist())
    return result


def _steady_mean(values: np.ndarray) -> float:
    """The mean without the highest and the lowest tenth."""
    tenth = len(values) // 10
    return float(np.sort(values)[tenth : len(values) - tenth].mean())


def _kinds(colors: np.ndarray) -> np.ndarray:
    """Colours in which the same thing in the light and in the shade is similar."""
    total = colors.sum(1, keepdims=True)
    return np.hstack([colors / (total + 0.05), total / 3 * SHADE])
