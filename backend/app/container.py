"""Builds the parts of the app and connects them. Nothing else does."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from .core.config import Settings
from .pipeline.builder import Builder
from .pipeline.photo_guard import PhotoGuard
from .pipeline.process import ProcessRunner
from .pipeline.toolbox import Toolbox
from .services.drafts import DraftStore
from .services.jobs import JobService
from .services.viser import ViserManager
from .storage.job_repository import JobRepository


@dataclass
class Container:
    settings: Settings
    toolbox: Toolbox
    repository: JobRepository
    jobs: JobService
    drafts: DraftStore
    viser: ViserManager
    guard: Optional[PhotoGuard]

    @classmethod
    def build(cls, settings: Settings, toolbox: Optional[Toolbox] = None) -> "Container":
        toolbox = toolbox or Toolbox(ProcessRunner())
        repository = JobRepository(settings.outputs_dir)
        viser = ViserManager(settings.outputs_dir)
        return cls(
            settings=settings,
            toolbox=toolbox,
            repository=repository,
            jobs=JobService(settings, repository, toolbox, Builder(toolbox), viser),
            drafts=DraftStore(settings),
            viser=viser,
            guard=PhotoGuard() if settings.photo_guard else None,
        )
