"""Read the ``[[options]]`` of an ``engine.toml``.

The form in frontend/src/lib/engineOptions.ts checks the same rules. Change both together.
"""

from __future__ import annotations

import math
import re
from difflib import get_close_matches
from typing import Iterable

from ..domain.engine_option import EngineOption

MOST_OPTIONS = 8
MOST_CHOICES = 20
LARGEST = 2**53 - 1  # what a browser still counts exactly
_NAME = re.compile(r"[a-z][a-z0-9_]{0,29}")
_ALWAYS = {"name", "label", "description", "type", "default"}
# What each type needs besides a name, a label and a default.
KEYS = {
    "integer": {"min", "max"},
    "number": {"min", "max"},
    "choice": {"choices"},
    "switch": {"flag"},
}


def read_options(data: object, builtin: Iterable[str], command: list[str]) -> tuple[EngineOption, ...]:
    """The options of an engine. ``ValueError`` says what is wrong with one."""
    if not isinstance(data, list) or not all(isinstance(table, dict) for table in data):
        raise ValueError("options must be written as [[options]]")
    if len(data) > MOST_OPTIONS:
        raise ValueError(f"there can be {MOST_OPTIONS} options at most")
    reserved, found = set(builtin), []
    for number, table in enumerate(data, 1):
        try:
            option = _read(table, reserved)
            _check_use(option, command)
        except ValueError as exc:
            name = table.get("name")
            raise ValueError(f"option {name if isinstance(name, str) and name else number}: {exc}") from exc
        if option.name in {other.name for other in found}:
            raise ValueError(f"option {option.name}: the name is there twice")
        found.append(option)
    return tuple(found)


def _read(table: dict, reserved: set[str]) -> EngineOption:
    name, kind = table.get("name"), table.get("type")
    if not isinstance(name, str) or not _NAME.fullmatch(name):
        raise ValueError(
            "name may hold 1 to 30 small letters, digits and underscores, and starts with a letter"
        )
    if name in reserved:
        raise ValueError(f"{{{name}}} is already a word of this app")
    if not isinstance(kind, str) or kind not in KEYS:
        raise ValueError(f"type must be one of: {', '.join(KEYS)}")
    allowed = _ALWAYS | KEYS[kind]
    if unknown := sorted(table.keys() - allowed):
        near = [match for key in unknown for match in get_close_matches(key, allowed, 1)]
        hint = f". Did you mean {' and '.join(near)}?" if near else f" for the type {kind}"
        raise ValueError(f"unknown entries: {', '.join(unknown)}{hint}")
    label, description = table.get("label"), table.get("description", "")
    if not isinstance(label, str) or not label.strip():
        raise ValueError("label is missing")
    if not isinstance(description, str):
        raise ValueError("description must be a text")
    limits = {}
    if kind in ("integer", "number"):
        limits = {"min": _limit(table, "min", kind), "max": _limit(table, "max", kind)}
        if limits["min"] >= limits["max"]:
            raise ValueError("min must be smaller than max")
    elif kind == "choice":
        limits = {"choices": _choices(table.get("choices"))}
    else:
        limits = {"flag": _flag(table.get("flag"))}
    default = table.get("default", False if kind == "switch" else None)
    if default is None:
        raise ValueError("default is missing")
    option = EngineOption(
        name=name, label=label.strip()[:40], type=kind, default=default,
        description=description.strip()[:120], **limits,
    )
    try:
        checked = option.check(default)
    except ValueError as exc:
        raise ValueError(f"default is not allowed. {exc}") from exc
    return EngineOption(**{**vars(option), "default": checked})


def _limit(table: dict, key: str, kind: str) -> int | float:
    value = table.get(key)
    whole = kind == "integer"
    if isinstance(value, bool) or not isinstance(value, int if whole else (int, float)):
        raise ValueError(f"{key} must be a {'whole ' if whole else ''}number")
    if not math.isfinite(value) or abs(value) > LARGEST:
        raise ValueError(f"{key} is too large")
    return value if whole else float(value)


def _choices(choices: object) -> tuple[str, ...]:
    if not isinstance(choices, list) or not all(isinstance(choice, str) for choice in choices):
        raise ValueError("choices must be a list of texts")
    if not 2 <= len(choices) <= MOST_CHOICES or len(set(choices)) < len(choices):
        raise ValueError(f"choices needs 2 to {MOST_CHOICES} different texts")
    for choice in choices:
        if not choice.strip() or len(choice) > 60 or not choice.isprintable():
            raise ValueError("a choice has 1 to 60 characters on one line")
        # A value must stay a value, and inside the folder when it names a file.
        parts = re.split(r"[/\\]", choice)
        if choice.startswith("-") or not parts[0] or parts[0][:1] == "~" or ".." in parts or (
            re.match(r"[A-Za-z]:", choice)
        ):
            raise ValueError(
                f"the choice {choice} may not start with - or lead out of the folder of the engine"
            )
    return tuple(choices)


def _flag(flag: object) -> str:
    if not isinstance(flag, str) or not flag or not flag.isprintable() or re.search(r"[\s{}]", flag):
        raise ValueError('flag must be one word of the command, for example "--antialiased"')
    return flag


def _check_use(option: EngineOption, command: list[str]) -> None:
    word = f"{{{option.name}}}"
    parts = [part for part in command if word in part]
    if not parts:
        raise ValueError(f"command must use {word}")
    if option.type == "switch" and any(part != word for part in parts):
        raise ValueError(f"write {word} as an entry of its own. It becomes {option.flag} or is left out")
