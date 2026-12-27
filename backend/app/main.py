import asyncio
import logging
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api import errors, files, health, jobs, logs, uploads, viser
from .container import Container
from .core.config import Settings
from .core.logs import install as install_log_buffer

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
install_log_buffer()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    container: Container = app.state.container
    settings = container.settings
    logger.info("Jobs are stored in %s", settings.outputs_dir)
    if not settings.api_token:
        logger.warning(
            "API_TOKEN is not set: only requests from this computer can upload "
            "or manage jobs."
        )

    async def detect() -> None:
        # The first start may clone large repositories, so answer meanwhile.
        await asyncio.to_thread(container.toolbox.detect, settings.auto_clone_pipeline)
        if container.toolbox.problem:
            logger.warning("Nothing can be trained yet: %s", container.toolbox.problem)

    detection = asyncio.create_task(detect())
    yield
    detection.cancel()
    container.viser.stop()


def create_app(container: Optional[Container] = None) -> FastAPI:
    container = container or Container.build(Settings.from_env())
    app = FastAPI(
        title="Scene Reconstructor API",
        description="Turn photos into 3D scenes and models",
        version="3.0.0",
        lifespan=lifespan,
    )
    app.state.container = container
    # The browser app sends a bearer token, never cookies, so credentials stay off.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=container.settings.allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )
    for module in (health, uploads, jobs, files, logs, viser):
        app.include_router(module.router)
    errors.install(app)
    return app


app = create_app()
