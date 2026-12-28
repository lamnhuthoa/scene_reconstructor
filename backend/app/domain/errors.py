"""Failures the rest of the app can react to."""


class PipelineError(RuntimeError):
    """A step failed. The message is meant for the operator."""


class ProgramFailedError(PipelineError):
    """A program ended by itself with an error code."""

    def __init__(self, step: str, code: int, said: str) -> None:
        super().__init__(f"{step} failed with exit code {code}.\n{said}".strip())
        self.code = code
        self.said = said


class JobCancelledError(PipelineError):
    """The user cancelled the job."""


class JobNotFoundError(LookupError):
    """No job has this id."""


class JobConflictError(RuntimeError):
    """The job is not in a state that allows this action."""


class PhotosGoneError(RuntimeError):
    """The photos of a job are not on the disk any more."""


class StorageError(RuntimeError):
    """A file could not be written."""


class BadOptionsError(ValueError):
    """The chosen options do not fit this server or these photos."""


class ServerBusyError(RuntimeError):
    """Too many jobs are waiting or running."""


class NotReadyError(RuntimeError):
    """The server has no engine that can do this work."""
