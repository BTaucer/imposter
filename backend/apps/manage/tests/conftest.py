import pytest
from rest_framework.test import APIClient

from apps.games.tests.helpers import make_user
from apps.users.models import User


@pytest.fixture
def boss(db: None) -> User:
    return make_user("boss", staff=True)


@pytest.fixture
def api(boss: User) -> APIClient:
    """Signed in as an admin, with a real session."""
    client = APIClient()
    client.force_login(boss)
    return client
