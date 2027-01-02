"""Settings that an added engine declares for itself, and the values a job has for them.

The values come from a browser. Only what an option allows gets through: a
number within its limits, one of its choices, or on and off.
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass
from decimal import Decimal
from typing import Optional, Sequence, Union

Value = Union[bool, int, float, str]
Values = dict[str, Value]


@dataclass(frozen=True)
class EngineOption:
    name: str
    label: str
    type: str  # one of KEYS in pipeline/engine_options.py
    default: Value
    description: str = ""
    min: Optional[Union[int, float]] = None
    max: Optional[Union[int, float]] = None
    choices: tuple[str, ...] = ()
    flag: str = ""  # what a switch adds to the command

    def check(self, value: object) -> Value:
        """The value in its own type. ``ValueError`` when the option does not allow it."""
        if self.type == "switch":
            if isinstance(value, bool):
                return value
            raise ValueError(f"{self.label} must be on or off.")
        if self.type == "choice":
            if isinstance(value, str) and value in self.choices:
                return value
            raise ValueError(f"{self.label} must be one of: {', '.join(self.choices)}.")
        whole = self.type == "integer"
        # True is a number for Python, and a text with a number in it may hold more than that.
        fits = isinstance(value, (int, float)) and not isinstance(value, bool)
        if fits and whole:
            fits = isinstance(value, int) or value.is_integer()
        # Also refuses "not a number", which compares as false.
        if not fits or not self.min <= value <= self.max:
            kind = "a whole number" if whole else "a number"
            raise ValueError(
                f"{self.label} must be {kind} from {as_text(self.min)} to {as_text(self.max)}."
            )
        return int(value) if whole else float(value)

    def describe(self) -> dict:
        """What the browser needs. The flag stays here."""
        shown = asdict(self)
        del shown["flag"]
        return {key: value for key, value in shown.items() if value not in (None, (), "")}


def as_text(value: Value) -> str:
    """A value as a program gets it. Never like 1e-05, which looks like an option when it is negative."""
    if isinstance(value, float) and math.isfinite(value):
        text = format(Decimal(repr(value)), "f")
        return text.removesuffix(".0")
    return str(value)


def resolve(options: Sequence[EngineOption], given: dict[str, object]) -> Values:
    """A value for every option. ``ValueError`` names what is wrong with a given one."""
    known = {option.name for option in options}
    if unknown := sorted(str(name)[:40] for name in given.keys() - known):
        ready = ", ".join(sorted(known)) or "none"
        raise ValueError(f"There is no setting {', '.join(unknown)}. Ready: {ready}.")
    return {option.name: option.check(given.get(option.name, option.default)) for option in options}


def keep_valid(options: Sequence[EngineOption], old: dict[str, object]) -> dict[str, object]:
    """What of earlier values still counts, because an engine.toml can change."""
    kept = {}
    for option in options:
        try:
            kept[option.name] = option.check(old[option.name])
        except (KeyError, ValueError):
            continue
    return kept
