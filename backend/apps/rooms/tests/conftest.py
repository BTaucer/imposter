from typing import Any

import pytest
from django.core.cache import caches

from apps.categories.models import Category
from apps.categories.tests.helpers import make_word
from apps.rooms.services import play
from apps.rooms.tests.helpers import HINTS, WORD, Table


@pytest.fixture(autouse=True)
def fresh_room_limits(db: Any) -> None:
    caches["shared"].clear()


@pytest.fixture(autouse=True)
def memory_channel_layer(settings: Any) -> None:
    """Sockets talk through this process's memory, fresh for every test, never Redis."""
    settings.CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}


@pytest.fixture
def category(db: Any) -> Category:
    category = Category.objects.create(name="Sobe")
    make_word(category, WORD, hints=HINTS)
    return category


@pytest.fixture
def imposters(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """The seats that are dealt as impostors; change the list to choose. Seat 1 by default."""
    seats = [1]
    monkeypatch.setattr(play, "_pick_imposters", lambda players, count: list(seats))
    return seats


@pytest.fixture
def table(category: Category, imposters: list[int]) -> Table:
    return Table.of(5, category)
