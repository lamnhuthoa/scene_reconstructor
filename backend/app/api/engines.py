from fastapi import APIRouter, Request

from ..core.security import OperatorOnly
from ..domain.errors import NotReadyError
from .deps import ContainerDep
from .health import health

router = APIRouter(prefix="/api/engines", tags=["engines"], dependencies=[OperatorOnly])


@router.post("/refresh")
def refresh(request: Request, container: ContainerDep) -> dict:
    """Look for engines again, so that a new one works without a restart.

    Running jobs keep their engines. Answers like ``/health``, after a few seconds.
    """
    if container.toolbox.detecting:
        raise NotReadyError("The server is still starting. Try again in a moment.")
    container.toolbox.detect()
    return health(request, container)
