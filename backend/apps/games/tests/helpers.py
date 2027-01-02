import json
import uuid
from pathlib import Path
from typing import Any

from rest_framework.test import APIClient

from apps.categories.models import Category, Word, WordDraw
from apps.categories.tests.helpers import make_word
from apps.users.models import User

URL = "/api/games/rounds/"
NAMES = ["Ana", "Bruno", "Cvita", "Dino", "Ema"]


def make_user(google_id: str = "g1", *, staff: bool = False) -> User:
    user = User.objects.create_google_user(
        google_id=google_id, email=f"{google_id}@example.com", name="Ana", avatar_url=""
    )
    User.objects.filter(pk=user.pk).update(role=User.Role.ADMIN if staff else User.Role.BASIC)
    user.refresh_from_db()
    return user


def client_of(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


def drawn_word(user: User, text: str = "Kruh") -> Word:
    category, _ = Category.objects.get_or_create(name="Test")
    word = make_word(category, text)
    WordDraw.objects.create(user=user, word=word)
    return word


def payload(word: Word, **changes: Any) -> dict[str, Any]:
    """A round of five: two impostors (0, 3), one caught and one escaping. Points 6, 2, 2, 0, 2."""
    path = Path(__file__).resolve().parents[4] / "docs" / "scoring-cases.json"
    case = next(c for c in json.loads(path.read_text()) if c["name"] == "two impostors, one caught, one escapes")
    body = {
        "game": {"key": str(uuid.uuid4()), "players": list(NAMES), "settings": {"imposters": 2, "hints": True}},
        "round": {
            "key": str(uuid.uuid4()),
            "number": 1,
            "word": word.pk,
            "imposters": case["imposters"],
            "ballots": case["ballots"],
            "guessed": case["guessed"],
        },
    }
    for name, change in changes.items():
        body[name] |= change
    return body


def next_round(body: dict[str, Any], number: int = 2) -> dict[str, Any]:
    return {**body, "round": {**body["round"], "key": str(uuid.uuid4()), "number": number}}
