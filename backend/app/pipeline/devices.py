"""Find the graphics cards and the processor of this computer.

Nothing here is needed to build: a card that is not found can still be used
when nobody chooses a device. So every check may fail without harm.
"""

from __future__ import annotations

import json
import logging
import os
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Iterator, Optional

from ..domain.device import CPU, Device

logger = logging.getLogger(__name__)

_VENDORS = {"1002": "AMD", "8086": "Intel", "10de": "NVIDIA"}
_DRM = Path("/sys/class/drm")
_WINDOWS_CARDS = (
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; "
    "ConvertTo-Json @(Get-CimInstance Win32_VideoController | Select-Object Name, PNPDeviceID)"
)


def find_devices(known: tuple[Device, ...] = ()) -> tuple[Device, ...]:
    """Every device, the best first and the processor last. ``known`` are those of the last check."""
    nvidia = _nvidia_cards()
    if nvidia is None:  # it did not answer, for example because a training needs all memory
        nvidia = [device for device in known if device.has_cuda]
    try:
        others = [card for card in _other_cards() if not (nvidia and "nvidia" in card.name.lower())]
    except (OSError, ValueError, TypeError, AttributeError, LookupError, subprocess.SubprocessError) as exc:
        logger.warning("Could not look for graphics cards: %s", exc)
        others = []
    others.sort(key=lambda card: card.integrated)
    numbered = [
        Device(f"gpu:{i}", card.name, card.memory_bytes, None, card.integrated)
        for i, card in enumerate(others)
    ]
    return (*nvidia, *numbered, processor())


def _run(*command: str) -> str:
    return subprocess.run(
        command, capture_output=True, text=True, encoding="utf-8", errors="replace",
        timeout=20, check=True,
    ).stdout


def _nvidia_cards() -> Optional[list[Device]]:
    """What the NVIDIA driver lists, or ``None`` when it did not answer."""
    program = shutil.which("nvidia-smi")
    if program is None:
        return []
    try:
        listed = _run(program, "--query-gpu=index,uuid,memory.total,name", "--format=csv,noheader,nounits")
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("nvidia-smi did not answer: %s", exc)
        return None
    cards = []
    for line in listed.splitlines():
        parts = [part.strip() for part in line.split(",", 3)]
        if len(parts) != 4 or not parts[0].isdigit() or not _is_visible(parts[0], parts[1]):
            continue
        memory = int(parts[2]) * 1024**2 if parts[2].isdigit() else None
        cards.append(Device(f"cuda:{parts[0]}", parts[3], memory))
    return cards


def _is_visible(index: str, uuid: str) -> bool:
    """Whoever starts the server can keep some cards for other work."""
    allowed = os.environ.get("CUDA_VISIBLE_DEVICES")
    if allowed is None:
        return True
    return any(
        name == index or (name.startswith("GPU-") and uuid.startswith(name))
        for name in (part.strip() for part in allowed.split(","))
    )


def _other_cards() -> Iterator[Device]:
    if sys.platform == "win32":
        shell = shutil.which("powershell") or "powershell"
        found = json.loads(_run(shell, "-NoProfile", "-NonInteractive", "-Command", _WINDOWS_CARDS))
        for card in found:
            vendor = re.search(r"VEN_([0-9A-F]{4})", card["PNPDeviceID"] or "", re.IGNORECASE)
            if vendor and vendor[1].lower() in _VENDORS:
                yield _card(card["Name"], _VENDORS[vendor[1].lower()])
    elif sys.platform == "darwin":
        found = json.loads(_run("system_profiler", "SPDisplaysDataType", "-json"))
        for card in found["SPDisplaysDataType"]:
            yield _card(card.get("sppci_model") or "Graphics card", "")
    else:
        for folder in sorted(_DRM.glob("card*")):
            if not re.fullmatch(r"card\d+", folder.name):  # the others are its sockets
                continue
            vendor = _VENDORS.get(_read(folder / "device" / "vendor").removeprefix("0x").lower())
            if vendor is None:  # the display of a server or of a virtual machine
                continue
            memory = _read(folder / "device" / "mem_info_vram_total")
            yield _card(
                _read(folder / "device" / "product_name") or _pci_name(folder) or f"{vendor} graphics card",
                vendor,
                int(memory) if memory.isdigit() else None,
            )


def _card(name: str, vendor: str, memory: Optional[int] = None) -> Device:
    integrated = (vendor == "Intel" and "arc" not in name.lower().split()) or (
        vendor == "AMD" and name.lower().endswith("graphics")
    )
    return Device("", name, None if integrated else memory, None, integrated)


def _pci_name(folder: Path) -> str:
    """The name that ``lspci`` knows, for example ``AMD Navi 32 [Radeon RX 7800 XT]``."""
    program = shutil.which("lspci")
    if program is None:
        return ""
    slot = (folder / "device").resolve().name
    try:
        fields = re.findall(r'"([^"]*)"', _run(program, "-mm", "-s", slot))
    except (OSError, subprocess.SubprocessError):
        return ""
    if len(fields) < 3:
        return ""
    nice = re.search(r"\[([^\]]+)\]\s*$", fields[2])
    return nice[1] if nice else fields[2]


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        return ""


def processor() -> Device:
    try:
        cores = len(os.sched_getaffinity(0))  # fewer than there are, in a container
    except AttributeError:
        cores = os.cpu_count()
    return Device(CPU, _processor_name() or "Processor", cores=cores)


def _processor_name() -> str:
    try:
        if sys.platform == "win32":
            import winreg

            key = r"HARDWARE\DESCRIPTION\System\CentralProcessor\0"
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key) as opened:
                return str(winreg.QueryValueEx(opened, "ProcessorNameString")[0]).strip()
        if sys.platform == "darwin":
            return _run("sysctl", "-n", "machdep.cpu.brand_string").strip()
        found = re.search(r"^model name\s*:\s*(.+)$", _read(Path("/proc/cpuinfo")), re.MULTILINE)
        return found[1].strip() if found else platform.processor()
    except (OSError, subprocess.SubprocessError):
        return platform.processor()


# Brush ---------------------------------------------------------------------


def _has_software_vulkan() -> bool:
    """Whether Mesa can stand in for a graphics card. Brush has no other way to use the processor."""
    if sys.platform != "linux":
        return False
    chosen = os.environ.get("VK_DRIVER_FILES") or os.environ.get("VK_ICD_FILENAMES")
    if chosen:
        return "lvp_icd" in chosen
    folders = (Path("/usr/share/vulkan/icd.d"), Path("/etc/vulkan/icd.d"), Path("/usr/local/share/vulkan/icd.d"))
    return any(any(folder.glob("lvp_icd*.json")) for folder in folders)


def brush_choices(devices: tuple[Device, ...]) -> dict[str, dict[str, str]]:
    """The devices that Brush can be told to use, and the environment that does it.

    Brush knows a card only as the n-th separate or integrated one, so cards
    that cannot be told apart that way are left out.
    """
    name = "CUBECL_WGPU_DEFAULT_DEVICE"
    nvidia = [device for device in devices if device.has_cuda]
    others = [device for device in devices if not device.has_cuda and not device.is_cpu]
    choices = {device.id: {name: f"DiscreteGpu({i})"} for i, device in enumerate(nvidia)}
    if others and not nvidia:
        choices[others[0].id] = {}  # it takes the best one by itself
    elif integrated := [device for device in others if device.integrated]:
        choices[integrated[0].id] = {name: "IntegratedGpu(0)"}
    if _has_software_vulkan():
        choices[CPU] = {name: "Cpu"}
    return choices
