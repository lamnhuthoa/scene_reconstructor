"""Download the two small models that the image brings along, and check what arrives.

    python fetch_models.py TARGET
"""

import hashlib
import re
import sys
import time
import urllib.request
from pathlib import Path

# The address and the hash of the photo check are kept where it is used.
GUARD = (Path(__file__).parent / "photo_guard.py").read_text(encoding="utf-8")
GUARD_HASH = re.search(r'MODEL_SHA256 = "(\w+)"', GUARD)[1]
GUARD_URL = "".join(re.findall(r'"([^"]+)"', re.search(r"MODEL_URL = \((.+?)\)", GUARD, re.DOTALL)[1]))

MODELS = {
    # AdamCodd/vit-base-nsfw-detector, Apache-2.0
    f"photo-guard/photo-guard-{GUARD_HASH[:12]}.onnx": (GUARD_URL, GUARD_HASH),
    # IS-Net, Apache-2.0
    "rembg/isnet-general-use.onnx": (
        "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx",
        "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a",
    ),
}


def fetch(url: str) -> bytes:
    for wait in (5, 20, 60, 0):
        try:
            with urllib.request.urlopen(url, timeout=120) as source:
                return source.read()
        except OSError as problem:
            if not wait:
                raise
            print(f"{problem}. Trying again in {wait} seconds.", flush=True)
            time.sleep(wait)
    raise AssertionError


def main(target: Path) -> None:
    for name, (url, expected) in MODELS.items():
        data = fetch(url)
        if hashlib.sha256(data).hexdigest() != expected:
            raise SystemExit(f"{url} is not the expected file.")
        (target / name).parent.mkdir(parents=True, exist_ok=True)
        (target / name).write_bytes(data)
        print(name, len(data))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
