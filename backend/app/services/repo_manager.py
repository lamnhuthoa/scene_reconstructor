from __future__ import annotations

import logging
import subprocess
from pathlib import Path
from typing import Optional

logger = logging.getLogger(__name__)

REPO_URLS = {
    "3dgrut": "https://github.com/nv-tlabs/3dgrut.git",
    "colmap": "https://github.com/colmap/colmap.git",
}

REPO_ROOT = Path(__file__).parent.parent.parent.parent / "ai_pipeline"


def clone_if_missing(repo_key: str, target_dir: Optional[Path] = None) -> bool:
    """
    Clone the repo if missing. Returns True if present or cloned, False if failed.
    """
    url = REPO_URLS.get(repo_key)
    if not url:
        logger.warning(f"No URL for repo {repo_key}")
        return False
    if target_dir is None:
        target_dir = REPO_ROOT / repo_key
    if target_dir.exists():
        logger.info(f"Repo {repo_key} already exists at {target_dir}")
        return True
    logger.info(f"Cloning {repo_key} from {url} to {target_dir}")
    try:
        subprocess.run([
            "git", "clone", "--depth", "1", url, str(target_dir)
        ], check=True, timeout=300)
        return True
    except Exception as e:
        logger.error(f"Failed to clone {repo_key}: {e}")
        return False


def ensure_all_repos():
    results = {}
    for key in REPO_URLS:
        results[key] = clone_if_missing(key)
    return results
