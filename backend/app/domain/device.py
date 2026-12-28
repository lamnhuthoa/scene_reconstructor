"""What a build is computed on: a graphics card or the processor."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

CPU = "cpu"
# Every program takes the best device it can use.
AUTO = "auto"


@dataclass(frozen=True)
class Device:
    """``id`` is ``cpu``, ``cuda:N`` for NVIDIA cards, and ``gpu:N`` for others."""

    id: str
    name: str
    memory_bytes: Optional[int] = None
    cores: Optional[int] = None
    # Part of the processor, next to which there can be a faster card.
    integrated: bool = False

    @property
    def is_cpu(self) -> bool:
        return self.id == CPU

    @property
    def has_cuda(self) -> bool:
        return self.id.startswith("cuda")

    @property
    def environment(self) -> dict[str, str]:
        """What makes a CUDA program use this device and no other."""
        if self.is_cpu:
            return {"CUDA_VISIBLE_DEVICES": "-1"}  # Windows drops empty values
        if self.has_cuda:
            # The numbers of nvidia-smi. CUDA itself counts the fastest card first.
            return {
                "CUDA_DEVICE_ORDER": "PCI_BUS_ID",
                "CUDA_VISIBLE_DEVICES": self.id.partition(":")[2],
            }
        return {}
