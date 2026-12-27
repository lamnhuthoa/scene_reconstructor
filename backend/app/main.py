import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .routes import files_router, inference_service, jobs_router
from .security import access_mode
from .services.engines import Engine
from .services.log_buffer import install as install_log_buffer
from .services.repo_manager import ensure_all_repos

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
install_log_buffer()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan manager."""

    logger.info("Starting Scene Reconstructor API server...")
    logger.info(f"Outputs directory: {settings.outputs_dir}")
    if not settings.api_token:
        logger.warning(
            "API_TOKEN is not set: only requests from this computer can upload "
            "or manage jobs."
        )

    if settings.auto_clone_pipeline:
        logger.info("Checking required model repositories...")
        repo_status = await asyncio.to_thread(ensure_all_repos)
        for repo, ok in repo_status.items():
            if ok:
                logger.info(f"Repo {repo}: OK")
            else:
                logger.error(f"Repo {repo}: MISSING or failed to clone")

    logger.info("Pre-initializing inference service...")
    await inference_service.initialize()
    logger.info(f"Inference device: {inference_service.device}")

    yield

    logger.info("Shutting down...")


app = FastAPI(
    title="3DGRUT Reconstruction API",
    description="Convert multi-view image sets into 3D Gaussian scenes via NVIDIA 3DGRUT",
    version="2.0.0",
    lifespan=lifespan
)

# The browser app sends a bearer token, never cookies, so credentials stay off.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(files_router, tags=["files"])
app.include_router(jobs_router, prefix="/api", tags=["jobs"])


@app.get("/")
async def root():
    """Root endpoint with API info."""
    return {
        "name": "3DGRUT Reconstruction API",
        "version": "2.0.0",
        "docs": "/docs",
        "status": "running",
        "device": inference_service.device,
        "pipeline": "3dgrut",
    }


def _describe(choices: list[Engine], access: str) -> list[dict]:
    return [
        {
            "id": engine.id,
            "available": engine.available,
            # Reasons can contain server paths.
            "reason": engine.reason if access == "granted" else None,
        }
        for engine in choices
    ]


@app.get("/health")
async def health_check(request: Request):
    """Health check endpoint."""
    access = access_mode(request)
    runtime_error = inference_service.runtime_error
    if runtime_error and access != "granted":
        # The full message lists server paths.
        runtime_error = "This server cannot run training right now."
    return {
        "status": "healthy",
        "inference_ready": inference_service.is_initialized,
        "mock_mode": inference_service.is_mock,
        "device": inference_service.device,
        "pipeline": "3dgrut",
        "runtime_error": runtime_error,
        "access": access,
        "engines": {
            "trainers": _describe(inference_service.trainers, access),
            "camera_methods": _describe(inference_service.camera_methods, access),
            "object_engines": _describe(inference_service.object_engines, access),
        },
        "limits": {
            "min_images": settings.min_images,
            "max_images": settings.max_images,
            "max_image_bytes": settings.max_image_bytes,
            "max_upload_bytes": settings.max_upload_bytes,
        },
    }
