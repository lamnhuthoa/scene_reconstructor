import logging
import os
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .routes import jobs_router

from .services.inference_service import InferenceService
from .services.log_buffer import install as install_log_buffer
from .services.repo_manager import ensure_all_repos

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
install_log_buffer()
logger = logging.getLogger(__name__)

OUTPUTS_DIR = Path(__file__).parent.parent.parent / "outputs"
OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)

inference_service = InferenceService()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan manager."""

    logger.info("Starting 2D to 3D API server...")
    logger.info(f"Outputs directory: {OUTPUTS_DIR}")

    logger.info("Checking required model repositories...")
    repo_status = ensure_all_repos()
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

_origins_env = os.environ.get(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173",
)
ALLOWED_ORIGINS = [o.strip() for o in _origins_env.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/outputs", StaticFiles(directory=str(OUTPUTS_DIR)), name="outputs")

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


@app.get("/health")
async def health_check():
    """Health check endpoint."""
    return {
        "status": "healthy",
        "inference_ready": inference_service.is_initialized,
        "mock_mode": inference_service.is_mock,
        "device": inference_service.device,
        "pipeline": "3dgrut",
        "runtime_error": inference_service.runtime_error,
    }
