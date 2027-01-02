"""The settings of each game: their defaults and allowed values, and filling in a partial object.

The source is game_settings.json next to this file, which must stay the same as docs/game-settings.json
(a test checks it): the Docker image of the backend has only backend/. Free of Django and the database.

A setting is an object with a `default`; anything else is a group of settings. By the default:
a bool is yes or no; an int lies in `min`..`max` and, with `step`, on a step from `min`; a null
default means null or such an int; a list is as many ints, each in `min`..`max`.
"""

import copy
import json
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from apps.core.exceptions import ApplicationError

SCHEMA: dict[str, Any] = json.loads(Path(__file__).with_name("game_settings.json").read_text())

IMPOSTER, GUESS, TRIO = "imposter", "guess", "trio"
GAMES = tuple(SCHEMA)


def settings_schema() -> dict[str, Any]:
    """The whole file, as GET /api/games/settings/ answers it."""
    return copy.deepcopy(SCHEMA)


def settings_default(game: str) -> dict[str, Any]:
    return settings_complete(game, {})


def settings_complete(game: str, partial: Any) -> dict[str, Any]:
    """The complete settings of `game`: `partial` with the defaults filled in. Keys it does not know are dropped.

    A wrong value is refused with `extra.field`, its path such as "points.hit".
    """
    if game not in SCHEMA:
        raise ApplicationError("Nepoznata igra.", extra={"field": "game"})
    return _group(SCHEMA[game], {} if partial is None else partial, path="")


def _is_setting(spec: Mapping[str, Any]) -> bool:
    return "default" in spec


def _group(specs: Mapping[str, Any], partial: Any, *, path: str) -> dict[str, Any]:
    if not isinstance(partial, Mapping):
        raise ApplicationError("Postavke moraju biti objekt.", extra={"field": path or "settings"})
    complete = {}
    for key, spec in specs.items():
        field = f"{path}.{key}" if path else key
        if key not in partial:
            complete[key] = copy.deepcopy(spec["default"]) if _is_setting(spec) else _group(spec, {}, path=field)
        elif _is_setting(spec):
            complete[key] = _value(spec, partial[key], field=field)
        else:
            complete[key] = _group(spec, partial[key], path=field)
    return complete


def _value(spec: Mapping[str, Any], value: Any, *, field: str) -> Any:
    default = spec["default"]
    if isinstance(default, bool):
        if not isinstance(value, bool):
            raise ApplicationError("Postavka može biti samo da ili ne.", extra={"field": field})
        return value
    if isinstance(default, list):
        if not isinstance(value, list) or len(value) != len(default):
            raise ApplicationError(f"Postavka mora imati {len(default)} broja.", extra={"field": field})
        return [_number(spec, item, field=field) for item in value]
    if default is None and value is None:
        return None
    return _number(spec, value, field=field)


def _number(spec: Mapping[str, Any], value: Any, *, field: str) -> int:
    low, high, step = spec["min"], spec["max"], spec.get("step")
    if isinstance(value, bool) or not isinstance(value, int):
        raise ApplicationError("Postavka mora biti cijeli broj.", extra={"field": field})
    if not low <= value <= high:
        raise ApplicationError(f"Postavka mora biti od {low} do {high}.", extra={"field": field})
    if step and (value - low) % step:
        raise ApplicationError(f"Postavka ide u koracima od {step}.", extra={"field": field})
    return value
