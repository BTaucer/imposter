from typing import Any

from rest_framework.test import APIClient

from apps.categories.models import Word
from apps.games.tests.helpers import URL, next_round, payload


def play(client: APIClient, word: Word, *, rounds: int = 1, **changes: Any) -> dict[str, Any]:
    """A one-phone game of `rounds` rounds of five players, stored through the API. Returns its body."""
    body = payload(word, **changes)
    for number in range(1, rounds + 1):
        response = client.post(URL, next_round(body, number) if number > 1 else body, format="json")
        assert response.status_code == 200, response.json()
    return body
