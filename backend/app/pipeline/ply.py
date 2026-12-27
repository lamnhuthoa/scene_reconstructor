"""Read and write the points of a PLY file as a NumPy table.

Covers what splat files use: a ``vertex`` element of plain numbers, stored
first. Anything else is refused with a ``ValueError``.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np

_TYPES = {
    "char": "i1", "int8": "i1", "uchar": "u1", "uint8": "u1",
    "short": "i2", "int16": "i2", "ushort": "u2", "uint16": "u2",
    "int": "i4", "int32": "i4", "uint": "u4", "uint32": "u4",
    "float": "f4", "float32": "f4", "double": "f8", "float64": "f8",
}
_FORMATS = {"binary_little_endian": "<", "binary_big_endian": ">", "ascii": ""}
_NAMES = {"i1": "char", "u1": "uchar", "i2": "short", "u2": "ushort",
          "i4": "int", "u4": "uint", "f4": "float", "f8": "double"}
_MAX_HEADER_LINES = 1000


def _read_header(handle) -> tuple[str, int, list[tuple[str, str]]]:
    if handle.readline(16).strip() != b"ply":
        raise ValueError("This is not a PLY file.")
    order, count, fields, element, first = None, 0, [], None, None
    for _ in range(_MAX_HEADER_LINES):
        words = handle.readline(1000).decode("ascii", "replace").split()
        if words == ["end_header"]:
            break
        if not words or words[0] in ("comment", "obj_info"):
            if not words and not handle.peek(1):
                raise ValueError("The PLY header has no end.")
        elif words[0] == "format" and len(words) >= 2:
            order = _FORMATS.get(words[1])
        elif words[0] == "element" and len(words) == 3:
            element = words[1]
            first = first or element
            if element == "vertex":
                count = int(words[2])
        elif words[0] == "property" and element == "vertex":
            if len(words) != 3 or words[1] not in _TYPES:
                raise ValueError("The points of this PLY file are not plain numbers.")
            fields.append((words[2], _TYPES[words[1]]))
    else:
        raise ValueError("The PLY header is too long.")
    if order is None:
        raise ValueError("The PLY format is unknown.")
    if first != "vertex" or not fields or count < 0:
        raise ValueError("The PLY file does not start with points.")
    return order, count, fields


def read_points(path: Path) -> np.ndarray:
    """The points as a structured array. Binary files are mapped, not loaded."""
    with open(path, "rb") as handle:
        order, count, fields = _read_header(handle)
        offset = handle.tell()
        kind = np.dtype([(name, (order or "<") + code) for name, code in fields])
        if order == "":
            rows = np.loadtxt(handle, ndmin=2, max_rows=count) if count else np.empty((0, len(fields)))
            if rows.shape != (count, len(fields)):
                raise ValueError("The PLY file ends too early.")
            table = np.empty(count, kind)
            for column, (name, _) in enumerate(fields):
                table[name] = rows[:, column]
            return table
    if count == 0:
        return np.empty(0, kind)
    if path.stat().st_size < offset + count * kind.itemsize:
        raise ValueError("The PLY file ends too early.")
    return np.memmap(path, kind, "r", offset, (count,))


def write_points(path: Path, points: np.ndarray) -> None:
    """Write a structured array as a little-endian PLY file."""
    kinds = [(name, points.dtype[name].str[1:]) for name in points.dtype.names]
    header = ["ply", "format binary_little_endian 1.0", f"element vertex {len(points)}"]
    header += [f"property {_NAMES[code]} {name}" for name, code in kinds]
    with open(path, "wb") as handle:
        handle.write(("\n".join([*header, "end_header"]) + "\n").encode("ascii"))
        handle.write(points.astype([(name, "<" + code) for name, code in kinds]).tobytes())
