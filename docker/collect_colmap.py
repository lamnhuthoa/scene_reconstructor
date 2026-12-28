"""Copy COLMAP and only the libraries it loads out of a conda environment.

The whole environment has 1.7 GB: Qt tools, headers, video codecs, another Python.
The program needs a quarter of that. The licence texts of what is copied come along.

    python collect_colmap.py ENVIRONMENT TARGET
"""

import json
import shutil
import subprocess
import sys
from pathlib import Path


def libraries(program: Path, inside: Path) -> dict[str, Path]:
    """The libraries of ``program`` from the environment, by the name it asks for."""
    text = subprocess.run(["ldd", program], check=True, capture_output=True, text=True).stdout
    found = {}
    for line in text.splitlines():
        name, arrow, rest = line.strip().partition(" => ")
        if "not found" in line:
            raise SystemExit(f"A library is missing: {line.strip()}")
        path = Path(rest.split(" (")[0]) if arrow else None
        if path and path.is_relative_to(inside):
            found[name] = path
    return found


def check_processor(environment: Path) -> None:
    """Stop when a package was chosen for a newer processor than many people have."""
    for record in (environment / "conda-meta").glob("*.json"):
        package = json.loads(record.read_text())
        if package["name"] == "_x86_64-microarch-level" and int(package["version"]) > 1:
            raise SystemExit("colmap.lock is for new processors only. docs/releasing.md says how to write it.")


def main(environment: Path, target: Path) -> None:
    check_processor(environment)
    program = environment / "bin" / "colmap"
    wanted = libraries(program, environment)
    (target / "bin").mkdir(parents=True)
    (target / "lib").mkdir()
    shutil.copy2(program, target / "bin" / "colmap")
    copied: dict[Path, str] = {}
    for name, path in wanted.items():
        shutil.copy2(path.resolve(), target / "lib" / name)
        copied[path.resolve()] = name
    # One file can stand for several libraries, and ldd names only the first of them.
    for other in (environment / "lib").glob("*.so*"):
        name = copied.get(other.resolve())
        if name and not (target / "lib" / other.name).exists():
            (target / "lib" / other.name).symlink_to(name)

    real = {path.resolve().relative_to(environment).as_posix() for path in wanted.values()}
    real.add("bin/colmap")
    rows, without_text = [], []
    for record in sorted((environment / "conda-meta").glob("*.json")):
        package = json.loads(record.read_text())
        if real.isdisjoint(package["files"]):
            continue
        texts = Path(package["extracted_package_dir"]) / "info" / "licenses"
        if texts.is_dir():
            shutil.copytree(texts, target / "licenses" / package["name"])
        else:
            without_text.append(package["name"])
        rows.append(f"{package['name']}\t{package['version']}\t{package.get('license', '')}\t{package['url']}")
    # The GCC runtime keeps its texts here.
    if (shared := environment / "share" / "licenses").is_dir():
        shutil.copytree(shared, target / "licenses" / "shared", symlinks=False)
    (target / "licenses" / "packages.tsv").write_text("name\tversion\tlicence\tfrom\n" + "\n".join(rows) + "\n")
    print(f"{len(wanted)} libraries from {len(rows)} packages. No licence text: {without_text}")


if __name__ == "__main__":
    main(*(Path(argument).resolve() for argument in sys.argv[1:3]))
