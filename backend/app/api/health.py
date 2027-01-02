from fastapi import APIRouter, Request

from ..core.security import access_mode
from ..domain.device import Device
from ..domain.engine import Engine
from ..pipeline.hold_out import FEWEST
from .deps import ContainerDep

router = APIRouter(tags=["health"])
start = APIRouter(tags=["health"])  # not when the web app is served at the same address


def _describe(choices: list[Engine], access: str) -> list[dict]:
    return [
        {
            "id": engine.id,
            "available": engine.available,
            # Reasons can contain server paths.
            "reason": engine.reason if access == "granted" else None,
            "name": engine.info.name,
            "description": engine.info.description,
            "license": engine.info.license,
            "homepage": engine.info.homepage,
            "non_commercial": engine.info.non_commercial,
            "custom": engine.custom is not None,
            "devices": list(engine.devices) if access == "granted" else [],
            "options": [option.describe() for option in engine.options],
        }
        for engine in choices
    ]


def _describe_device(device: Device) -> dict:
    return {
        "id": device.id,
        "kind": "cpu" if device.is_cpu else "gpu",
        "name": device.name,
        "memory_bytes": device.memory_bytes,
        "cores": device.cores,
    }


@start.get("/")
def root(container: ContainerDep) -> dict:
    return {
        "name": "Scene Reconstructor API",
        "docs": "/docs",
        "status": "running",
        "device": container.toolbox.current.device,
    }


@router.get("/health")
def health(request: Request, container: ContainerDep) -> dict:
    """What the server can do, and what this caller may do with it."""
    access = access_mode(request)
    operator = access == "granted"
    tools, settings = container.toolbox.current, container.settings
    # More may turn up until the first check is done.
    problem = None if container.toolbox.detecting else tools.problem
    if problem and not operator:
        problem = "This server cannot run training right now."
    return {
        "status": "healthy",
        "inference_ready": tools.ready,
        "device": tools.device,
        # What is in a computer is the business of its operator only.
        "devices": [_describe_device(device) for device in tools.devices if operator],
        "pipeline": "3dgrut",
        "runtime_error": problem,
        "access": access,
        "engines": {
            "trainers": _describe(tools.trainers, access),
            "camera_methods": _describe(tools.camera_methods, access),
            "object_engines": _describe(tools.photo_models, access),
        },
        "engine_folder": str(container.toolbox.engines_dir) if operator else None,
        "engine_problems": [
            {"folder": folder, "problem": problem}
            for folder, problem in tools.engine_problems.items()
            if operator
        ],
        "photo_guard": container.guard is not None,
        "cutout": tools.segmenter is not None,
        "limits": {
            "min_images": settings.min_images,
            "max_images": settings.max_images,
            "max_image_bytes": settings.max_image_bytes,
            "max_upload_bytes": settings.max_upload_bytes,
            # For the option ``measure``.
            "min_images_to_measure": max(settings.min_images, FEWEST),
        },
    }
