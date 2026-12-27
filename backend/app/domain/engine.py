"""The interchangeable parts of the pipeline, and what a job asks for."""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Optional

from pydantic import BaseModel


class CameraMethod(str, Enum):
    """How camera positions are found. The first one is the default."""

    SIFT = "sift"
    LEARNED = "aliked_lightglue"
    GLOBAL = "sift_global"


class Trainer(str, Enum):
    """What trains a scene from many photos, in order of preference."""

    GRT = "3dgrt"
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

NAMES: dict[str, str] = {
    Trainer.GRT: "3DGRT",
    Trainer.GUT: "3DGUT",
    Trainer.BRUSH: "Brush",
    PhotoModel.TRIPOSR: "TripoSR",
    PhotoModel.SF3D: "Stable Fast 3D",
    PhotoModel.TRIPOSG: "TripoSG",
}

PHOTO_MODEL_IDS = frozenset(model.value for model in PhotoModel)


@dataclass(frozen=True)
class Engine:
    """One selectable option; ``reason`` says why it cannot be used."""

    id: str
    reason: Optional[str] = None

    @property
    def available(self) -> bool:
        return self.reason is None


class JobOptions(BaseModel):
    """Everything the user chose for a job."""

    engine: str = Trainer.GRT.value
    camera_method: str = CameraMethod.SIFT.value
    iterations: int = 30000
    # Keep only the photographed object and drop what is around it.
    cutout: bool = False
    detail: Detail = Detail.BALANCED
    photo_angle: PhotoAngle = PhotoAngle.LEVEL

    @property
    def one_photo(self) -> bool:
        return self.engine in PHOTO_MODEL_IDS
