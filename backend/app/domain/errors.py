"""Failures the rest of the app can react to."""


class PipelineError(RuntimeError):
    """A step failed. The message is meant for the operator."""


class JobCancelledError(PipelineError):
    """The user cancelled the job."""


class JobNotFoundError(LookupError):
    """No job has this id."""


class JobConflictError(RuntimeError):
    """The job is not in a state that allows this action."""


class ServerBusyError(RuntimeError):
    """Too many jobs are waiting or running."""


class NotReadyError(RuntimeError):
    """The server has no engine that can do this work."""
