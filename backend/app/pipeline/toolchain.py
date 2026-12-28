"""Find and prepare the external programs the pipeline runs."""

from __future__ import annotations

import logging
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Optional

from ..core.config import REPO_ROOT

logger = logging.getLogger(__name__)

AI_PIPELINE_DIR = REPO_ROOT / "ai_pipeline"
ENGINES_DIR = REPO_ROOT / "engines"
SCRIPTS_DIR = REPO_ROOT / "backend" / "scripts"
RENDER_SCRIPT = SCRIPTS_DIR / "render_views.py"
TRIPOSR_SCRIPT = SCRIPTS_DIR / "run_triposr.py"
REPOSITORIES = {
    "3dgrut": "https://github.com/nv-tlabs/3dgrut.git",
    "colmap": "https://github.com/colmap/colmap.git",
}


def venv_python(folder: Path) -> Path:
    """The Python of a tool that lives in its own virtual environment."""
    if os.name == "nt":
        return folder / ".venv" / "Scripts" / "python.exe"
    return folder / ".venv" / "bin" / "python"


def help_text(command: list[str]) -> Optional[str]:
    """The options a program lists, or ``None`` when it did not answer."""
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("Could not run %s: %s", command[0], exc)
        return None
    text = result.stdout + result.stderr
    if "--" not in text:  # an error message, for example that memory ran out
        logger.warning("%s listed no options: %s", command[0], text.strip()[-300:])
        return None
    return text


def find_brush() -> Optional[str]:
    """Locate Brush from ``BRUSH_PATH``, or on PATH."""
    configured = os.environ.get("BRUSH_PATH", "").strip()
    if configured:
        return shutil.which(configured)
    return shutil.which("brush_app") or shutil.which("brush")


def brush_steps_flag(text: str) -> Optional[str]:
    """The option for the training length, which was renamed after 0.3."""
    for flag in ("--total-train-iters", "--total-steps"):
        if flag in text:
            return flag
    return None


def clone_missing_repositories(pipeline_dir: Path) -> None:
    """Fetch 3DGRUT and COLMAP on the first start. Failing is not fatal."""
    pipeline_dir.mkdir(parents=True, exist_ok=True)
    git = shutil.which("git")
    for name, url in REPOSITORIES.items():
        target = pipeline_dir / name
        if target.exists():
            continue
        if not git:
            logger.warning("git is not installed, so %s was not fetched.", name)
            return
        logger.info("Cloning %s into %s", url, target)
        try:
            subprocess.run(
                [git, "clone", "--depth", "1", url, str(target)], check=True, timeout=300
            )
        except (OSError, subprocess.SubprocessError) as exc:
            logger.warning("Could not clone %s: %s", name, exc)


def find_colmap(pipeline_dir: Path) -> Optional[str]:
    candidates = ["colmap", "COLMAP.bat", "colmap.bat"]
    for candidate in candidates:
        resolved = shutil.which(candidate)
        if resolved:
            return resolved
    local_candidates = [
        pipeline_dir / "colmap" / "COLMAP.bat",
        pipeline_dir / "colmap" / "colmap.bat",
        pipeline_dir / "colmap" / "COLMAP.exe",
        pipeline_dir / "colmap" / "colmap.exe",
        Path(r"C:\Program Files\COLMAP\COLMAP.bat"),
        Path(r"C:\Program Files\COLMAP\COLMAP.exe"),
        Path(r"C:\Program Files\colmap\COLMAP.bat"),
        Path(r"C:\Program Files\colmap\COLMAP.exe"),
    ]
    for candidate in local_candidates:
        if candidate.exists():
            return str(candidate)
    return None


_PROBE = (
    "import torch; "
    "ok=torch.cuda.is_available(); "
    "name=torch.cuda.get_device_name(0) if ok else ''; "
    "print(f'{int(ok)}|{name}')"
)


def ask_torch(python: Path) -> Optional[bool]:
    """Whether the PyTorch of this Python can use a card; ``None`` when it did not answer."""
    if not python.exists():
        return None
    try:
        result = subprocess.run(
            [str(python), "-c", _PROBE],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("Asking %s for a graphics card failed: %s", python, exc)
        return None
    flag, _, name = result.stdout.strip().rpartition("\n")[2].partition("|")
    if result.returncode == 0 and flag in ("0", "1"):
        logger.info("%s can use %s", python, name or "no graphics card")
        return flag == "1"
    logger.warning(
        "%s did not say whether it can use a graphics card (exit %s): %s",
        python, result.returncode, result.stderr.strip()[-300:],
    )
    return None


def detect_device(python: Path, known: Optional[str] = None) -> str:
    """``cuda:0`` when 3DGRUT can use a card, or ``cpu``. ``known`` is the answer of an earlier check.

    Asks the environment of 3DGRUT, because the training runs there. The Python
    of the backend usually has no PyTorch at all.
    """
    answer = ask_torch(python)
    if answer is None and python.exists() and known:
        # No answer is not "no card": a training can leave too little time or
        # memory for the check.
        return known
    if answer is None:
        try:
            import torch

            answer = torch.cuda.is_available()
        except ImportError:
            answer = False
    return "cuda:0" if answer else "cpu"


def colmap_uses_gpu(text: str) -> Optional[bool]:
    """Whether this COLMAP was built for NVIDIA cards, from its first line. ``None`` when it does not say."""
    found = re.search(r"\bwith(out)? (?:CUDA|GPU)\b", text)
    return None if found is None else found[1] is None


def _detect_cuda_home() -> Optional[str]:
    """Locate the CUDA toolkit install directory for 3DGRUT subprocesses."""
    existing = os.environ.get("CUDA_HOME") or os.environ.get("CUDA_PATH")
    if existing and (Path(existing) / "bin" / "nvcc.exe").exists():
        return existing
    nvcc = shutil.which("nvcc")
    if nvcc:
        return str(Path(nvcc).parent.parent)
    cuda_root = Path(r"C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA")
    if cuda_root.exists():
        candidates = sorted(
            (p for p in cuda_root.iterdir() if p.is_dir()),
            key=lambda p: p.name,
            reverse=True,
        )
        for candidate in candidates:
            if (candidate / "bin" / "nvcc.exe").exists():
                return str(candidate)
    return None


def find_vcvarsall() -> Optional[str]:
    """Locate a CUDA-compatible VS 2019/2022 vcvarsall.bat for the build toolchain."""
    candidates = [
        r"C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvarsall.bat",
        r"C:\Program Files\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvarsall.bat",
        r"C:\Program Files (x86)\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvarsall.bat",
        r"C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvarsall.bat",
        r"C:\Program Files (x86)\Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvarsall.bat",
        r"C:\Program Files (x86)\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvarsall.bat",
        r"C:\Program Files (x86)\Microsoft Visual Studio\2019\BuildTools\VC\Auxiliary\Build\vcvarsall.bat",
    ]
    for candidate in candidates:
        if Path(candidate).exists():
            return candidate
    return None


def training_env() -> dict[str, str]:
    """Build the env vars required by 3DGRUT's JIT CUDA/slang compilation."""
    env = os.environ.copy()
    cuda_home = _detect_cuda_home()
    if cuda_home:
        env["CUDA_HOME"] = cuda_home
        env["CUDA_PATH"] = cuda_home
        env["PATH"] = (
            str(Path(cuda_home) / "bin") + os.pathsep + env.get("PATH", "")
        )
    env.setdefault("TORCH_CUDA_ARCH_LIST", "7.5;8.0;8.6;9.0+PTX")
    env.setdefault("DISTUTILS_USE_SDK", "1")
    # Safety net: if nvcc still picks up an unsupported host compiler,
    # tell it to override the version check instead of erroring out.
    prepend = env.get("NVCC_PREPEND_FLAGS", "")
    if "--allow-unsupported-compiler" not in prepend:
        env["NVCC_PREPEND_FLAGS"] = (
            (prepend + " " if prepend else "") + "--allow-unsupported-compiler"
        )
    # Force UTF-8 for child-process stdout/stderr. When we pipe the
    # subprocess output, Python defaults sys.stdout to the locale encoding
    # (cp1252 on Windows), which then crashes the child with
    # ``UnicodeEncodeError: 'charmap' codec can't encode character '\U0001f4f7'``
    # the moment 3DGRUT logs a line containing an emoji (e.g. 📷).
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    # Rich (used by 3DGRUT for its training-progress UI) auto-detects
    # whether stdout is a TTY. We capture stdout via subprocess.PIPE so
    # the frontend log panel can mirror it -- which makes Rich downgrade
    # to a near-silent mode unless we explicitly tell it to keep emitting
    # the colored progress bars and tables. Override any inherited value
    # of ``FORCE_COLOR=0`` from the parent shell.
    env["FORCE_COLOR"] = "1"
    env["RICH_FORCE_TERMINAL"] = "1"
    # Rich truncates long progress strings (showing "...") when it thinks
    # terminal width is narrow. Force a wider virtual terminal so fields
    # like "Speed" and "Elapsed" render fully in captured output.
    env.setdefault("COLUMNS", "220")
    env.setdefault("LINES", "50")
    env["PYTHONUNBUFFERED"] = "1"
    return env


def grut_command(python: Path, script: str, arguments: list[str]) -> list[str] | str:
    """A command that runs in the 3DGRUT environment.

    On Windows its GPU code is compiled on first use, which needs the settings
    of Visual Studio. ``vcvarsall.bat`` sets them, and only a shell can run it.
    """
    vcvarsall = find_vcvarsall() if os.name == "nt" else None
    if not vcvarsall:
        return [str(python), script, *arguments]
    quoted = " ".join(
        f'"{a}"' if " " in a or "\\" in a else a for a in (script, *arguments)
    )
    return f'call "{vcvarsall}" x64 >NUL && "{python}" {quoted}'
