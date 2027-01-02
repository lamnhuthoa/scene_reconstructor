import asyncio
import logging
import signal
import threading
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import web
from .api import engines, errors, files, health, jobs, logs, uploads, viser
from .container import Container
from .core.config import REPO_ROOT, Settings
from .core.logs import install as install_log_buffer
from .pipeline.photo_guard import GuardUnavailableError
from .pipeline.process import ProcessRunner

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
install_log_buffer()
logger = logging.getLogger(__name__)


def _close_on_signal(runner: ProcessRunner) -> None:
    """End the running programs as soon as the server is told to stop.

    It waits for open requests first, and one that makes a GLB takes minutes.
    """
    if threading.current_thread() is not threading.main_thread():
        return  # signals only arrive there
    numbers = [signal.SIGINT, signal.SIGTERM]
    # The programs have sessions of their own, so a terminal that closes only tells the server.
    hangup = getattr(signal, "SIGHUP", None)
    if hangup is not None and signal.getsignal(hangup) is not signal.SIG_IGN:  # as with nohup
        numbers.append(hangup)
    for number in numbers:
        before = signal.getsignal(number)

        def close(*args, before=before) -> None:
            threading.Thread(target=runner.close).start()
            if callable(before):
                before(*args)
            elif args[0] == hangup:
                signal.raise_signal(signal.SIGTERM)  # the server ends in the usual way

        signal.signal(number, close)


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

    _close_on_signal(container.toolbox.runner)

    async def detect() -> None:
        # The first start may clone large repositories, so answer meanwhile.
        await asyncio.to_thread(container.toolbox.detect, settings.auto_clone_pipeline)
        if problem := container.toolbox.current.problem:
            logger.warning("Nothing can be trained yet: %s", problem)

    async def prepare_guard() -> None:
        if container.guard is None:
            logger.warning("PHOTO_GUARD is off: photos are not checked for sexual content.")
            return
        try:
            await asyncio.to_thread(container.guard.prepare)
        except GuardUnavailableError:
            logger.error("Photos cannot be uploaded until the photo check works.")

    starting = [asyncio.create_task(detect()), asyncio.create_task(prepare_guard())]
    yield
    for task in starting:
        task.cancel()
    container.viser.stop()
    await container.jobs.stop()


def create_app(container: Optional[Container] = None) -> FastAPI:
    container = container or Container.build(Settings.from_env())
    app = FastAPI(
        title="Scene Reconstructor API",
        description="Turn photos into 3D scenes and models",
        version=(REPO_ROOT / "VERSION").read_text(encoding="utf-8").strip(),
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
    for module in (health, engines, uploads, jobs, files, logs, viser):
        app.include_router(module.router)
    if container.settings.web_dir:
        web.install(app, container.settings.web_dir)
    else:
        app.include_router(health.start)
    errors.install(app)
    return app


app = create_app()
