"""Turn failures of the app into HTTP answers, in one place."""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from ..domain.errors import (
    BadOptionsError,
    JobConflictError,
    JobNotFoundError,
    NotReadyError,
    PhotosGoneError,
    PipelineError,
    ServerBusyError,
    StorageError,
)

STATUS = {
    JobNotFoundError: 404,
    JobConflictError: 400,
    BadOptionsError: 400,
    PhotosGoneError: 409,
    ServerBusyError: 429,
    NotReadyError: 503,
    PipelineError: 422,
    StorageError: 500,
}


async def _invalid(_request: Request, error: RequestValidationError) -> JSONResponse:
    # Without the refused value: Python reads NaN from JSON but cannot write it.
    problems = [{key: one[key] for key in ("type", "loc", "msg")} for one in error.errors()]
    return JSONResponse({"detail": problems}, status_code=422)


def install(app: FastAPI) -> None:
    def answer(status: int):
        async def handler(_request: Request, error: Exception) -> JSONResponse:
            return JSONResponse({"detail": str(error)}, status_code=status)

        return handler

    for error, status in STATUS.items():
        app.add_exception_handler(error, answer(status))
    app.add_exception_handler(RequestValidationError, _invalid)
