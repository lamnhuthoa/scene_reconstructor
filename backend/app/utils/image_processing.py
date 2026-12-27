import logging
from pathlib import Path
from typing import BinaryIO, Tuple

from PIL import Image, ImageOps

logger = logging.getLogger(__name__)

TARGET_SIZE = (512, 512)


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


def preprocess_image(
    input_path: Path,
    output_path: Path,
    target_size: Tuple[int, int] = TARGET_SIZE,
    remove_background: bool = True
) -> Path:
    """
    Preprocess image for 3D reconstruction.
    
    - Resize to target size
    - Optionally remove background
    - Convert to RGBA PNG
    """
    logger.info(f"Preprocessing image: {input_path}")
    
    with Image.open(input_path) as img:
        if img.mode != "RGBA":
            img = img.convert("RGBA")
        
        img.thumbnail(target_size, Image.Resampling.LANCZOS)
        
        new_img = Image.new("RGBA", target_size, (255, 255, 255, 0))
        
        paste_x = (target_size[0] - img.width) // 2
        paste_y = (target_size[1] - img.height) // 2
        new_img.paste(img, (paste_x, paste_y))
        
        img = new_img
    
    if remove_background:
        try:
            from rembg import remove
            logger.info("Removing background...")
            img = remove(img)
        except ImportError:
            logger.warning("rembg not installed, skipping background removal")
        except Exception as e:
            logger.warning(f"Background removal failed: {e}")
    
    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(output_path, "PNG")
    logger.info(f"Preprocessed image saved to: {output_path}")
    
    return output_path
