"""The interchangeable parts of the pipeline, and what a job asks for."""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Optional, Sequence

from pydantic import BaseModel, Field

from .device import AUTO
from .engine_option import EngineOption, Value


class CameraMethod(str, Enum):
    """How camera positions are found. The first one is the default."""

    SIFT = "sift"
    LEARNED = "aliked_lightglue"


class Trainer(str, Enum):
    """What trains a scene from many photos, in order of preference."""

    GUT = "3dgut"
    BRUSH = "brush"


class PhotoModel(str, Enum):
    """What builds a model from one photo, in order of preference."""

    TRIPOSR = "triposr"
    SF3D = "stable_fast_3d"
    TRIPOSG = "triposg"


class Detail(str, Enum):
    """How many triangles a GLB model gets."""

    LIGHT = "light"
    BALANCED = "balanced"
    DETAILED = "detailed"


class PhotoAngle(str, Enum):
    """How steeply the camera looked down in a single photo."""

    LEVEL = "level"
    ABOVE = "above"
    HIGH = "high"


# Degrees between the view and the horizon. People cannot judge it closely.
TILT = {PhotoAngle.LEVEL: 0, PhotoAngle.ABOVE: 30, PhotoAngle.HIGH: 55}
TRIANGLES = {Detail.LIGHT: 20_000, Detail.BALANCED: 50_000, Detail.DETAILED: 120_000}
ITERATIONS = (7000, 15000, 30000, 50000)


@dataclass(frozen=True)
class EngineInfo:
    """Who made an engine, and what its licence allows."""

    name: str
    license: str
    homepage: str
    non_commercial: bool = False
    description: str = ""


INFO: dict[str, EngineInfo] = {
    Trainer.GUT.value: EngineInfo("3DGUT", "Apache-2.0", "https://github.com/nv-tlabs/3dgrut"),
    Trainer.BRUSH.value: EngineInfo(
        "Brush", "Apache-2.0", "https://github.com/ArthurBrussee/brush"
    ),
    PhotoModel.TRIPOSR.value: EngineInfo(
        "TripoSR", "MIT", "https://github.com/VAST-AI-Research/TripoSR"
    ),
    PhotoModel.SF3D.value: EngineInfo(
        "Stable Fast 3D",
        "Stability AI Community License",
        "https://github.com/Stability-AI/stable-fast-3d",
    ),
    # MIT, but it always runs the background remover RMBG-1.4, which is not.
    PhotoModel.TRIPOSG.value: EngineInfo(
        "TripoSG",
        "MIT, with a non-commercial background remover",
        "https://github.com/VAST-AI-Research/TripoSG",
        non_commercial=True,
    ),
    CameraMethod.SIFT.value: EngineInfo("COLMAP", "BSD-3-Clause", "https://github.com/colmap/colmap"),
    CameraMethod.LEARNED.value: EngineInfo(
        "COLMAP with ALIKED and LightGlue",
        "BSD-3-Clause and Apache-2.0",
        "https://github.com/colmap/colmap",
    ),
}

# Old ids stay reserved, because finished jobs still carry them.
RESERVED_IDS = frozenset(INFO) | {"3dgrt", "3dgrut", "sift_global"}


@dataclass(frozen=True)
class Engine:
    """One selectable option; ``reason`` says why it cannot be used."""

    id: str
    reason: Optional[str] = None
    custom: Optional[EngineInfo] = None
    # Ids of the devices it can be told to use, the best first.
    devices: tuple[str, ...] = ()
    # Settings of its own, which only added engines have.
    options: tuple[EngineOption, ...] = ()

    @property
    def available(self) -> bool:
        return self.reason is None

    @property
    def info(self) -> EngineInfo:
        return self.custom or INFO.get(self.id) or EngineInfo(self.id, "", "")


def refusal(engine: str, choices: Sequence[Engine], kind: str = "engine") -> Optional[str]:
    """Why no usable choice has this id, or ``None`` when one has."""
    choice = next((c for c in choices if c.id == engine), None)
    if choice is None:
        ready = ", ".join(c.id for c in choices if c.available) or "none"
        return f'There is no {kind} "{engine}" on this server. Ready: {ready}.'
    return None if choice.available else f"{choice.info.name} cannot be used here. {choice.reason}"


class JobOptions(BaseModel):
    """Everything the user chose for a job."""

    engine: str = Trainer.GUT.value
    camera_method: str = CameraMethod.SIFT.value
    iterations: int = 30000
    # Keep only the photographed object and drop what is around it.
    cutout: bool = False
    detail: Detail = Detail.BALANCED
    photo_angle: PhotoAngle = PhotoAngle.LEVEL
    # Keep some photos out of the training, and compare them with the scene afterwards.
    measure: bool = False
    # The id of a device, or "auto".
    device: str = AUTO
    # Values for the settings that an added engine has of its own, all of them.
    engine_options: dict[str, Value] = Field(default_factory=dict)
    # The engine builds from a single photo, without finding cameras.
    one_photo: bool = False
