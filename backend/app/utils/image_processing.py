import logging
from pathlib import Path
from PIL import Image
from typing import Tuple, Optional

logger = logging.getLogger(__name__)

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_IMAGE_SIZE = 10 * 1024 * 1024  # 10MB
TARGET_SIZE = (512, 512)


def validate_image(file_path: Path) -> Tuple[bool, Optional[str]]:
    """
    Validate an image file.
    
    Returns:
        Tuple of (is_valid, error_message)
    """
    if not file_path.exists():
        return False, "File does not exist"
    
    if file_path.suffix.lower() not in ALLOWED_EXTENSIONS:
        return False, f"Invalid file type. Allowed: {', '.join(ALLOWED_EXTENSIONS)}"
    
    if file_path.stat().st_size > MAX_IMAGE_SIZE:
        return False, f"File too large. Maximum size: {MAX_IMAGE_SIZE // (1024*1024)}MB"
    
    try:
        with Image.open(file_path) as img:
            img.verify()
        return True, None
    except Exception as e:
        return False, f"Invalid image file: {str(e)}"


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
