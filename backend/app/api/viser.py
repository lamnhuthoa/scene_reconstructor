"""Open a trained checkpoint in NVIDIA's own viewer, on the server."""

import re

from fastapi import APIRouter, HTTPException, Query

from ..core.security import JobId, OperatorOnly
from ..domain.engine import Trainer
from ..pipeline.toolchain import grut_command, training_env, venv_python
from ..pipeline.trainers import GRUT_CONFIGS, find_checkpoint
from .deps import ContainerDep

router = APIRouter(prefix="/api/viser", tags=["viser"], dependencies=[OperatorOnly])


def _trained_steps(name: str, recorded: int | None) -> int:
    match = re.search(r"ckpt_(\d+)\.pt$", name)
    return recorded or (int(match[1]) if match else 50000)


@router.post("/{job_id}/start")
def start(job_id: JobId, container: ContainerDep) -> dict:
    """Start viser for a job. It has one fixed port, so a running one stops."""
    job = container.jobs.get(job_id)
    workspace = container.repository.get_job_dir(job_id) / "workspace"
    checkpoint = find_checkpoint(workspace / "model")
    if checkpoint is None or not (workspace / "dataset").exists():
        raise HTTPException(400, "This job has no training checkpoint for viser.")
    # Asking for exactly the steps already trained means "only show it".
    steps = _trained_steps(checkpoint.name, job.metrics.iterations)
    repo = container.toolbox.grut_dir
    command = grut_command(
        venv_python(repo),
        "train.py",
        [
            "--config-name", GRUT_CONFIGS[Trainer.GUT],
            f"path={workspace / 'dataset'}",
            f"out_dir={workspace / 'model_viser'}",
            "experiment_name=viewer",
            f"n_iterations={steps}",
            f"scheduler.positions.max_steps={steps}",
            f"resume={checkpoint}",
            "with_viser_gui=True",
            "test_last=false",
            "validate_first=false",
            "export_ply.enabled=false",
            "export_usd.enabled=false",
            "num_workers=0",
            "compute_extra_metrics=false",
        ],
    )
    return container.viser.start(
        job_id=job_id,
        command=command,
        cwd=repo,
        env=training_env(),
        shell=isinstance(command, str),
    )


@router.post("/stop")
def stop(container: ContainerDep) -> dict:
    return {"stopped": container.viser.stop()}


@router.get("/status")
def status(container: ContainerDep) -> dict:
    return container.viser.status() or {"status": "idle"}


@router.get("/log")
def log(container: ContainerDep, lines: int = Query(default=200, ge=1, le=2000)) -> dict:
    return {"log": container.viser.tail_log(lines)}
