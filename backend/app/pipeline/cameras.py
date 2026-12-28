"""Find where each photo was taken, with COLMAP."""

from __future__ import annotations

import logging
import os
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Optional

from ..domain.engine import CameraMethod
from ..domain.errors import JobCancelledError, PipelineError, ProgramFailedError
from .process import ProcessRunner

logger = logging.getLogger(__name__)


def extraction_command(
    colmap: str, method: str, database: Path, images: Path, use_gpu: bool
) -> list[str]:
    command = [
        colmap, "feature_extractor",
        "--database_path", str(database),
        "--image_path", str(images),
        "--ImageReader.single_camera", "1",
        "--ImageReader.camera_model", "SIMPLE_RADIAL",
        "--FeatureExtraction.use_gpu", str(int(use_gpu)),
    ]
    if method == CameraMethod.LEARNED:
        return [
            *command,
            "--FeatureExtraction.type", "ALIKED_N16ROT",
            "--AlikedExtraction.max_num_features", "4096",
        ]
    return [
        *command,
        # Matching on the CPU slows down with the square of this number.
        "--SiftExtraction.max_num_features", "8192" if use_gpu else "4096",
        "--FeatureExtraction.max_image_size", "3200",
    ]


def matching_command(
    colmap: str, method: str, database: Path, use_gpu: bool
) -> list[str]:
    command = [
        colmap, "exhaustive_matcher",
        "--database_path", str(database),
        "--FeatureMatching.use_gpu", str(int(use_gpu)),
    ]
    if method == CameraMethod.LEARNED:
        return [*command, "--FeatureMatching.type", "ALIKED_LIGHTGLUE"]
    return [
        *command,
        # On the CPU this compares all features at once and can take 4 GB per thread.
        "--FeatureMatching.guided_matching", str(int(use_gpu)),
        "--SiftMatching.max_ratio", "0.8",
    ]


class ColmapSolver:
    """The CameraSolver that runs the COLMAP command line."""

    def __init__(
        self, colmap: str, runner: ProcessRunner, use_gpu: bool, environment: dict[str, str]
    ) -> None:
        self._colmap = colmap
        self._runner = runner
        self._use_gpu = use_gpu
        self._environment = environment

    async def solve(self, dataset: Path, method: str) -> str:
        """Solve camera positions; return the method that worked.

        The optional methods depend on how COLMAP was built (ONNX, for one), so
        if one fails the job continues with the original SIFT pipeline.
        """
        if method != CameraMethod.SIFT:
            try:
                await self._run(dataset, method)
                return method
            except JobCancelledError:
                raise
            except PipelineError as exc:
                logger.warning("Camera method %s failed (%s). Retrying with SIFT.", method, exc)
                self._reset(dataset)
        await self._run(dataset, CameraMethod.SIFT)
        return CameraMethod.SIFT.value

    @staticmethod
    def _reset(dataset: Path) -> None:
        """Remove partial results, keeping the input photos."""
        for path in dataset.glob("database.db*"):
            path.unlink(missing_ok=True)
        for name in ("sparse", "images"):
            shutil.rmtree(dataset / name, ignore_errors=True)

    async def _run(self, dataset: Path, method: str) -> None:
        """Extract, match, map and undistort.

        The mapper settings are relaxed on purpose: the defaults target 200 or
        more careful views, while people upload 20 to 60 phone photos. The
        SIMPLE_RADIAL model absorbs the lens distortion every phone has.
        """
        database, photos, sparse = dataset / "database.db", dataset / "input", dataset / "sparse"
        sparse.mkdir(parents=True, exist_ok=True)
        await self._runner.run(
            extraction_command(self._colmap, method, database, photos, self._use_gpu),
            "COLMAP feature extraction",
            env={**os.environ, **self._environment},
        )
        await self._runner.run(
            matching_command(self._colmap, method, database, self._use_gpu),
            "COLMAP feature matching",
            env={**os.environ, **self._environment},
        )

        model = await self._map_incrementally(dataset)
        await self._runner.run(
            [
                self._colmap, "image_undistorter",
                "--image_path", str(photos),
                "--input_path", str(model),
                "--output_path", str(dataset),
                "--output_type", "COLMAP",
            ],
            "COLMAP image undistortion",
        )
        promote_undistorted_model(dataset)

    async def _map_incrementally(self, dataset: Path) -> Path:
        sparse = dataset / "sparse"
        await self._map(dataset, "COLMAP mapping (relaxed)", RELAXED)
        model = find_sparse_model(sparse)
        if model is None:
            logger.warning("COLMAP mapping failed; retrying with the loosest settings.")
            shutil.rmtree(sparse, ignore_errors=True)
            sparse.mkdir()
            await self._map(dataset, "COLMAP mapping (desperate)", DESPERATE)
            model = find_sparse_model(sparse)
        if model is None:
            raise PipelineError(explain_mapping_failure(dataset / "database.db"))
        return model

    async def _map(self, dataset: Path, label: str, options: dict[str, str]) -> None:
        """Run the mapper once. It may end without a model."""
        command = [
            self._colmap, "mapper",
            "--database_path", str(dataset / "database.db"),
            "--image_path", str(dataset / "input"),
            "--output_path", str(dataset / "sparse"),
        ]
        for name, value in options.items():
            command += [f"--Mapper.{name}", value]
        try:
            await self._runner.run(command, label)
        except ProgramFailedError as exc:
            if exc.code != 1:  # 1 says that it found no model, others that it crashed
                raise
            logger.warning("%s", exc)


# Phone captures with decent overlap. The low init_min_tri_angle (default 16)
# accepts photos taken close to each other, the usual reason for "bad initial
# pair" although matches exist.
RELAXED = {
    "init_min_num_inliers": "20",
    "abs_pose_min_num_inliers": "15",
    "abs_pose_min_inlier_ratio": "0.2",
    "min_num_matches": "10",
    "filter_max_reproj_error": "6",
    "init_min_tri_angle": "4",
    "tri_min_angle": "0.8",
    "init_num_trials": "500",
}

# Last try: tiny movement between photos, little texture or gaps in coverage.
DESPERATE = {
    "init_min_num_inliers": "10",
    "abs_pose_min_num_inliers": "10",
    "abs_pose_min_inlier_ratio": "0.1",
    "min_num_matches": "6",
    "filter_max_reproj_error": "8",
    "init_min_tri_angle": "2",
    "tri_min_angle": "0.3",
    "init_num_trials": "1000",
    "multiple_models": "1",
}


def promote_undistorted_model(dataset_dir: Path) -> None:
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


def find_sparse_model(sparse_dir: Path) -> Optional[Path]:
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


def explain_mapping_failure(database: Path) -> str:
    """Say what was wrong with the photos, with the numbers from COLMAP's database.

    No pairs that match means no overlap. Many pairs without a model mean that
    the camera hardly moved between the photos.
    """
    try:
        with closing(sqlite3.connect(database)) as connection:
            photos = connection.execute("SELECT COUNT(*) FROM images").fetchone()[0]
            # Only pairs whose matches agree with each other have rows here.
            matches = sorted(
                rows for (rows,) in connection.execute(
                    "SELECT rows FROM two_view_geometries WHERE rows > 0"
                )
            )
    except sqlite3.Error as exc:
        logger.warning("Could not read the COLMAP database: %s", exc)
        return "COLMAP could not place the photos. The job log says more."

    if not matches:
        found = f"It read {photos} photos, and no two of them show enough of the same things."
        advice = (
            "Take more photos with more overlap: 20 to 60, and each one shares more than half "
            "with the last."
        )
    else:
        count = f"{len(matches)} image {'pair' if len(matches) == 1 else 'pairs'}"
        found = (
            f"It read {photos} photos and found {count} that show the same things "
            f"(median {matches[len(matches) // 2]}, best {matches[-1]} matches)."
        )
        if len(matches) < photos - 1:  # too few to link all of them
            advice = (
                "Most photos have no partner. Walk around the subject and take one photo after "
                "the other, instead of single ones from far apart."
            )
        else:
            advice = (
                "The camera probably moved too little between them to see depth. Walk around the "
                "subject, 10 to 20 cm from one photo to the next and more in a room. Do not turn "
                "on the spot, and do not zoom."
            )
    return (
        f"COLMAP could not place the photos. {found}\n\n{advice}\n\n"
        "Blur, bare walls, glass, mirrors, changing light and things that move also make it harder."
    )
