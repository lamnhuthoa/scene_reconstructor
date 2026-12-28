"""Print the section of one version from CHANGELOG.md, and how to get its image.

    python release_notes.py VERSION [IMAGE DIGEST]
"""

import re
import sys
from pathlib import Path


def notes(version: str) -> str:
    text = (Path(__file__).parents[1] / "CHANGELOG.md").read_text(encoding="utf-8")
    found = re.search(rf"^## \[{re.escape(version)}\][^\n]*\n(.+?)(?=^## \[|\Z)", text, re.DOTALL | re.MULTILINE)
    if not found or not found[1].strip():
        raise SystemExit(f"CHANGELOG.md has no section for {version}.")
    return found[1].strip()


def main(version: str, image: str = "", digest: str = "") -> None:
    repository = image.removeprefix("ghcr.io/")
    # Links of the changelog start at the project folder, and a release page is elsewhere.
    text = re.sub(r"\]\((?!https?:|#)", f"](https://github.com/{repository}/blob/v{version}/", notes(version)) if image else notes(version)
    print(text)
    if image:
        print(f"""
### Get it

```bash
docker run -p 127.0.0.1:8002:8002 -v scenes:/data {image}:{version}
```

Then open <http://localhost:8002> and enter the access key from the terminal. More in [Docker](https://github.com/{repository}/blob/v{version}/docs/docker.md).

The exact image is `{image}@{digest}`. To check that it was built from this repository:

```bash
gh attestation verify oci://{image}:{version} --repo {repository}
```""")


if __name__ == "__main__":
    main(*sys.argv[1:])
