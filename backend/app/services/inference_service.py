import asyncio
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Callable, Optional

from ..config import settings
from ..utils.glb import copy_glb
from ..utils.image_processing import prepare_photo
from . import engines

logger = logging.getLogger(__name__)

_ANSI_ESCAPE_RE = re.compile(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])")
_TRAIN_STEP_RE = re.compile(r"\bstep:\s*(\d+)\b", re.IGNORECASE)
_TRAIN_LOSS_RE = re.compile(r"\bloss:\s*([0-9]*\.?[0-9]+)\b", re.IGNORECASE)

REPO_ROOT = Path(__file__).parent.parent.parent.parent
AI_PIPELINE_DIR = REPO_ROOT / "ai_pipeline"
THREEDGRUT_REPO = REPO_ROOT / "ai_pipeline" / "3dgrut"
THREEDGRUT_PYTHON = engines.venv_python(THREEDGRUT_REPO)
LOCAL_COLMAP_DIR = REPO_ROOT / "ai_pipeline" / "colmap"
RENDER_SCRIPT = REPO_ROOT / "backend" / "scripts" / "render_views.py"


class JobCancelledError(RuntimeError):
    """Raised when a job is cancelled by the user."""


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


def _detect_vcvarsall() -> Optional[str]:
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


class InferenceService:
    """Run a multi-view 3DGRUT (NVIDIA 3D Gaussian Ray Tracing) pipeline."""

    MIN_INPUT_IMAGES = 1
    # Training schedule:
    #   * 30000 is the upstream 3DGS/3DGRUT default and what the README's
    #     MipNeRF360 benchmark numbers were produced with.
    #   * 50000 ("longer schedule") gives finer geometry on dense COLMAP
    #     captures. Expect ~25-40 min on an RTX A3000.
    # The ``positions`` LR scheduler is stretched to match (see
    # ``scheduler.positions.max_steps`` below).
    TRAIN_ITERATIONS = 50000

    # Multiplier applied to every Adam learning rate from base_gs.yaml.
    # Reverted to 1.0 in commit fixing "flat-looking" reconstructions:
    # the previous 0.5 halved the (already tiny) ``features_specular`` LR
    # which controls higher-order view-dependent SH coefficients, the very
    # thing that makes a splat scene read as 3D instead of cardboard. Only
    # the ``positions`` group has a scheduler in base_gs.yaml; every other
    # group has ``type: skip`` so its LR is constant across training, which
    # makes them very sensitive to scaling.
    LR_SCALE = 1.0
    VIEWER_CAMERA_UP = [0, -1, -0.6]
    VIEWER_INITIAL_CAMERA_POSITION = [-1, -4, 6]
    VIEWER_INITIAL_CAMERA_LOOK_AT = [0, 4, 0]
    VIEWER_SPLAT_ALPHA_THRESHOLD = 5
    LOSS_SAMPLING_STEP = 25

    def __init__(self):
        self._device: Optional[str] = None
        self._initialized = False
        self._runtime_error: Optional[str] = None
        self._colmap_executable: Optional[str] = None
        self._brush: Optional[str] = None
        self._brush_steps_flag: Optional[str] = None
        self._trainers = [
            engines.Engine(name, "The server is still starting.")
            for name in engines.TRAINERS
        ]
        self._camera_methods = [
            engines.Engine(name, "The server is still starting.")
            for name in engines.CAMERA_METHODS
        ]
        self._object_engines = [
            engines.Engine(name, "The server is still starting.")
            for name in engines.OBJECT_ENGINES
        ]
        self._cancel_lock = threading.Lock()
        self._cancelled_jobs: set[str] = set()
        self._active_processes: dict[str, subprocess.Popen] = {}
        self._training_data_lock = threading.Lock()
        self._loss_curves: dict[str, list[dict[str, float]]] = {}

    def request_cancel(self, job_id: str) -> bool:
        """Request cancellation and terminate the active subprocess if any."""
        with self._cancel_lock:
            self._cancelled_jobs.add(job_id)
            proc = self._active_processes.get(job_id)

        if proc is not None and proc.poll() is None:
            self._terminate_process(proc)
            return True
        return False

    def clear_cancel_request(self, job_id: str) -> None:
        with self._cancel_lock:
            self._cancelled_jobs.discard(job_id)
        with self._training_data_lock:
            self._loss_curves.pop(job_id, None)

    def _record_loss_point(self, job_id: Optional[str], step: int, loss: float) -> None:
        if not job_id:
            return
        with self._training_data_lock:
            series = self._loss_curves.setdefault(job_id, [])
            if series:
                last_step = int(series[-1]["step"])
                if step <= last_step:
                    return
                if step - last_step < self.LOSS_SAMPLING_STEP:
                    return
            series.append({"step": float(step), "loss": float(loss)})

    def _consume_loss_curve(self, job_id: Optional[str]) -> list[dict[str, float]]:
        if not job_id:
            return []
        with self._training_data_lock:
            return self._loss_curves.pop(job_id, [])

    def _is_cancel_requested(self, job_id: Optional[str]) -> bool:
        if not job_id:
            return False
        with self._cancel_lock:
            return job_id in self._cancelled_jobs

    def _register_process(self, job_id: Optional[str], proc: subprocess.Popen) -> None:
        if not job_id:
            return
        with self._cancel_lock:
            self._active_processes[job_id] = proc

    def _unregister_process(self, job_id: Optional[str], proc: subprocess.Popen) -> None:
        if not job_id:
            return
        with self._cancel_lock:
            current = self._active_processes.get(job_id)
            if current is proc:
                self._active_processes.pop(job_id, None)

    @staticmethod
    def _terminate_process(proc: subprocess.Popen) -> None:
        try:
            proc.terminate()
            proc.wait(timeout=5)
        except Exception:  # noqa: BLE001
            try:
                proc.kill()
            except Exception:  # noqa: BLE001
                pass

    def get_device(self) -> str:
        # Prefer probing the dedicated 3DGRUT runtime venv, because training
        # runs there. The backend's own Python env can be CPU-only while the
        # 3DGRUT venv has CUDA-enabled torch.
        if THREEDGRUT_PYTHON.exists():
            try:
                probe = (
                    "import torch; "
                    "ok=torch.cuda.is_available(); "
                    "name=torch.cuda.get_device_name(0) if ok else ''; "
                    "print(f'{int(ok)}|{name}')"
                )
                result = subprocess.run(
                    [str(THREEDGRUT_PYTHON), "-c", probe],
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=20,
                )
                if result.returncode == 0 and result.stdout:
                    line = result.stdout.strip().splitlines()[-1]
                    flag, _, gpu_name = line.partition("|")
                    if flag == "1":
                        logger.info("CUDA available in 3DGRUT runtime, using GPU (%s)", gpu_name)
                        return "cuda:0"
                    logger.warning("CUDA not available in 3DGRUT runtime; training will fall back to CPU")
                    return "cpu"
                logger.warning(
                    "Failed to probe CUDA in 3DGRUT runtime (exit %s): %s",
                    result.returncode,
                    result.stderr.strip(),
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning("CUDA probe in 3DGRUT runtime failed: %s", exc)

        # Fallback: probe current backend environment.
        try:
            import torch

            if torch.cuda.is_available():
                name = torch.cuda.get_device_name(0)
                logger.info("CUDA available, using GPU (%s)", name)
                return "cuda:0"
            logger.warning("CUDA not available, 3DGRUT training will fail")
            return "cpu"
        except ImportError:
            logger.warning("PyTorch not installed, assuming CPU-only environment")
            return "cpu"

    async def initialize(self) -> bool:
        if self._initialized:
            return True

        self._auto_bootstrap_repos()
        self._device = self.get_device()
        self._colmap_executable = self._find_colmap_executable()
        self._camera_methods = engines.detect_camera_methods(self._colmap_executable)
        self._detect_brush()
        self._object_engines = engines.detect_object_engines(
            AI_PIPELINE_DIR, self._device
        )
        self._runtime_error = self._detect_trainers()

        if self._runtime_error:
            logger.warning("Training runtime not ready: %s", self._runtime_error)
            self._initialized = False
            return False

        self._initialized = True
        logger.info(
            "Runtime ready. Trainers: %s. Camera methods: %s. One photo: %s.",
            ", ".join(e.id for e in self._trainers if e.available),
            ", ".join(e.id for e in self._camera_methods if e.available),
            ", ".join(e.id for e in self._object_engines if e.available) or "none",
        )
        return True

    async def run_inference(
        self,
        image_paths: list[Path],
        output_dir: Path,
        training_iterations: Optional[int] = None,
        status_callback: Optional[Callable[[str, str], None]] = None,
        camera_method: str = engines.SIFT,
        trainer: Optional[str] = None,
    ) -> dict[str, object]:
        if not self._initialized:
            await self.initialize()
        if not self._initialized:
            raise RuntimeError(self._runtime_error or "3DGRUT runtime is not ready")
        if trainer in engines.OBJECT_ENGINES:
            return await self._run_object_engine(
                image_paths[0], output_dir, trainer, status_callback
            )
        if len(image_paths) < self.MIN_INPUT_IMAGES:
            raise RuntimeError(
                f"3DGRUT requires at least {self.MIN_INPUT_IMAGES} overlapping images."
            )

        trainer = trainer or self.default_trainer
        self._require_engine(trainer, self._trainers)
        self._require_engine(camera_method, self._camera_methods)

        output_dir.mkdir(parents=True, exist_ok=True)
        workspace_dir = output_dir / "workspace"
        dataset_dir = workspace_dir / "dataset"
        model_dir = workspace_dir / "model"
        artifacts_dir = output_dir / "artifacts"

        await asyncio.to_thread(self._prepare_workspace, image_paths, dataset_dir)

        if status_callback:
            status_callback("posing", "Estimating cameras with COLMAP...")
        used_method = await self._solve_cameras(dataset_dir, camera_method)

        iters = training_iterations or self.TRAIN_ITERATIONS
        if status_callback:
            status_callback(
                "training",
                f"Training with {engines.NAMES[trainer]} for {iters:,} iterations...",
            )
        if trainer == engines.BRUSH:
            await self._run_brush(dataset_dir, model_dir, iterations=iters)
        else:
            await self._run_training(
                dataset_dir, model_dir, iterations=iters, trainer=trainer
            )

        # Novel-view rendering from the final checkpoint. Non-fatal: if this
        # fails we still return the trained scene.
        checkpoint_path = self._find_checkpoint(model_dir)
        eval_dir = model_dir / "eval"
        if checkpoint_path is not None:
            if status_callback:
                status_callback("training", "Rendering novel views from checkpoint...")
            try:
                await self._run_view_rendering(checkpoint_path, dataset_dir, eval_dir)
            except Exception as exc:  # noqa: BLE001
                logger.warning("Novel-view rendering failed: %s", exc)
        elif trainer != engines.BRUSH:
            logger.warning(
                "No ckpt_last.pt found under %s; skipping novel-view rendering.",
                model_dir,
            )

        result = await asyncio.to_thread(
            self._collect_artifacts,
            image_paths,
            output_dir,
            model_dir,
            artifacts_dir,
            eval_dir,
            iters,
            trainer,
        )
        result["metrics"]["camera_method"] = used_method
        return result

    @staticmethod
    def _require_engine(engine_id: str, choices: list[engines.Engine]) -> None:
        engine = next((e for e in choices if e.id == engine_id), None)
        if engine is None or not engine.available:
            reason = engine.reason if engine else "Unknown option."
            raise RuntimeError(f"{engine_id} cannot be used: {reason}")

    async def _run_object_engine(
        self,
        image_path: Path,
        output_dir: Path,
        engine: str,
        status_callback: Optional[Callable[[str, str], None]],
    ) -> dict[str, object]:
        """Build a GLB mesh of the object in one photo."""
        self._require_engine(engine, self._object_engines)
        work = (output_dir / "workspace" / "object").resolve()
        artifacts = output_dir / "artifacts"
        await asyncio.to_thread(shutil.rmtree, work, True)
        work.mkdir(parents=True)
        artifacts.mkdir(parents=True, exist_ok=True)

        photo = work / "photo.png"
        await asyncio.to_thread(prepare_photo, image_path, photo)
        if status_callback:
            status_callback("training", f"Building the model with {engines.NAMES[engine]}...")
        folder = engines.object_engine_dir(AI_PIPELINE_DIR, engine)
        command, output = engines.object_command(engine, folder, photo, work)
        await self._run_command(
            command,
            f"{engine} model",
            cwd=folder,
            env={**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1"},
        )
        if not output.exists():
            raise RuntimeError(f"{engine} did not write a model.")

        model = artifacts / "model.glb"
        turn = engines.OBJECT_ROTATIONS.get(engine)
        await asyncio.to_thread(copy_glb, output, model, turn)
        return {
            "files": {"mesh_glb": str(model)},
            "metrics": {
                "iterations": None,
                "artifact_format": "glb",
                "pipeline_mode": engine,
                "device": self._device or "cpu",
            },
        }

    # ------------------------------------------------------------------
    # Runtime discovery
    # ------------------------------------------------------------------

    def _auto_bootstrap_repos(self) -> None:
        """Auto-clone missing pipeline repos on first startup."""
        if not settings.auto_clone_pipeline:
            return
        AI_PIPELINE_DIR.mkdir(parents=True, exist_ok=True)
        self._clone_repo_if_missing(
            name="3DGRUT",
            url="https://github.com/nv-tlabs/3dgrut.git",
            target=THREEDGRUT_REPO,
            recursive=False,
        )
        self._clone_repo_if_missing(
            name="COLMAP",
            url="https://github.com/colmap/colmap.git",
            target=LOCAL_COLMAP_DIR,
            recursive=False,
        )

    @staticmethod
    def _clone_repo_if_missing(
        *,
        name: str,
        url: str,
        target: Path,
        recursive: bool,
    ) -> None:
        if target.exists():
            return
        git = shutil.which("git")
        if not git:
            logger.warning(
                "git not found on PATH; cannot auto-clone missing %s repo (%s).",
                name,
                target,
            )
            return

        args = [git, "clone"]
        if recursive:
            args.append("--recursive")
        args.extend([url, str(target)])
        logger.info("Auto-bootstrap: cloning %s into %s", name, target)
        proc = subprocess.run(
            args,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        if proc.returncode != 0:
            logger.warning(
                "Auto-bootstrap failed cloning %s: %s",
                name,
                (proc.stderr or proc.stdout or "").strip(),
            )
            return
        logger.info("Auto-bootstrap: cloned %s successfully", name)

    def _find_colmap_executable(self) -> Optional[str]:
        candidates = ["colmap", "COLMAP.bat", "colmap.bat"]
        for candidate in candidates:
            resolved = shutil.which(candidate)
            if resolved:
                return resolved
        local_candidates = [
            LOCAL_COLMAP_DIR / "COLMAP.bat",
            LOCAL_COLMAP_DIR / "colmap.bat",
            LOCAL_COLMAP_DIR / "COLMAP.exe",
            LOCAL_COLMAP_DIR / "colmap.exe",
            Path(r"C:\Program Files\COLMAP\COLMAP.bat"),
            Path(r"C:\Program Files\COLMAP\COLMAP.exe"),
            Path(r"C:\Program Files\colmap\COLMAP.bat"),
            Path(r"C:\Program Files\colmap\COLMAP.exe"),
        ]
        for candidate in local_candidates:
            if candidate.exists():
                return str(candidate)
        return None

    def _detect_brush(self) -> None:
        self._brush = engines.find_brush()
        self._brush_steps_flag = (
            engines.brush_steps_flag(self._brush) if self._brush else None
        )

    def _detect_trainers(self) -> Optional[str]:
        """Record which trainers work; return an error only if nothing does."""
        grut_error = self._check_3dgrut()
        brush_error = None
        if not self._brush:
            brush_error = "Brush is not installed. Set BRUSH_PATH to its program."
        elif not self._brush_steps_flag:
            brush_error = "This Brush version is not supported."
        self._trainers = [
            engines.Engine(engines.GRT, grut_error),
            engines.Engine(engines.GUT, grut_error),
            engines.Engine(engines.BRUSH, brush_error),
        ]
        if not self._colmap_executable:
            no_colmap = (
                "COLMAP executable not found on PATH or in ai_pipeline/colmap "
                "/ Program Files"
            )
            self._trainers = [
                engines.Engine(e.id, e.reason or no_colmap) for e in self._trainers
            ]
        if any(e.available for e in (*self._trainers, *self._object_engines)):
            return None
        return self._trainers[0].reason

    def _check_3dgrut(self) -> Optional[str]:
        if self._device == "cpu":
            return "CUDA GPU is required for 3DGRUT training."
        missing = []
        if not (THREEDGRUT_REPO / "train.py").exists():
            missing.append(f"{THREEDGRUT_REPO / 'train.py'}")
        if not THREEDGRUT_PYTHON.exists():
            installer = "install_env_uv.ps1" if os.name == "nt" else "install_env_uv.sh"
            missing.append(
                f"3DGRUT venv not found at {THREEDGRUT_PYTHON} -- "
                f"run {installer} in ai_pipeline/3dgrut"
            )
        if missing:
            return (
                "3DGRUT dependencies are missing. "
                f"Expected nv-tlabs/3dgrut at '{THREEDGRUT_REPO}'. "
                "Missing: " + ", ".join(missing)
            )
        return None

    # ------------------------------------------------------------------
    # Workspace preparation
    # ------------------------------------------------------------------

    def _prepare_workspace(self, image_paths: list[Path], dataset_dir: Path) -> None:
        from collections import Counter
        from PIL import Image

        input_dir = dataset_dir / "input"
        if dataset_dir.exists():
            shutil.rmtree(dataset_dir)
        input_dir.mkdir(parents=True, exist_ok=True)

        sizes: list[tuple[int, int]] = []
        for image_path in image_paths:
            with Image.open(image_path) as img:
                sizes.append(img.size)

        target_size = Counter(sizes).most_common(1)[0][0]
        logger.info(
            "Normalizing %d images to %dx%d (most common dimension)",
            len(image_paths),
            target_size[0],
            target_size[1],
        )

        for idx, image_path in enumerate(image_paths):
            target = input_dir / f"view_{idx:03d}.jpg"
            with Image.open(image_path) as img:
                if img.size != target_size:
                    img = img.resize(target_size, Image.LANCZOS)
                img = img.convert("RGB")
                img.save(target, "JPEG", quality=98)

    # ------------------------------------------------------------------
    # COLMAP: call CLI directly (NuRec mono-camera workflow)
    # ------------------------------------------------------------------

    async def _solve_cameras(self, dataset_dir: Path, method: str) -> str:
        """Solve camera positions; return the method that produced the result.

        The optional methods depend on how COLMAP was built (ONNX, for one), so
        if one fails the job continues with the original SIFT pipeline.
        """
        if method != engines.SIFT:
            try:
                await self._run_colmap(dataset_dir, method)
                return method
            except JobCancelledError:
                raise
            except RuntimeError as exc:
                logger.warning(
                    "Camera method %s failed (%s). Retrying with SIFT.", method, exc
                )
                self._reset_colmap_output(dataset_dir)
        await self._run_colmap(dataset_dir, engines.SIFT)
        return engines.SIFT

    @staticmethod
    def _reset_colmap_output(dataset_dir: Path) -> None:
        """Remove partial COLMAP results, keeping the input photos."""
        for path in dataset_dir.glob("database.db*"):
            path.unlink(missing_ok=True)
        for name in ("sparse", "images"):
            shutil.rmtree(dataset_dir / name, ignore_errors=True)

    async def _run_colmap(
        self, dataset_dir: Path, method: str = engines.SIFT
    ) -> None:
        """Run COLMAP SfM pipeline directly via CLI (feature extract, match, map, undistort).

        The parameter choices below are tuned for consumer-camera captures
        (phones, mirrorless, hand-held DSLR) where the upstream defaults are
        too strict and fail with "Failed to create any sparse model":

        * ``camera_model=SIMPLE_RADIAL`` -- a one-parameter radial-distortion
          model that absorbs the lens distortion every consumer camera has.
          The previous ``PINHOLE`` model treats distortion as matching error,
          which drops the inlier count below the mapper's registration
          threshold and makes the initial pair selection fail.
        * ``max_num_features=8192`` -- COLMAP's default per-image feature
          cap. Combined with the standard SIFT pipeline this produces
          enough matches for typical consumer captures (20-60 images)
          without inflating matching time.
        * ``guided_matching=1`` -- runs a second matching pass using the
          geometry of the first pass; recovers matches that ratio-test
          filtering threw away.
        * Mapper thresholds (``init_min_num_inliers``, ``min_num_matches``,
          ``filter_max_reproj_error``) are relaxed for sparse/small captures.
          Defaults target 200+ high-quality views; our users typically
          upload 20-50.
        """
        assert self._colmap_executable is not None
        colmap = self._colmap_executable
        input_dir = str(dataset_dir / "input")
        db_path = str(dataset_dir / "database.db")
        sparse_dir = dataset_dir / "sparse"
        sparse_dir.mkdir(parents=True, exist_ok=True)

        use_gpu = (self._device or "").startswith("cuda")
        database = Path(db_path)
        await self._run_command(
            engines.extraction_command(
                colmap, method, database, Path(input_dir), use_gpu
            ),
            "COLMAP feature extraction",
        )
        await self._run_command(
            engines.matching_command(colmap, method, database, use_gpu),
            "COLMAP feature matching",
        )

        if method == engines.GLOBAL:
            await self._run_command(
                engines.global_mapping_command(
                    colmap, database, Path(input_dir), sparse_dir
                ),
                "COLMAP global mapping",
            )
            sparse_model = self._find_sparse_model(sparse_dir)
            if sparse_model is None:
                raise RuntimeError("COLMAP global mapping produced no model")
            await self._undistort(colmap, input_dir, sparse_model, dataset_dir)
            return

        # First mapping attempt: relaxed settings tuned for typical consumer
        # captures (30-60 images, decent overlap, some baseline). These also
        # cover the "narrow-baseline / low-parallax" case by lowering
        # ``init_min_tri_angle`` below COLMAP's default (16 deg), which is
        # the specific knob for "matches exist but images are too close to
        # each other in pose" -- the failure mode where the log reads
        # ``Discarding reconstruction due to bad initial pair`` on every
        # trial despite pairs being found.
        await self._run_mapper(
            colmap, db_path, input_dir, sparse_dir,
            label="COLMAP mapping (relaxed)",
            overrides={
                "Mapper.init_min_num_inliers": "20",
                "Mapper.abs_pose_min_num_inliers": "15",
                "Mapper.abs_pose_min_inlier_ratio": "0.2",
                "Mapper.min_num_matches": "10",
                "Mapper.filter_max_reproj_error": "6",
                "Mapper.init_min_tri_angle": "4",   # default 16
                "Mapper.tri_min_angle": "0.8",      # default 1.5
                "Mapper.init_num_trials": "500",    # default 200
            },
        )

        sparse_model = self._find_sparse_model(sparse_dir)
        if sparse_model is None:
            # Second attempt: "desperate mode" for micro-baseline captures,
            # very texture-poor scenes, or plain-and-simple under-covered
            # datasets. Lower inlier thresholds to the floor, accept almost
            # any triangulation angle, triple the pair-selection trials.
            logger.warning(
                "COLMAP mapping failed with relaxed settings; retrying in "
                "desperate mode (very low inlier/angle thresholds)."
            )
            # Wipe the partial output dir so the second mapper run gets a
            # clean slate.
            for p in sparse_dir.iterdir():
                if p.is_dir():
                    shutil.rmtree(p, ignore_errors=True)
                else:
                    p.unlink(missing_ok=True)

            await self._run_mapper(
                colmap, db_path, input_dir, sparse_dir,
                label="COLMAP mapping (desperate)",
                overrides={
                    "Mapper.init_min_num_inliers": "10",
                    "Mapper.abs_pose_min_num_inliers": "10",
                    "Mapper.abs_pose_min_inlier_ratio": "0.1",
                    "Mapper.min_num_matches": "6",
                    "Mapper.filter_max_reproj_error": "8",
                    "Mapper.init_min_tri_angle": "2",
                    "Mapper.tri_min_angle": "0.3",
                    "Mapper.init_num_trials": "1000",
                    "Mapper.multiple_models": "1",
                },
            )
            sparse_model = self._find_sparse_model(sparse_dir)

        if sparse_model is None:
            raise RuntimeError(self._build_mapping_failure_message(
                dataset_dir, Path(db_path)
            ))

        await self._undistort(colmap, input_dir, sparse_model, dataset_dir)

    async def _undistort(
        self, colmap: str, input_dir: str, sparse_model: Path, dataset_dir: Path
    ) -> None:
        await self._run_command(
            [
                colmap, "image_undistorter",
                "--image_path", input_dir,
                "--input_path", str(sparse_model),
                "--output_path", str(dataset_dir),
                "--output_type", "COLMAP",
            ],
            "COLMAP image undistortion",
        )
        self._promote_undistorted_sparse_model(dataset_dir)

    async def _run_mapper(
        self,
        colmap: str,
        db_path: str,
        input_dir: str,
        sparse_dir: Path,
        *,
        label: str,
        overrides: dict[str, str],
    ) -> None:
        """Invoke ``colmap mapper`` with a bag of ``--Mapper.xyz value`` args."""
        command: list[str] = [
            colmap, "mapper",
            "--database_path", db_path,
            "--image_path", input_dir,
            "--output_path", str(sparse_dir),
        ]
        for key, value in overrides.items():
            command.extend([f"--{key}", value])
        await self._run_command(command, label)

    @staticmethod
    def _promote_undistorted_sparse_model(dataset_dir: Path) -> None:
        """Ensure undistorted COLMAP model is available at ``sparse/0``.

        ``colmap image_undistorter --output_type COLMAP`` writes corrected
        intrinsics/extrinsics to ``<dataset>/sparse/{cameras,images,points3D}.bin``
        while the original mapper model often remains in ``<dataset>/sparse/0``.
        3DGRUT expects ``sparse/0``, so we copy the undistorted model there.
        """
        sparse_root = dataset_dir / "sparse"
        if not sparse_root.exists():
            return

        preferred = ("cameras.bin", "images.bin", "points3D.bin")
        fallback = ("cameras.txt", "images.txt", "points3D.txt")
        selected = preferred if (sparse_root / "cameras.bin").exists() else fallback
        if not all((sparse_root / name).exists() for name in selected):
            return

        target_dir = sparse_root / "0"
        target_dir.mkdir(parents=True, exist_ok=True)

        # Replace files in sparse/0 with the undistorted model.
        for name in (*preferred, *fallback, "project.ini"):
            dst = target_dir / name
            if dst.exists():
                dst.unlink()

        for name in selected:
            shutil.copy2(sparse_root / name, target_dir / name)

        project_ini = sparse_root / "project.ini"
        if project_ini.exists():
            shutil.copy2(project_ini, target_dir / "project.ini")

        logger.info(
            "Promoted undistorted sparse model into %s using %s files.",
            target_dir,
            "binary" if selected is preferred else "text",
        )

    @staticmethod
    def _find_sparse_model(sparse_dir: Path) -> Optional[Path]:
        """Return the sparse-model subdirectory the mapper produced, or None.

        ``colmap mapper`` writes each reconstruction to ``sparse/<N>/`` where
        ``N`` is the model index (0, 1, ...). Returns the first non-empty
        one, or ``None`` if the mapper didn't produce any model (i.e. every
        initial pair was rejected).
        """
        if not sparse_dir.exists():
            return None
        candidates = sorted(
            [p for p in sparse_dir.iterdir() if p.is_dir()],
            key=lambda p: p.name,
        )
        for candidate in candidates:
            # A valid model contains at least cameras.bin + images.bin +
            # points3D.bin. Fresh / partially-written models are skipped.
            if all(
                (candidate / name).exists()
                for name in ("cameras.bin", "images.bin", "points3D.bin")
            ):
                return candidate
        return candidates[0] if candidates else None

    @staticmethod
    def _build_mapping_failure_message(dataset_dir: Path, db_path: Path) -> str:
        """Produce a human-useful error message with real numbers from the DB.

        We read the COLMAP SQLite database to report how many images were
        registered in the feature extractor, how many image pairs actually
        have verified matches, and the min/median/max matches per matched
        pair. This makes it obvious whether the failure was "no overlap at
        all" (very few matched pairs) vs. "matches exist but narrow
        baseline" (many matched pairs but mapping still fails -- the
        specific failure we hit in the incremental_pipeline logs).
        """
        import sqlite3

        num_images = 0
        try:
            num_images = len(list((dataset_dir / "input").iterdir()))
        except OSError:
            pass

        stats_line = ""
        suggestion = ""
        try:
            with sqlite3.connect(str(db_path)) as conn:
                cur = conn.cursor()
                cur.execute("SELECT COUNT(*) FROM images")
                db_images = cur.fetchone()[0]
                # ``two_view_geometries`` rows only exist for pairs that
                # survived geometric verification -- i.e. pairs COLMAP
                # actually considers matched.
                cur.execute(
                    "SELECT rows FROM two_view_geometries WHERE rows > 0"
                )
                pair_match_counts = [row[0] for row in cur.fetchall()]
        except sqlite3.DatabaseError as exc:
            logger.warning("Could not read COLMAP database stats: %s", exc)
            db_images = num_images
            pair_match_counts = []

        num_matched_pairs = len(pair_match_counts)
        if pair_match_counts:
            pair_match_counts.sort()
            max_matches = pair_match_counts[-1]
            median_matches = pair_match_counts[len(pair_match_counts) // 2]
            stats_line = (
                f"COLMAP registered {db_images} images and found "
                f"{num_matched_pairs} verified image pairs "
                f"(median {median_matches}, max {max_matches} matches per pair)."
            )
        else:
            stats_line = (
                f"COLMAP registered {db_images} images but NO image pairs "
                "survived geometric verification."
            )

        # Pick an explanation based on what the DB tells us.
        if num_matched_pairs == 0:
            suggestion = (
                "  - No pair of your images shared enough features to match.\n"
                "    This means there is effectively no visual overlap "
                "between them.\n"
                "  - Capture a denser orbit: adjacent views should share "
                "~70% of\n"
                "    the frame. 30-100 overlapping images is a reasonable "
                "target."
            )
        elif num_matched_pairs < 5:
            suggestion = (
                f"  - Only {num_matched_pairs} pairs matched -- most of "
                "your images\n"
                "    don't see the same content as anything else in the "
                "batch.\n"
                "  - Shoot a continuous sweep instead of taking isolated "
                "snapshots."
            )
        else:
            # Matches exist but mapper still failed -- this is the
            # narrow-baseline / low-parallax case, exactly what the log
            # shows with repeated \"bad initial pair\" on the same few
            # image pairs.
            suggestion = (
                f"  - {num_matched_pairs} pairs matched and COLMAP did find "
                "candidate\n"
                "    initial pairs, but the triangulated 3D points were "
                "rejected as\n"
                "    unstable. This is the classic **insufficient parallax** "
                "pattern:\n"
                "    the cameras moved too little between shots relative to "
                "the scene\n"
                "    depth. Triangulation rays are nearly parallel, so 3D "
                "points\n"
                "    can't be recovered reliably.\n"
                "  - Fix: don't just rotate in place -- walk AROUND the "
                "subject in a\n"
                "    wide arc (at least 10-20 cm between consecutive "
                "phone positions\n"
                "    for a tabletop object; much more for a room). Avoid "
                "pure pans.\n"
                "  - Also avoid zooming in/out between shots -- that "
                "changes focal\n"
                "    length without adding baseline."
            )

        return (
            "COLMAP could not produce a sparse reconstruction from the "
            "uploaded views.\n"
            f"{stats_line}\n"
            "\n"
            f"You uploaded {num_images} images. Likely cause(s):\n"
            f"{suggestion}\n"
            "\n"
            "Common additional factors: motion blur, aggressive JPEG "
            "compression,\n"
            "textureless surfaces (walls, mirrors, glass), moving "
            "subjects, or\n"
            "changing lighting / auto-exposure between frames."
        )

    # ------------------------------------------------------------------
    # 3DGRUT training
    # ------------------------------------------------------------------

    async def _run_training(
        self,
        dataset_dir: Path,
        model_dir: Path,
        *,
        iterations: int,
        trainer: str = engines.GRT,
    ) -> None:
        """Train a 3DGRT or 3DGUT scene using the MCMC densification strategy with PLY export.

        On Windows we wrap the command in `call vcvarsall.bat x64 && python ...`
        and execute with shell=True so that the MSVC build toolchain
        (cl.exe, INCLUDE, LIB, LIBPATH) is set up correctly for torch's JIT
        C++ extension compiler.
        """
        model_dir.mkdir(parents=True, exist_ok=True)
        env = self._build_training_env()
        vcvarsall = _detect_vcvarsall()

        iters = max(1, int(iterations))
        lr = self.LR_SCALE
        # Base learning rates from configs/base_gs.yaml, scaled by LR_SCALE.
        # ``features_specular.lr`` auto-derives from ``features_albedo.lr / 20``
        # (see base_gs.yaml), so scaling features_albedo also scales specular.
        # ``scheduler.positions.lr_init`` and ``lr_final`` interpolate from
        # the scaled positional LR; the scheduler overrides keep them in sync.
        positions_lr = 0.00016 * lr
        positions_lr_final = 0.0000016 * lr
        density_lr = 0.05 * lr
        albedo_lr = 0.0025 * lr
        rotation_lr = 0.001 * lr
        scale_lr = 0.005 * lr

        # MCMC densification / perturb / relocation schedule.
        # Upstream ratios are tuned for 30k. For Quick (7k), we keep
        # densification active longer and lift the cap to recover more detail.
        if iters <= 7000:
            mcmc_add_end = int(iters * 0.86)
            mcmc_perturb_end = int(iters * 0.96)
            mcmc_max_gaussians = 1_200_000
        else:
            mcmc_add_end = int(iters * 25000 / 30000)       # ~83%
            mcmc_perturb_end = int(iters * 27500 / 30000)   # ~92%
            mcmc_max_gaussians = max(3_000_000, iters * 80)
        mcmc_relocate_end = mcmc_add_end

        logger.info(
            "MCMC schedule (iters=%d): add_end=%d, perturb_end=%d, max_gaussians=%d",
            iters,
            mcmc_add_end,
            mcmc_perturb_end,
            mcmc_max_gaussians,
        )

        # Common training overrides:
        # - test_last=false: skip post-training evaluation. On Windows the val
        #   dataloader spawns worker subprocesses that re-import torch; that
        #   hits WinError 1455 ("paging file is too small") on cublas64_12.dll
        #   and the "Rendering 0%" bar stalls indefinitely. The PLY is already
        #   exported BEFORE evaluation, so we don't need the eval step.
        # - num_workers=0: no multiprocessing workers at all, same reason.
        # - validate_first=false, val_frequency stays at 999999.
        train_overrides = [
            f"path={dataset_dir}",
            f"out_dir={model_dir}",
            "experiment_name=scene",
            f"n_iterations={iters}",
            f"scheduler.positions.max_steps={iters}",
            f"scheduler.positions.lr_init={positions_lr}",
            f"scheduler.positions.lr_final={positions_lr_final}",
            f"checkpoint.iterations=[{iters}]",
            f"optimizer.params.positions.lr={positions_lr}",
            f"optimizer.params.density.lr={density_lr}",
            f"optimizer.params.features_albedo.lr={albedo_lr}",
            f"optimizer.params.rotation.lr={rotation_lr}",
            f"optimizer.params.scale.lr={scale_lr}",
            # MCMC schedule scaled to our training length (see comment above).
            f"strategy.add.end_iteration={mcmc_add_end}",
            f"strategy.add.max_n_gaussians={mcmc_max_gaussians}",
            f"strategy.relocate.end_iteration={mcmc_relocate_end}",
            f"strategy.perturb.end_iteration={mcmc_perturb_end}",
            # --- Quality: lower MCMC noise for sharper Gaussian placement ---
            "strategy.perturb.noise_lr=5000",
            # --- Quality: enable regularization to reduce floaters ---
            "loss.use_opacity=true",
            "loss.lambda_opacity=0.01",
            "loss.use_scale=true",
            "loss.lambda_scale=0.005",
            # --- Quality: PPISP post-processing for novel view correction ---
            "post_processing.method=ppisp",
            "post_processing.n_distillation_steps=5000",
            # --- Performance: reduce BVH rebuild frequency (was every step) ---
            # BVH rebuild is O(N) and becomes the dominant cost once Gaussian
            # count exceeds ~50-100k (around step 8000). Rebuilding every 10
            # steps instead of every step cuts per-step time by ~40-60% with
            # negligible quality impact since Gaussian positions only move
            # incrementally between steps.
            "model.bvh_update_frequency=10",
            # --- Performance: reduce MCMC perturb frequency ---
            # Perturb computes full [N,3,3] covariance matrices every call.
            # Running every 5 steps instead of every step amortises the cost
            # while still providing sufficient stochastic exploration.
            "strategy.perturb.frequency=5",
            "export_ply.enabled=true",
            "num_workers=0",
            "test_last=false",
            "validate_first=false",
            "compute_extra_metrics=false",
        ]

        if os.name == "nt" and vcvarsall:
            logger.info("Using vcvarsall.bat for MSVC build env: %s", vcvarsall)
            quoted_overrides = " ".join(
                f'"{o}"' if "=" in o and (" " in o or "\\" in o) else o
                for o in train_overrides
            )
            shell_cmd = (
                f'call "{vcvarsall}" x64 >NUL && '
                f'"{THREEDGRUT_PYTHON}" train.py '
                f'--config-name {engines.GRUT_CONFIGS[trainer]} '
                f'{quoted_overrides}'
            )
            await self._run_shell_command(
                shell_cmd, "3DGRUT training", cwd=THREEDGRUT_REPO, env=env
            )
        else:
            command = [
                str(THREEDGRUT_PYTHON),
                "train.py",
                "--config-name", engines.GRUT_CONFIGS[trainer],
                *train_overrides,
            ]
            await self._run_command(
                command, "3DGRUT training", cwd=THREEDGRUT_REPO, env=env
            )

    async def _run_brush(
        self, dataset_dir: Path, model_dir: Path, *, iterations: int
    ) -> None:
        """Train with Brush, which also runs on AMD, Intel and Apple GPUs."""
        assert self._brush is not None and self._brush_steps_flag is not None
        export_dir = model_dir / "scene"
        export_dir.mkdir(parents=True, exist_ok=True)
        staged = await asyncio.to_thread(
            engines.prepare_brush_dataset,
            dataset_dir,
            dataset_dir.parent / "brush_dataset",
        )
        command = engines.brush_command(
            self._brush, self._brush_steps_flag, staged, export_dir, iterations
        )
        # Its progress bar needs a terminal, so ask for plain log lines.
        await self._run_command(
            command, "Brush training", env={**os.environ, "RUST_LOG": "info"}
        )

    # ------------------------------------------------------------------
    # Novel-view rendering from the final checkpoint
    # ------------------------------------------------------------------

    def _find_checkpoint(self, model_dir: Path) -> Optional[Path]:
        """Locate the ``ckpt_last.pt`` produced by 3DGRUT training."""
        candidates = list(model_dir.rglob("ckpt_last.pt"))
        if not candidates:
            candidates = list(model_dir.rglob("ckpt_*.pt"))
        if not candidates:
            return None
        # Most recent first.
        candidates.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        return candidates[0]

    async def _run_view_rendering(
        self, checkpoint_path: Path, dataset_dir: Path, eval_dir: Path
    ) -> None:
        """Render PNGs of every training view using the wrapper script."""
        eval_dir.mkdir(parents=True, exist_ok=True)
        env = self._build_training_env()
        vcvarsall = _detect_vcvarsall()

        script = str(RENDER_SCRIPT)
        args = [
            "--checkpoint", str(checkpoint_path),
            "--out-dir", str(eval_dir),
            "--path", str(dataset_dir),
            "--no-extra-metrics",
        ]

        if os.name == "nt" and vcvarsall:
            quoted = " ".join(
                f'"{a}"' if " " in a or "\\" in a else a for a in args
            )
            shell_cmd = (
                f'call "{vcvarsall}" x64 >NUL && '
                f'"{THREEDGRUT_PYTHON}" "{script}" {quoted}'
            )
            await self._run_shell_command(
                shell_cmd, "3DGRUT render views", cwd=THREEDGRUT_REPO, env=env
            )
        else:
            command = [str(THREEDGRUT_PYTHON), script, *args]
            await self._run_command(
                command, "3DGRUT render views", cwd=THREEDGRUT_REPO, env=env
            )

    def _build_training_env(self) -> dict[str, str]:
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

    # ------------------------------------------------------------------
    # Command runner
    # ------------------------------------------------------------------

    async def _run_command(
        self,
        command: list[str],
        step_name: str,
        cwd: Optional[Path] = None,
        env: Optional[dict[str, str]] = None,
    ) -> None:
        logger.info("Running %s: %s", step_name, " ".join(command))

        def _run() -> int:
            return self._run_and_stream(
                command, step_name, cwd=cwd, env=env, shell=False
            )

        try:
            rc = await asyncio.to_thread(_run)
        except JobCancelledError:
            raise
        except Exception as exc:
            raise RuntimeError(f"{step_name} failed: {exc}") from exc
        if rc != 0:
            raise RuntimeError(f"{step_name} failed with exit code {rc}")

    async def _run_shell_command(
        self,
        shell_cmd: str,
        step_name: str,
        cwd: Optional[Path] = None,
        env: Optional[dict[str, str]] = None,
    ) -> None:
        """Run a single-string command via the system shell.

        Needed on Windows for commands that chain calls (e.g. `call vcvarsall.bat
        && python ...`) because passing a list with cmd /S /C triggers Python's
        list2cmdline which escapes embedded quotes in a way cmd.exe rejects.
        """
        logger.info("Running %s: %s", step_name, shell_cmd)

        def _run() -> int:
            return self._run_and_stream(
                shell_cmd, step_name, cwd=cwd, env=env, shell=True
            )

        try:
            rc = await asyncio.to_thread(_run)
        except JobCancelledError:
            raise
        except Exception as exc:
            raise RuntimeError(f"{step_name} failed: {exc}") from exc
        if rc != 0:
            raise RuntimeError(f"{step_name} failed with exit code {rc}")

    def _run_and_stream(
        self,
        command,
        step_name: str,
        cwd: Optional[Path],
        env: Optional[dict[str, str]],
        shell: bool,
    ) -> int:
        """Run a subprocess and tee its output.

        Every line is forwarded to two places:
          1. The parent process's real ``sys.stdout`` (raw, including ANSI
             colour and Rich's carriage-returned progress bars). This keeps
             the live training UI visible in the backend terminal exactly
             like before we started capturing.
          2. The Python logger -- with ANSI stripped and progress-bar redraws
             throttled -- so the frontend log panel still gets a clean feed
             through our buffered handler.
        """
        step_logger = logging.getLogger(f"pipeline.{step_name.replace(' ', '_')}")

        from .log_buffer import current_job_id

        job_id = current_job_id.get()
        if self._is_cancel_requested(job_id):
            raise JobCancelledError("Cancelled by user.")

        proc = subprocess.Popen(
            command,
            cwd=cwd,
            env=env,
            shell=shell,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            bufsize=1,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        self._register_process(job_id, proc)

        assert proc.stdout is not None
        last_progress_log = 0.0
        training_last_step = 0
        training_last_logged_step = 0

        # Make sure we write to the parent's real stdout, not whatever
        # FastAPI/uvicorn may have wrapped it with for log capture. Falling
        # back to ``sys.stdout`` if ``__stdout__`` was closed (very rare).
        terminal = sys.__stdout__ or sys.stdout

        # Reconfigure the terminal to UTF-8 so 3DGRUT's emoji-laden Rich
        # output doesn't trigger the same WinError 1252 we hit in the child.
        try:
            terminal.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
        except Exception:  # noqa: BLE001
            pass

        try:
            is_training_step = step_name.strip().lower() == "3dgrut training"
            training_total_steps: Optional[int] = None
            training_bar = None
            if is_training_step:
                # Infer total iterations from hydra override (n_iterations=...).
                # command is either a list[str] or a shell command string.
                tokens = command if isinstance(command, list) else command.split()
                for token in tokens:
                    if token.startswith("n_iterations="):
                        try:
                            training_total_steps = int(token.split("=", 1)[1].strip("\"'"))
                        except ValueError:
                            training_total_steps = None
                        break
                try:
                    from tqdm import tqdm

                    training_bar = tqdm(
                        total=training_total_steps,
                        desc="3DGRUT training",
                        unit="step",
                        dynamic_ncols=True,
                        file=terminal,
                    )
                except Exception:  # noqa: BLE001
                    training_bar = None
                step_logger.info(
                    "Training progress logging is throttled to every 1000 steps."
                )

            for raw_line in proc.stdout:
                if self._is_cancel_requested(job_id):
                    self._terminate_process(proc)
                    raise JobCancelledError("Cancelled by user.")

                cleaned_lines = [
                    _ANSI_ESCAPE_RE.sub("", chunk).strip()
                    for chunk in raw_line.replace("\r", "\n").split("\n")
                ]
                cleaned_lines = [line for line in cleaned_lines if line]

                handled_training_line = False
                if is_training_step:
                    for line in cleaned_lines:
                        match = _TRAIN_STEP_RE.search(line)
                        if not match:
                            continue
                        handled_training_line = True
                        step = int(match.group(1))
                        if step > training_last_step:
                            loss_match = _TRAIN_LOSS_RE.search(line)
                            if loss_match:
                                loss = float(loss_match.group(1))
                                self._record_loss_point(job_id, step, loss)
                            if training_bar is not None:
                                training_bar.update(step - training_last_step)
                                if loss_match:
                                    training_bar.set_postfix_str(
                                        f"loss={loss:.6f}", refresh=False
                                    )
                            training_last_step = step

                        # Emit frontend/backend logs only every 1000 steps.
                        should_log_step = step >= training_last_logged_step + 1000
                        if training_total_steps is not None and step >= training_total_steps:
                            should_log_step = True
                        if should_log_step:
                            total = training_total_steps or "?"
                            step_logger.info("Training progress: step %s/%s", step, total)
                            training_last_logged_step = step

                # Skip raw per-step training lines: tqdm replaces them.
                if handled_training_line:
                    continue

                # 1. Tee raw bytes to the parent terminal.
                try:
                    terminal.write(raw_line)
                    terminal.flush()
                except Exception:  # noqa: BLE001
                    # Don't let a broken parent stdout kill the training run.
                    pass

                # 2. Emit cleaned, throttled lines to our log buffer.
                for line in cleaned_lines:
                    is_progress_bar = (
                        "━" in line
                        or "it/s" in line
                        or ("%" in line and "━" in line)
                    )
                    if is_progress_bar:
                        now = time.monotonic()
                        if now - last_progress_log < 2.0:
                            continue
                        last_progress_log = now
                    step_logger.info(line)
        finally:
            if "training_bar" in locals() and training_bar is not None:
                if training_total_steps is not None and training_last_step < training_total_steps:
                    training_bar.update(training_total_steps - training_last_step)
                training_bar.close()
            rc = proc.wait()
            self._unregister_process(job_id, proc)
        if rc != 0 and self._is_cancel_requested(job_id):
            raise JobCancelledError("Cancelled by user.")
        return rc

    # ------------------------------------------------------------------
    # Artifact collection
    # ------------------------------------------------------------------

    def _collect_artifacts(
        self,
        image_paths: list[Path],
        output_dir: Path,
        model_dir: Path,
        artifacts_dir: Path,
        eval_dir: Optional[Path] = None,
        iterations: Optional[int] = None,
        trainer: str = engines.GRT,
    ) -> dict[str, object]:
        artifacts_dir.mkdir(parents=True, exist_ok=True)

        scene_dir = model_dir / "scene"
        source_ply = scene_dir / "export_last.ply"

        if not source_ply.exists():
            ply_candidates = list(scene_dir.glob("*.ply")) if scene_dir.exists() else []
            if not ply_candidates:
                all_plys = list(model_dir.rglob("*.ply"))
                if not all_plys:
                    raise RuntimeError(
                        "Training did not produce a PLY artifact. "
                        f"Searched {model_dir} recursively."
                    )
                source_ply = all_plys[0]
            else:
                source_ply = ply_candidates[0]

        logger.info("Found PLY artifact at %s", source_ply)

        scene_ply = artifacts_dir / "scene.ply"
        shutil.copy2(source_ply, scene_ply)

        from .log_buffer import current_job_id

        job_id = current_job_id.get()
        loss_curve_points = self._consume_loss_curve(job_id)
        loss_curve_path: Optional[Path] = None
        loss_curve_rel = ""
        if loss_curve_points:
            loss_curve_path = artifacts_dir / "loss_curve.json"
            loss_curve_rel = str(loss_curve_path.relative_to(output_dir)).replace("\\", "/")
            payload = {
                "schema_version": 1,
                "metric": "training_loss",
                "points": [
                    {"step": int(p["step"]), "loss": float(p["loss"])}
                    for p in loss_curve_points
                ],
            }
            loss_curve_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
            logger.info("Saved %d loss samples to %s", len(loss_curve_points), loss_curve_path)

        # Collect novel-view renders (non-fatal if empty).
        # We return *absolute* paths and let the route layer rebase against
        # OUTPUTS_DIR (the same way ``gaussian_ply``/``scene_manifest`` are
        # handled). Returning job-dir-relative paths here would silently drop
        # the ``<job_id>/`` segment and the frontend would request
        # ``/outputs/artifacts/renders/...`` (404).
        render_paths: list[str] = []
        renders_rel_for_manifest: list[str] = []
        if eval_dir is not None and eval_dir.exists():
            render_files = sorted(eval_dir.rglob("renders/*.png"))
            if render_files:
                renders_dir = artifacts_dir / "renders"
                renders_dir.mkdir(parents=True, exist_ok=True)
                for idx, src in enumerate(render_files):
                    dest = renders_dir / f"view_{idx:03d}.png"
                    try:
                        shutil.copy2(src, dest)
                    except OSError as exc:
                        logger.warning("Failed to copy render %s: %s", src, exc)
                        continue
                    render_paths.append(str(dest))
                    renders_rel_for_manifest.append(
                        str(dest.relative_to(output_dir)).replace("\\", "/")
                    )
                logger.info(
                    "Collected %d novel-view renders into %s",
                    len(render_paths),
                    renders_dir,
                )
            else:
                logger.warning("No rendered PNGs found under %s", eval_dir)

        # Compute scene bounds from the exported PLY so the WebGL viewer can
        # frame the scene automatically instead of relying on the hard-coded
        # camera constants below (which only worked for one specific demo
        # scene and left every real COLMAP capture off-screen).
        from ..utils.ply_bounds import compute_scene_bounds

        scene_bounds = compute_scene_bounds(scene_ply)
        if scene_bounds is not None:
            logger.info(
                "PLY bounds: %d splats, center=%s, radius=%.3f",
                scene_bounds["numSplats"],
                scene_bounds["center"],
                scene_bounds["radius"],
            )

        manifest_path = artifacts_dir / "scene_manifest.json"
        manifest = {
            "schema_version": 2,
            "type": "3dgrut_scene",
            "format": "ply",
            "assets": {
                "gaussian_ply": str(scene_ply.relative_to(output_dir)).replace("\\", "/"),
                "renders": renders_rel_for_manifest,
                "loss_curve": loss_curve_rel or None,
            },
            "viewer": {
                # cameraUp is a *hint*. Y-up matches the @mkkellogg library's
                # default and works for most COLMAP reconstructions; the UI
                # exposes a "Flip up axis" control for the scenes where it
                # doesn't.
                "cameraUp": [0.0, 1.0, 0.0],
                # initial camera pose is now derived client-side from the
                # bounds below, so we no longer ship a hard-coded frustum.
                "splatAlphaRemovalThreshold": self.VIEWER_SPLAT_ALPHA_THRESHOLD,
                "sceneBounds": scene_bounds,
            },
            "training": {
                "pipeline": trainer,
                "config": engines.GRUT_CONFIGS.get(trainer, trainer),
                "iterations": iterations,
                "registeredViews": len(image_paths),
                "device": self._device or "cpu",
            },
        }
        manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

        files_payload: dict[str, object] = {
            "gaussian_ply": str(scene_ply),
            "scene_manifest": str(manifest_path),
            "renders": render_paths,
        }
        if loss_curve_path is not None:
            files_payload["loss_curve"] = str(loss_curve_path)

        return {
            "files": files_payload,
            "metrics": {
                "registered_views": len(image_paths),
                "iterations": iterations,
                "artifact_format": "gaussian_ply",
                "pipeline_mode": trainer,
                "device": self._device or "cpu",
            },
        }

    # ------------------------------------------------------------------
    # Properties
    # ------------------------------------------------------------------

    @property
    def is_initialized(self) -> bool:
        return self._initialized

    @property
    def is_mock(self) -> bool:
        return False

    @property
    def device(self) -> Optional[str]:
        return self._device

    @property
    def trainers(self) -> list[engines.Engine]:
        return self._trainers

    @property
    def camera_methods(self) -> list[engines.Engine]:
        return self._camera_methods

    @property
    def object_engines(self) -> list[engines.Engine]:
        return self._object_engines

    @property
    def default_trainer(self) -> str:
        """The first trainer that works on this machine."""
        return next((e.id for e in self._trainers if e.available), engines.GRT)

    @property
    def runtime_error(self) -> Optional[str]:
        return self._runtime_error
