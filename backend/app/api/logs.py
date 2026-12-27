from fastapi import APIRouter, Query

from ..core.logs import log_buffer
from ..core.security import OperatorOnly

router = APIRouter(prefix="/api", tags=["logs"], dependencies=[OperatorOnly])


@router.get("/logs")
def get_logs(
    since: int = Query(default=-1, description="Return log records with id > since"),
    job_id: str | None = Query(default=None, max_length=128),
    limit: int = Query(default=500, ge=1, le=2000),
) -> dict:
    """The newest log records. Pass the last ``id`` back in ``since`` for more."""
    records = log_buffer.since(since, job_id=job_id)
    return {"cursor": log_buffer.next_id, "records": records[-limit:]}
