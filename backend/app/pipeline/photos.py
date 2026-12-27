"""Check, clean and prepare uploaded photos."""

import logging
import shutil
from collections import Counter
from pathlib import Path
from typing import BinaryIO

from PIL import Image, ImageOps

logger = logging.getLogger(__name__)



# Pillow reports multi-picture JPEGs (common on phones) as MPO.
_EXTENSION_BY_FORMAT = {"JPEG": ".jpg", "MPO": ".jpg", "PNG": ".png", "WEBP": ".webp"}
# A small file can declare a huge canvas and use up the memory when decoded.
MAX_PIXELS = 150_000_000
THUMBNAIL_SIZE = (640, 640)


class InvalidImageError(ValueError):
    """The file is not an image we accept. The message is safe to show."""


def inspect_image(source: BinaryIO | Path) -> str:
    """Check the real content of an image and return its file extension.

    The name and declared type are ignored because the sender controls both.
    """
    try:
        with Image.open(source, formats=("JPEG", "PNG", "WEBP")) as img:
            image_format, (width, height) = img.format, img.size
            if width * height > MAX_PIXELS:
                raise InvalidImageError(
                    f"image is too large ({width} x {height} pixels)."
                )
            img.verify()
    except InvalidImageError:
        raise
    except Image.DecompressionBombError as exc:
        raise InvalidImageError("image has too many pixels.") from exc
    except Exception as exc:  # noqa: BLE001 - Pillow raises many types here
        raise InvalidImageError(
            "not a valid JPG, PNG or WebP image."
        ) from exc
    return _EXTENSION_BY_FORMAT[image_format or ""]


def prepare_photo(source: Path, target: Path, max_side: int = 2048) -> None:
    """Save an upright PNG, keeping transparency, small enough for a model."""
    with Image.open(source) as img:
        photo = ImageOps.exif_transpose(img)
        photo = photo.convert("RGBA" if "A" in photo.getbands() else "RGB")
        photo.thumbnail((max_side, max_side))
        clean = Image.new(photo.mode, photo.size)
        clean.paste(photo)
        clean.save(target, "PNG")


def make_thumbnail(source: Path, target: Path) -> bool:
    """Write a small preview without the photo's metadata (GPS, camera)."""
    try:
        with Image.open(source) as img:
            preview = ImageOps.exif_transpose(img).convert("RGB")
            preview.thumbnail(THUMBNAIL_SIZE)
            clean = Image.new("RGB", preview.size)
            clean.paste(preview)
            clean.save(target, "WEBP", quality=80)
        return True
    except Exception as exc:  # noqa: BLE001 - a missing preview is not fatal
        logger.warning("Could not create a thumbnail from %s: %s", source, exc)
        return False


def normalize_photos(image_paths: list[Path], dataset_dir: Path) -> None:
    """Copy the photos as upright JPEGs of one size.

    COLMAP is told that one camera took all of them, so the sizes must match.
    A photo in the other orientation is turned rather than stretched, because
    stretching changes the geometry.
    """
    input_dir = dataset_dir / "input"
    shutil.rmtree(dataset_dir, ignore_errors=True)
    input_dir.mkdir(parents=True)

    sizes = []
    for path in image_paths:
        with Image.open(path) as image:
            sizes.append(ImageOps.exif_transpose(image).size)
    target = Counter(sizes).most_common(1)[0][0]
    logger.info("Preparing %d photos as %dx%d", len(image_paths), *target)

    for index, path in enumerate(image_paths):
        with Image.open(path) as image:
            photo = ImageOps.exif_transpose(image).convert("RGB")
        if photo.size != target and (photo.width > photo.height) != (target[0] > target[1]):
            photo = photo.transpose(Image.Transpose.ROTATE_90)
        if photo.size != target:
            photo = photo.resize(target, Image.Resampling.LANCZOS)
        photo.save(input_dir / f"view_{index:03d}.jpg", "JPEG", quality=98)
