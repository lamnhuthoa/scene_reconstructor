"""Turn failures of the app into HTTP answers, in one place."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from ..domain.errors import (
    JobConflictError,
    JobNotFoundError,
    NotReadyError,
    PipelineError,
    ServerBusyError,
)

STATUS = {
    JobNotFoundError: 404,
    JobConflictError: 400,
    ServerBusyError: 429,
    NotReadyError: 503,
    PipelineError: 422,
}


def install(app: FastAPI) -> None:
    def answer(status: int):
        async def handler(_request: Request, error: Exception) -> JSONResponse:
            return JSONResponse({"detail": str(error)}, status_code=status)

        return handler

    for error, status in STATUS.items():
        app.add_exception_handler(error, answer(status))
